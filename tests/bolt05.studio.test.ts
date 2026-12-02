import test from 'node:test';
import assert from 'node:assert/strict';
import { startStudioServer } from '../packages/studio/src/index.ts';

test('Studio server serves air-gapped dark-mode UI with strict security headers on 127.0.0.1', async () => {
  const studio = await startStudioServer({ port: 0, host: '127.0.0.1' });
  try {
    const res = await fetch(`${studio.url}/`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.ok((res.headers.get('content-security-policy') ?? '').includes("default-src 'self'"));

    const html = await res.text();
    assert.ok(html.includes('slm-mesh Studio'));
    assert.ok(html.includes('Scale-to-Zero Sector Monitor'));
  } finally {
    await studio.close();
  }
});

test('Studio REST API runs Tier 0/1/2 dispatch, TTL sweep, Hybrid KB search, CISO firewall, and LoRA export', async () => {
  const studio = await startStudioServer({ port: 0, host: '127.0.0.1' });
  try {
    // 1. Initial state: 5 sectors all deep-cold at 0 MB
    const s0 = (await (await fetch(`${studio.url}/api/state`)).json()) as {
      sectors: Array<{ id: string; state: string; estimatedRamMb: number }>;
      kbStats: { documentCount: number; chunkCount: number };
    };
    assert.equal(s0.sectors.length, 5);
    assert.ok(s0.sectors.every((s) => s.state === 'deep-cold' && s.estimatedRamMb === 0));
    assert.equal(s0.kbStats.documentCount, 4);

    // 2. Tier 0 fast-path
    const d0 = (await (
      await fetch(`${studio.url}/api/dispatch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'Factura XML CFDI recibida sin RFC.' }),
      })
    ).json()) as { tier: number; sectorId: string };
    assert.equal(d0.tier, 0);
    assert.equal(d0.sectorId, 'invoice-check');

    // 3. Tier 1 Wake-on-Skill
    const d1 = (await (
      await fetch(`${studio.url}/api/dispatch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'Correo solicitando factura CFDI.' }),
      })
    ).json()) as { tier: number; sectorId: string; citations: string[] };
    assert.equal(d1.tier, 1);
    assert.equal(d1.sectorId, 'email-triage');
    assert.ok(d1.citations.length >= 1);

    // 4. Tier 2 Escalation
    const d2 = (await (
      await fetch(`${studio.url}/api/dispatch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'Auditar contrato con cláusula ambigua de SLA.' }),
      })
    ).json()) as { tier: number; escalatedFromTier1: boolean };
    assert.equal(d2.tier, 2);
    assert.equal(d2.escalatedFromTier1, true);

    // 5. Sweep back to deep-cold
    const sw = (await (
      await fetch(`${studio.url}/api/sectors/sweep`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'cold' }),
      })
    ).json()) as { report: { deepColdCount: number } };
    assert.equal(sw.report.deepColdCount, 5);

    // 6. Hybrid KB Spanish accent-folding search
    const kbRes = (await (
      await fetch(`${studio.url}/api/kb/search`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: 'politica de reembolso y facturacion CFDI', topK: 2 }),
      })
    ).json()) as { hits: Array<{ source: string; citation: string }> };
    assert.equal(kbRes.hits[0]?.source, 'politicas/reembolsos.md');

    // 7. CISO Firewall probes & secret redaction
    const fwSsrf = (await (
      await fetch(`${studio.url}/api/firewall/test`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'ssrf' }),
      })
    ).json()) as { allowed: boolean; code: string };
    assert.equal(fwSsrf.allowed, false);
    assert.equal(fwSsrf.code, 'SSRF_BLOCKED');

    const fwAllow = (await (
      await fetch(`${studio.url}/api/firewall/test`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'allow' }),
      })
    ).json()) as { allowed: boolean };
    assert.equal(fwAllow.allowed, true);

    const sFinal = (await (await fetch(`${studio.url}/api/state`)).json()) as {
      auditLog: Array<{ redactedArgs: { note?: string } }>;
    };
    const allowAudit = sFinal.auditLog.find((a) => a.redactedArgs?.note);
    assert.ok(allowAudit?.redactedArgs.note?.includes('[REDACTED]'));

    // 8. Export LoRA JSONL
    const loraText = await (await fetch(`${studio.url}/api/export-lora`)).text();
    const lines = loraText.trim().split('\n').filter(Boolean);
    assert.ok(lines.length >= 2);
    const sample = JSON.parse(lines[0]) as { messages: unknown[] };
    assert.equal(sample.messages.length, 3);
  } finally {
    await studio.close();
  }
});
