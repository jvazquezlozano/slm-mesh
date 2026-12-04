import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startStudioServer } from '../packages/studio/src/index.ts';

test('Workbench v0.3.0 supports batch folder upload with namespace preservation & path-traversal containment', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slm-mesh-wb-files-'));
  const studio = await startStudioServer({ workspaceDir: tmpDir, port: 0, host: '127.0.0.1', ttlSweepIntervalMs: 0 });
  try {
    const uploadRes = await fetch(`${studio.url}/v1/kb/ingest/files`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        resourcePct: 100,
        files: [
          {
            filename: 'marketing/brand-voice.md',
            contentText: '# Brand Voice\n\nWrite crisp, factual copy without hype.',
          },
          {
            filename: '../../escape-attempt/secret.txt',
            contentText: 'Should be sanitized inside kb/ root without escaping workspace.',
          },
        ],
      }),
    });
    assert.equal(uploadRes.status, 202);
    const uploaded = (await uploadRes.json()) as { accepted: number; job: { jobId: string } };
    assert.equal(uploaded.accepted, 2);

    await studio.workspace.ingestionQueue.waitForJob(uploaded.job.jobId);

    const inv = (await (await fetch(`${studio.url}/v1/kb/inventory`)).json()) as {
      namespaces: string[];
      documents: Array<{ source: string; chunkCount: number; headings: string[] }>;
    };
    assert.ok(inv.namespaces.includes('marketing/'));
    assert.ok(inv.documents.some((d) => d.source === 'marketing/brand-voice.md'));
    // Traversal segments ("..") must never escape tmpDir/kb
    assert.equal(fs.existsSync(path.resolve(tmpDir, '../escape-attempt/secret.txt')), false);
  } finally {
    await studio.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Workbench v0.3.0 starts with 0 agents in Pure Markdown Chat, runs Meta-Architect, and applies heterogeneous agent powers', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slm-mesh-wb-arch-'));
  const studio = await startStudioServer({ workspaceDir: tmpDir, port: 0, host: '127.0.0.1', ttlSweepIntervalMs: 0 });
  try {
    // 1. Seed KB before creating any agents
    const up = (await (
      await fetch(`${studio.url}/v1/kb/ingest/files`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          resourcePct: 100,
          files: [
            {
              filename: 'marketing/guia-campanas.md',
              contentText: '# Guía de Campañas\n\nToda campaña B2B debe incluir objetivo medible, canal principal y presupuesto mensual.',
            },
          ],
        }),
      })
    ).json()) as { job: { jobId: string } };
    await studio.workspace.ingestionQueue.waitForJob(up.job.jobId);

    // 2. Pure Chat works with 0 sectors and grounds in local KB
    const pure = (await (
      await fetch(`${studio.url}/v1/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'Resume la guía de campañas', mode: 'auto' }),
      })
    ).json()) as {
      kind: string;
      decision: { sectorId: string; responseMode: string; citations: string[] };
    };
    assert.equal(pure.kind, 'chat_reply');
    assert.equal(pure.decision.sectorId, '_pure_chat');
    assert.equal(pure.decision.responseMode, 'markdown');
    assert.ok(pure.decision.citations.includes('[marketing/guia-campanas.md#0]'));

    // 3. Auto mode detects natural-language agent creation intent WITHOUT requiring manual Architect toggle
    const propRes = (await (
      await fetch(`${studio.url}/v1/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'auto',
          text: 'Crea un equipo de agentes de marketing: uno redacta briefs con reporte visual HTML, otro exporta JSON y otro revisa tono de marca sin exportar.',
        }),
      })
    ).json()) as {
      kind: string;
      proposal: {
        sectors: Array<{
          id: string;
          responseMode: string;
          exportFormat: string;
          kbSourcePrefix?: string;
        }>;
      };
    };
    assert.equal(propRes.kind, 'architect_proposal');
    assert.equal(propRes.proposal.sectors.length, 3);
    assert.ok(propRes.proposal.sectors.some((s) => s.responseMode === 'markdown' && s.exportFormat === 'html'));
    assert.ok(propRes.proposal.sectors.some((s) => s.responseMode === 'json' && s.exportFormat === 'json'));
    assert.ok(propRes.proposal.sectors.some((s) => s.responseMode === 'markdown' && s.exportFormat === 'none'));
    assert.ok(propRes.proposal.sectors.every((s) => s.kbSourcePrefix === 'marketing/'));

    // 4. Apply proposed team atomically into workspace
    const applied = (await (
      await fetch(`${studio.url}/v1/architect/apply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sectors: propRes.proposal.sectors }),
      })
    ).json()) as { sectors: Array<{ id: string }>; states: Array<{ id: string; state: string }> };
    assert.equal(applied.sectors.length, 3);
    assert.ok(applied.states.every((s) => s.state === 'deep-cold'));

    // 5. Chat wakes ONLY the matching Markdown sector (no forced JSON!) and updates Auto-Training metrics
    const mdChat = (await (
      await fetch(`${studio.url}/v1/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'Redacta un brief de campaña de marketing B2B', mode: 'auto' }),
      })
    ).json()) as {
      decision: { sectorId: string; responseMode: string; exportFormat: string; wakeStateBefore: string };
    };
    assert.equal(mdChat.decision.sectorId, 'campaign-strategist');
    assert.equal(mdChat.decision.responseMode, 'markdown');
    assert.equal(mdChat.decision.exportFormat, 'html');
    assert.equal(mdChat.decision.wakeStateBefore, 'deep-cold');

    // 6. Verify /v1/metrics exposes live Wake-on-Skill LEDs, MCP statuses, and Auto-Training progress
    const metrics = (await (await fetch(`${studio.url}/v1/metrics`)).json()) as {
      sectors: Array<{ id: string; state: string }>;
      mcpStatuses: unknown[];
      autoTraining: { approvedNeuralTraces: number; threshold: number };
    };
    const woke = metrics.sectors.find((s) => s.id === 'campaign-strategist');
    const coldSibling = metrics.sectors.find((s) => s.id === 'brand-reviewer');
    assert.equal(woke?.state, 'hot');
    assert.equal(coldSibling?.state, 'deep-cold');
    assert.ok(Array.isArray(metrics.mcpStatuses));
    assert.ok(metrics.autoTraining.approvedNeuralTraces >= 1);
    assert.equal(metrics.autoTraining.threshold, 30);
  } finally {
    await studio.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
