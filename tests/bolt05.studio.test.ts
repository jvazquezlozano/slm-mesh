import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startStudioServer } from '../packages/studio/src/index.ts';

test('Studio v0.2.0 serves air-gapped modular UI with strict security headers and ZERO hardcoded sectors', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slm-mesh-studio-'));
  const studio = await startStudioServer({ workspaceDir: tmpDir, port: 0, host: '127.0.0.1', ttlSweepIntervalMs: 0 });
  try {
    const res = await fetch(`${studio.url}/`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.ok((res.headers.get('content-security-policy') ?? '').includes("default-src 'self'"));

    const html = await res.text();
    assert.ok(html.includes('slm-mesh Studio v0.4.0'));
    assert.ok(html.includes('BASE DE CONOCIMIENTOS'));
    assert.ok(html.includes('MCP SERVERS'));
    assert.ok(html.includes('Auto-Training'));
    assert.ok(html.includes('Sleep-Time'));
    assert.ok(html.includes('webkitdirectory'));
    assert.ok(html.includes('sandbox="allow-scripts"'));

    // Verify inline browser script parses with zero syntax errors
    const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(scriptMatch && scriptMatch[1]);
    assert.doesNotThrow(() => new Function(scriptMatch[1]));

    // Zero-hardcode invariant: clean workspace boots with 0 sectors and 0 docs
    const metrics = (await (await fetch(`${studio.url}/v1/metrics`)).json()) as {
      sectors: unknown[];
      kbStats: { documentCount: number };
    };
    assert.equal(metrics.sectors.length, 0);
    assert.equal(metrics.kbStats.documentCount, 0);
  } finally {
    await studio.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Studio v0.2.0 loads external optional templates, runs Tier 0.5/1 dispatch, KB search, sweep, and Training bundle', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slm-mesh-studio2-'));
  const studio = await startStudioServer({ workspaceDir: tmpDir, port: 0, host: '127.0.0.1', ttlSweepIntervalMs: 0 });
  try {
    // 1. Discover external templates from templates/*.json
    const tplList = (await (await fetch(`${studio.url}/v1/templates`)).json()) as {
      templates: Array<{ id: string }>;
    };
    assert.ok(tplList.templates.some((t) => t.id === 'marketing'));
    assert.ok(tplList.templates.some((t) => t.id === 'devops'));

    // 2. Apply marketing template explicitly via REST API
    const applied = (await (
      await fetch(`${studio.url}/v1/workspace/template`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ templateId: 'marketing' }),
      })
    ).json()) as { sectors: Array<{ id: string }> };
    assert.equal(applied.sectors.length, 2);

    // 3. Ingest a Brand doc & query Hybrid KB
    const job = (await (
      await fetch(`${studio.url}/v1/kb/ingest/text`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          filename: 'brand-voice.md',
          namespace: 'brand',
          content: '# Brand Voice\n\nKeep enterprise headlines crisp, factual, and free of buzzwords.',
        }),
      })
    ).json()) as { jobId: string };
    await studio.workspace.ingestionQueue.waitForJob(job.jobId);

    const kbRes = (await (
      await fetch(`${studio.url}/v1/kb/query`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: 'enterprise headlines factual', sourcePrefix: 'brand/' }),
      })
    ).json()) as { hits: Array<{ source: string }> };
    assert.equal(kbRes.hits[0]?.source, 'brand/brand-voice.md');

    // 4. Tier 0.5 dispatch on lead-qualifier + Tier 1 dispatch on brand-copy-qa
    const d05 = (await (
      await fetch(`${studio.url}/v1/dispatch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'Enterprise lead from vp@acme.io budget $40,000' }),
      })
    ).json()) as { tier: number; sectorId: string };
    assert.equal(d05.tier, 0.5);
    assert.equal(d05.sectorId, 'lead-qualifier');

    const d1 = (await (
      await fetch(`${studio.url}/v1/dispatch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'Review headline ad copy for enterprise campaign' }),
      })
    ).json()) as { tier: number; sectorId: string };
    assert.equal(d1.tier, 1);
    assert.equal(d1.sectorId, 'brand-copy-qa');

    // 5. Sweep sectors back to deep-cold
    const sw = (await (
      await fetch(`${studio.url}/v1/sectors/sweep`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'cold' }),
      })
    ).json()) as { report: { deepColdCount: number } };
    assert.equal(sw.report.deepColdCount, 2);

    // 6. Generate offline mlx-lm bundle from traces
    const bundle = (await (
      await fetch(`${studio.url}/v1/training/sectors/brand-copy-qa/bundle`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ targetBackend: 'mlx-lm', baseModel: 'mlx-community/Qwen2.5-3B-Instruct-4bit' }),
      })
    ).json()) as { scriptFile: string; targetBackend: string };
    assert.equal(bundle.targetBackend, 'mlx-lm');
    assert.ok(fs.existsSync(bundle.scriptFile));
  } finally {
    await studio.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
