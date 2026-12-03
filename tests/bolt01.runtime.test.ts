import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  MockSlmProvider,
  OpenAICompatProvider,
  EmbeddedLlamaProvider,
  estimateGreenCompute,
  estimateTokens,
  runDoctor,
} from '../packages/core/src/index.ts';

test('MockSlmProvider streams valid JSON matching requested jsonSchema with Green Compute telemetry', async () => {
  const provider = new MockSlmProvider({ chunkDelayMs: 1 });
  const chunks: string[] = [];

  let finalRes;
  for await (const c of provider.stream({
    messages: [{ role: 'user', content: 'Extrae campos clave de factura.' }],
    jsonSchema: {
      type: 'object',
      required: ['folio', 'valid', 'items'],
      properties: {
        folio: { type: 'string' },
        valid: { type: 'boolean' },
        items: { type: 'array' },
      },
    },
  })) {
    if (c.delta) chunks.push(c.delta);
    if (c.done) finalRes = c.result;
  }

  assert.ok(chunks.length >= 2);
  assert.ok(finalRes);
  const parsed = JSON.parse(finalRes.content);
  assert.equal(typeof parsed.folio, 'string');
  assert.equal(parsed.valid, true);
  assert.ok(Array.isArray(parsed.items));
  assert.equal(finalRes.telemetry.grammarConstrained, true);
  assert.ok(finalRes.telemetry.greenCompute.energySavedPct > 50);
});

test('OpenAICompatProvider parses SSE streaming chunks against a real local HTTP server', async () => {
  let receivedBody: any = null;
  const server = http.createServer((req, res) => {
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'qwen-3b-local' }] }));
      return;
    }
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      receivedBody = JSON.parse(raw);
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Hola ' } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'local' } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 42, completion_tokens: 17 } })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const provider = new OpenAICompatProvider({
    baseUrl: `http://127.0.0.1:${addr.port}/v1`,
    model: 'qwen-3b-local',
    assumedLocalWatts: 18,
    colibriCompat: true,
  });

  try {
    const hc = await provider.healthCheck();
    assert.equal(hc.ok, true);

    const out = await provider.generate({
      messages: [{ role: 'user', content: 'Di hola' }],
      reasoningEffort: 'low',
    });
    assert.equal(out.content, 'Hola local');
    assert.equal(receivedBody.x_colibri_ignore_leading_stop, true);
    assert.equal(receivedBody.reasoning_effort, 'low');
    assert.deepEqual(receivedBody.stream_options, { include_usage: true });
    assert.equal(out.telemetry.promptTokensEst, 42);
    assert.equal(out.telemetry.completionTokensEst, 17);
    assert.equal(out.telemetry.greenCompute.assumedLocalWatts, 18);
    assert.ok(out.telemetry.totalMs >= 1);
  } finally {
    server.close();
  }
});

test('EmbeddedLlamaProvider fails gracefully when GGUF file is missing', async () => {
  const provider = new EmbeddedLlamaProvider({ modelPath: '/nonexistent/model.gguf' });
  const hc = await provider.healthCheck();
  assert.equal(hc.ok, false);
  await assert.rejects(
    () => provider.generate({ messages: [{ role: 'user', content: 'hi' }] }),
    /GGUF model not found/,
  );
});

test('Green Compute energy estimator computes realistic local vs frontier savings', () => {
  const est = estimateGreenCompute({
    totalMs: 1200,
    promptTokens: 350,
    completionTokens: 120,
    assumedLocalWatts: 22,
  });
  assert.ok(est.localWh < est.frontierCloudWh);
  assert.ok(est.energySavedPct > 90);
  assert.ok(estimateTokens('Cláusula décimo cuarta de cumplimiento') >= 6);
});

test('runDoctor reports Node version and native SQLite FTS5 readiness', async () => {
  const report = await runDoctor({ skipNetworkProbes: true });
  assert.ok(report.nodeVersion.startsWith('v'));
  assert.equal(report.nodeSqliteFts5, true);
  assert.ok(report.totalRamGb > 0);
});
