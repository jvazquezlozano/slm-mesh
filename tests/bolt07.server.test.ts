import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  generateServiceManifest,
  startProductionServer,
} from '../packages/core/src/index.ts';

test('startProductionServer enforces Bearer auth, persists sector CRUD, serves OpenAI /v1/chat/completions & pipelines', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slm-mesh-prod-'));
  const secretKey = 'mesh-test-token-2026';
  const server = await startProductionServer({
    workspaceDir: tmpDir,
    port: 0,
    host: '127.0.0.1',
    apiKey: secretKey,
    ttlSweepIntervalMs: 0,
  });

  const authHeaders = {
    'content-type': 'application/json',
    authorization: `Bearer ${secretKey}`,
  };

  try {
    // 1. Public healthcheck returns 200 with real RSS MB; protected /v1/metrics returns 401 without key
    const health = (await (await fetch(`${server.url}/v1/health`)).json()) as {
      ok: boolean;
      rssMb: number;
      sectorsAwake: number;
      sectorsDormant: number;
    };
    assert.equal(health.ok, true);
    assert.ok(health.rssMb > 0);
    assert.equal(health.sectorsAwake, 0);
    assert.equal(health.sectorsDormant, 0);

    const unauth = await fetch(`${server.url}/v1/metrics`);
    assert.equal(unauth.status, 401);

    // 2. Create a Marketing sector dynamically via REST API (zero hardcode!)
    const upsertRes = await fetch(`${server.url}/v1/sectors`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        id: 'lead-qualifier',
        role: 'Qualify B2B leads',
        systemPrompt: 'Qualify leads in strict JSON.',
        triggers: ['lead', 'budget'],
        tier05Patterns: [
          { label: 'email', pattern: '[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,}' },
          { label: 'budget_usd', pattern: '\\$[0-9][0-9,]*' },
        ],
        symbolicRules: [
          {
            id: 'fast-enterprise',
            description: 'Qualify enterprise leads >= $20k via Tier 0.5',
            all: [
              { label: 'email', operator: 'exists' },
              { label: 'budget_usd', operator: 'gte', value: 20000 },
            ],
            output: { tier: 'enterprise', qualified: true, confidence: 1 },
          },
        ],
        kbSourcePrefix: 'marketing/',
        outputSchema: {
          type: 'object',
          required: ['tier', 'qualified', 'confidence'],
          properties: {
            tier: { type: 'string' },
            qualified: { type: 'boolean' },
            confidence: { type: 'number' },
          },
        },
      }),
    });
    assert.equal(upsertRes.status, 200);

    // 3. Ingest marketing brand doc & query KB
    const ingJob = (await (
      await fetch(`${server.url}/v1/kb/ingest/text`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          filename: 'icp.md',
          namespace: 'marketing',
          content: '# ICP Criteria\n\nTarget B2B teams with annual AI budget above $20,000 USD.',
        }),
      })
    ).json()) as { jobId: string };
    await server.workspace.ingestionQueue.waitForJob(ingJob.jobId);

    const kbSearch = (await (
      await fetch(`${server.url}/v1/kb/query`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ query: 'annual AI budget ICP', sourcePrefix: 'marketing/' }),
      })
    ).json()) as { hits: Array<{ source: string }> };
    assert.equal(kbSearch.hits[0]?.source, 'marketing/icp.md');

    // 4. OpenAI-compatible GET /v1/models lists slm-mesh/auto + slm-mesh/lead-qualifier
    const modelsRes = (await (
      await fetch(`${server.url}/v1/models`, { headers: authHeaders })
    ).json()) as { data: Array<{ id: string }> };
    assert.ok(modelsRes.data.some((m) => m.id === 'slm-mesh/auto'));
    assert.ok(modelsRes.data.some((m) => m.id === 'slm-mesh/lead-qualifier'));

    // 5. OpenAI-compatible POST /v1/chat/completions invokes Tier 0.5 symbolic rule cleanly
    const chatRes = (await (
      await fetch(`${server.url}/v1/chat/completions`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          model: 'slm-mesh/lead-qualifier',
          messages: [
            { role: 'user', content: 'Lead from vp@corp.io with budget $35,000 for local micro-agents.' },
          ],
        }),
      })
    ).json()) as {
      object: string;
      model: string;
      choices: Array<{ message: { content: string } }>;
      x_slm_mesh: { tier: number; sectorId: string; extractedSpans: Array<{ text: string }> };
    };
    assert.equal(chatRes.object, 'chat.completion');
    assert.equal(chatRes.model, 'slm-mesh/lead-qualifier');
    assert.equal(chatRes.x_slm_mesh.tier, 0.5);
    assert.equal(JSON.parse(chatRes.choices[0].message.content).tier, 'enterprise');

    // 6. Create & run multi-step pipeline via REST API
    await fetch(`${server.url}/v1/pipelines`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        id: 'inbound-lead-flow',
        description: 'Qualify inbound lead',
        steps: [
          {
            sectorId: 'lead-qualifier',
            saveAs: 'qualification',
            inputTemplate: 'Lead from {{email}} with budget {{budget}}',
          },
        ],
      }),
    });

    const pipeRun = (await (
      await fetch(`${server.url}/v1/pipelines/inbound-lead-flow/run`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ input: { email: 'cto@bank.mx', budget: '$50,000' } }),
      })
    ).json()) as { hopsExecuted: number; sharedState: { qualification: { qualified: boolean } } };
    assert.equal(pipeRun.hopsExecuted, 1);
    assert.equal(pipeRun.sharedState.qualification.qualified, true);

    // 7. Directory ingestion + live resource slider PATCH
    const dirToIngest = path.join(tmpDir, 'dropzone');
    fs.mkdirSync(dirToIngest, { recursive: true });
    fs.writeFileSync(path.join(dirToIngest, 'faq.txt'), 'Frequently asked questions about local SLM deployment.');

    const dirJob = (await (
      await fetch(`${server.url}/v1/kb/ingest/directory`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ dirPath: dirToIngest, namespace: 'faq', resourcePct: 30 }),
      })
    ).json()) as { jobId: string; resourcePct: number };
    assert.equal(dirJob.resourcePct, 30);

    const patched = (await (
      await fetch(`${server.url}/v1/kb/jobs/${dirJob.jobId}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ resourcePct: 100 }),
      })
    ).json()) as { resourcePct: number };
    assert.equal(patched.resourcePct, 100);
    await server.workspace.ingestionQueue.waitForJob(dirJob.jobId);
  } finally {
    await server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('generateServiceManifest produces valid hardened systemd and launchd daemon files', () => {
  const sysd = generateServiceManifest({
    platform: 'systemd',
    workspaceDir: '/opt/slm-mesh-ws',
    cliPath: '/opt/slm-mesh/packages/cli/src/index.ts',
    port: 4100,
  });
  assert.equal(sysd.filename, 'slm-mesh.service');
  assert.ok(sysd.content.includes('NoNewPrivileges=true'));
  assert.ok(sysd.content.includes('--headless'));

  const mac = generateServiceManifest({
    platform: 'launchd',
    workspaceDir: '/Users/dev/my-mesh',
    cliPath: '/Users/dev/slm-mesh/packages/cli/src/index.ts',
    port: 4200,
  });
  assert.equal(mac.filename, 'io.slmmesh.slm-mesh.plist');
  assert.ok(mac.content.includes('<key>RunAtLoad</key>'));
  assert.ok(mac.content.includes('<string>4200</string>'));
});
