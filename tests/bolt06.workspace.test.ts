import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AsyncIngestionQueue,
  DeclarativeSpanExtractor,
  SqliteHybridKb,
  WorkspaceManager,
  computeThrottleDelayMs,
  estimateIngestionEtaMs,
  extractDocumentFromBuffer,
  type WorkspaceConfig,
} from '../packages/core/src/index.ts';

test('WorkspaceManager boots with zero hardcoded sectors and persists sectors + KB across restarts', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slm-mesh-ws-'));
  try {
    const ws1 = WorkspaceManager.open(tmpDir);
    assert.equal(ws1.getConfig().sectors.length, 0);
    assert.equal(ws1.kb.stats().documentCount, 0);

    ws1.upsertSector({
      id: 'social-sentiment',
      role: 'Classify brand mentions',
      systemPrompt: 'Classify social sentiment cleanly.',
      triggers: ['tweet', 'mention'],
      kbSourcePrefix: 'brand/',
      outputSchema: {
        type: 'object',
        required: ['sentiment', 'confidence'],
        properties: { sentiment: { type: 'string' }, confidence: { type: 'number' } },
      },
    });

    const job = ws1.ingestionQueue.submitBuffer({
      filename: 'tone.md',
      namespace: 'brand',
      buffer: Buffer.from('# Brand Voice\n\nKeep replies concise, technical, and respectful.', 'utf8'),
    });
    const done = await ws1.ingestionQueue.waitForJob(job.jobId);
    assert.equal(done.status, 'completed');
    await ws1.close();

    // Reopen fresh instance from disk — everything must persist intact
    const ws2 = WorkspaceManager.open(tmpDir);
    try {
      assert.equal(ws2.getConfig().sectors.length, 1);
      assert.equal(ws2.getConfig().sectors[0].id, 'social-sentiment');
      assert.equal(ws2.kb.stats().documentCount, 1);
      const hit = await ws2.kb.search('concise technical replies', { sourcePrefix: 'brand/' });
      assert.equal(hit.hits[0]?.source, 'brand/tone.md');
    } finally {
      await ws2.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Optional marketing & devops templates run Tier 0.5 pointer-slicing symbolic rules with 0% digit drift', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slm-mesh-tpl-'));
  try {
    const marketingTpl = JSON.parse(
      fs.readFileSync(path.resolve('templates/marketing.json'), 'utf8'),
    ) as WorkspaceConfig;

    const ws = WorkspaceManager.open(tmpDir, marketingTpl);
    try {
      const leadText = 'Inbound enterprise lead from cto@acme.io with annual budget $48,500.00 for local AI.';
      const res = await ws.loadBalancer.dispatch({ text: leadText });
      assert.equal(res.tier, 0.5);
      assert.equal(res.sectorId, 'lead-qualifier');
      assert.equal(res.wakeStateBefore, 'unwoken');
      assert.equal(res.output.tier, 'enterprise');
      assert.ok(res.extractedSpans && res.extractedSpans.length >= 2);
      // Verify strict 0% substring mutation invariant
      for (const span of res.extractedSpans!) {
        assert.equal(leadText.slice(span.start, span.end), span.text);
      }
    } finally {
      await ws.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('DeclarativeSpanExtractor preserves exact offsets on clinical dosages and financial figures (0% drift)', async () => {
  const input = 'Patient prescribed Metformin 500 mg; lab eGFR 28 mL/min; invoice $142,850.50.';
  const extractor = new DeclarativeSpanExtractor([
    { label: 'dosage', pattern: '\\b\\d+(?:\\.\\d+)?\\s*mg\\b' },
    { label: 'egfr', pattern: 'eGFR\\s*\\d+(?:\\.\\d+)?' },
    { label: 'amount', pattern: '\\$[0-9,]+\\.\\d{2}' },
  ]);
  const spans = await extractor.extract(input);
  assert.equal(spans.length, 3);
  for (const s of spans) {
    assert.equal(input.slice(s.start, s.end), s.text);
  }
  assert.equal(spans.find((s) => s.label === 'dosage')?.text, '500 mg');
  assert.equal(spans.find((s) => s.label === 'amount')?.text, '$142,850.50');
});

test('Pluggable document extractors parse CSV, HTML, JSON, literal PDF and reject unreadable binary PDFs', async () => {
  const csv = await extractDocumentFromBuffer('invoices.csv', Buffer.from('id,client,total\n101,Acme,4500\n', 'utf8'));
  assert.equal(csv.format, 'csv');
  assert.ok(csv.text.includes('client: Acme'));

  const html = await extractDocumentFromBuffer(
    'page.html',
    Buffer.from('<html><head><style>body{color:red}</style></head><body><h1>Policy</h1><p>Zero cloud egress.</p></body></html>', 'utf8'),
  );
  assert.equal(html.format, 'html');
  assert.ok(html.text.includes('Zero cloud egress.'));
  assert.equal(html.text.includes('color:red'), false);

  const validPdf = Buffer.from(
    '%PDF-1.4\n1 0 obj <<>> endobj\nstream\nBT (Contrato de servicios corporativos 2026) Tj ET\nendstream\n%%EOF',
    'latin1',
  );
  const pdf = await extractDocumentFromBuffer('contract.pdf', validPdf);
  assert.equal(pdf.format, 'pdf');
  assert.ok(pdf.text.includes('Contrato de servicios corporativos 2026'));

  const scannedBinaryPdf = Buffer.from('%PDF-1.4\n\x00\x01\x02\x03\x04%%EOF', 'latin1');
  await assert.rejects(() => extractDocumentFromBuffer('scanned.pdf', scannedBinaryPdf), /no extractable literal text/);
});

test('AsyncIngestionQueue supports live resource slider ETA and crash-safe SQLite checkpoint resumption', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slm-mesh-resume-'));
  const docsDir = path.join(tmpDir, 'invoices');
  fs.mkdirSync(docsDir, { recursive: true });
  for (let i = 1; i <= 5; i++) {
    fs.writeFileSync(path.join(docsDir, `inv-${i}.txt`), `Factura corporativa #${i} monto $${i * 1000} MXN.`);
  }

  // Verify resource slider ETA math: 10% Eco has much larger delay & ETA than 100% Turbo
  assert.ok(computeThrottleDelayMs(10) > computeThrottleDelayMs(50));
  assert.equal(computeThrottleDelayMs(100), 0);
  const etaEco = estimateIngestionEtaMs({ remainingFiles: 10_000, avgWorkMsPerFile: 20, resourcePct: 15 });
  const etaTurbo = estimateIngestionEtaMs({ remainingFiles: 10_000, avgWorkMsPerFile: 20, resourcePct: 100 });
  assert.ok(etaEco > etaTurbo * 5);

  const kbDb = path.join(tmpDir, 'kb.sqlite');
  const ckptDb = path.join(tmpDir, 'ingestion.sqlite');

  // Session 1: start slow (15% resource slider) and pause immediately after starting to simulate power-off/pause
  const kb1 = new SqliteHybridKb({ dbPath: kbDb });
  const q1 = new AsyncIngestionQueue(kb1, { checkpointDbPath: ckptDb });
  const job = q1.submitDirectory({ dirPath: docsDir, namespace: 'facturas', resourcePct: 15 });
  await new Promise((r) => setTimeout(r, 40));
  q1.pauseJob(job.jobId);
  await q1.waitForJob(job.jobId);
  const pausedSnap = q1.getJob(job.jobId)!;
  assert.ok(pausedSnap.status === 'paused' || pausedSnap.status === 'completed');
  q1.close();
  kb1.close();

  // Session 2 (fresh restart after "PC reboot"): resume from exact SQLite checkpoint at 100% speed
  const kb2 = new SqliteHybridKb({ dbPath: kbDb });
  const q2 = new AsyncIngestionQueue(kb2, { checkpointDbPath: ckptDb });
  try {
    q2.setJobResourcePct(job.jobId, 100);
    q2.resumeIncompleteJobs();
    const finalSnap = await q2.waitForJob(job.jobId);
    assert.equal(finalSnap.status, 'completed');
    assert.equal(finalSnap.processedFiles, 5);
    assert.equal(kb2.stats().documentCount, 5);
  } finally {
    q2.close();
    kb2.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
