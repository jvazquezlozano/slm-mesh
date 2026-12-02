import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DeterministicHashEmbedder,
  KbEmbeddingDriftError,
  SqliteHybridKb,
  buildSafeFtsQuery,
  chunkDocument,
  cosineSimilarityFloat32,
  cosineSimilarityInt8,
  quantizeToInt8,
} from '../packages/core/src/index.ts';

test('Float32 -> Int8 symmetric quantization preserves >0.99 cosine fidelity with 4x smaller storage', () => {
  const a = new Float32Array(384);
  const b = new Float32Array(384);
  for (let i = 0; i < 384; i++) {
    a[i] = Math.sin(i * 0.17) + Math.cos(i * 0.05);
    b[i] = Math.sin(i * 0.17 + 0.25) + Math.cos(i * 0.05);
  }
  const cosF32 = cosineSimilarityFloat32(a, b);
  const qa = quantizeToInt8(a);
  const qb = quantizeToInt8(b);
  const cosI8 = cosineSimilarityInt8(qa.quantized, qa.scale, qb.quantized, qb.scale);

  assert.equal(qa.quantized.byteLength, a.byteLength / 4);
  assert.ok(Math.abs(cosF32 - cosI8) < 0.01, `expected <0.01 drift, got ${Math.abs(cosF32 - cosI8)}`);
});

test('chunkDocument preserves Markdown headings and SqliteHybridKb deduplicates/updates via SHA-256', async () => {
  const docV1 = `# Reembolsos\n\nSe aprueba el reembolso en 5 días hábiles con CFDI.\n\n# Seguridad\n\nTodo micro-agente corre en sandbox air-gapped.`;
  const chunks = chunkDocument(docV1, { maxChars: 200 });
  assert.ok(chunks.length >= 2);
  assert.equal(chunks[0].heading, 'Reembolsos');
  assert.equal(chunks[1].heading, 'Seguridad');

  const kb = new SqliteHybridKb({ dbPath: ':memory:' });
  try {
    const r1 = await kb.ingestText('manual.md', docV1, { maxChars: 200 });
    assert.equal(r1.status, 'ingested');
    assert.ok(r1.chunksWritten >= 2);

    const r2 = await kb.ingestText('manual.md', docV1, { maxChars: 200 });
    assert.equal(r2.status, 'skipped');
    assert.equal(r2.chunksWritten, 0);

    const r3 = await kb.ingestText('manual.md', '# Nuevo\n\nSolo política de vacaciones anuales.', { maxChars: 200 });
    assert.equal(r3.status, 'updated');
    assert.equal(kb.stats().documentCount, 1);
    assert.equal(kb.stats().chunkCount, 1);

    // Old stale text should no longer match
    const oldSearch = await kb.search('CFDI reembolso');
    assert.equal(oldSearch.hits[0]?.content.includes('CFDI'), false);
  } finally {
    kb.close();
  }
});

test('SqliteHybridKb supports Spanish accent-folding FTS5 + Int8 RRF citations + sourcePrefix isolation', async () => {
  const kb = new SqliteHybridKb({ dbPath: ':memory:' });
  try {
    await kb.ingestText(
      'finanzas/politica-reembolsos.md',
      '# Política de Facturación\n\nLa devolución y reembolso de viáticos requiere factura electrónica CFDI vigente.',
    );
    await kb.ingestText(
      'seguridad/ciso-firewall.md',
      '# Tool Firewall RBAC\n\nNingún micro-agente puede invocar herramientas MCP fuera de su allowlist ni hacer peticiones SSRF.',
    );

    // Accent-free query with punctuation & quotes (verifies sanitizer + remove_diacritics 2)
    const trickyQuery = '¿Cuál es la "politica" de (facturacion-CFDI): reembolso?';
    assert.ok(buildSafeFtsQuery(trickyQuery).length > 0);

    const res = await kb.search(trickyQuery, { topK: 2 });
    assert.ok(res.hits.length >= 1);
    assert.equal(res.hits[0].source, 'finanzas/politica-reembolsos.md');
    assert.equal(res.hits[0].citation, '[finanzas/politica-reembolsos.md#0]');
    assert.equal(res.hits[0].lexicalRank, 1);

    // Mini-KB scoping by sourcePrefix (ensures least-privilege micro-agent isolation)
    const scoped = await kb.search('facturacion CFDI', { topK: 3, sourcePrefix: 'seguridad/' });
    assert.ok(scoped.hits.every((h) => h.source.startsWith('seguridad/')));
  } finally {
    kb.close();
  }
});

test('kb_meta embedding-drift guard refuses opening an existing DB with a mismatched embedder', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slm-mesh-kb-'));
  const dbPath = path.join(tmpDir, 'kb.sqlite');
  try {
    const kb1 = new SqliteHybridKb({
      dbPath,
      embedder: new DeterministicHashEmbedder({ id: 'embedder-a', dimensions: 384 }),
    });
    await kb1.ingestText('doc.md', 'Contenido corporativo local.');
    kb1.close();

    assert.throws(
      () =>
        new SqliteHybridKb({
          dbPath,
          embedder: new DeterministicHashEmbedder({ id: 'embedder-b', dimensions: 384 }),
        }),
      (err: unknown) => err instanceof KbEmbeddingDriftError && err.storedEmbedderId === 'embedder-a',
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ingestDirectory and evaluate compute Recall@K, MRR, and HitRate@1 accurately', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slm-mesh-dir-'));
  const docsDir = path.join(tmpDir, 'docs');
  fs.mkdirSync(path.join(docsDir, 'ops'), { recursive: true });
  fs.writeFileSync(
    path.join(docsDir, 'ops', 'cold-start.md'),
    '# Cold Start\n\nWarm-Sleep mmap wakes dormant sectors in 50 to 180 ms using disk KV-cache snapshots.',
  );
  fs.writeFileSync(
    path.join(docsDir, 'legal.txt'),
    'Contratos confidenciales deben permanecer 100% in-house sin salida a APIs externas en nube.',
  );

  const kb = new SqliteHybridKb({ dbPath: path.join(tmpDir, 'index.sqlite') });
  try {
    const summary = await kb.ingestDirectory(docsDir);
    assert.equal(summary.filesScanned, 2);
    assert.equal(summary.ingested, 2);

    const summary2 = await kb.ingestDirectory(docsDir);
    assert.equal(summary2.skipped, 2);

    const report = await kb.evaluate(
      [
        { query: 'Warm-Sleep mmap KV-cache snapshots', expectedSources: ['ops/cold-start.md'] },
        { query: 'contratos confidenciales in-house sin nube', expectedSources: ['legal.txt'] },
      ],
      2,
    );
    assert.equal(report.totalCases, 2);
    assert.equal(report.hitRateAt1, 1);
    assert.equal(report.recallAtK, 1);
    assert.equal(report.mrr, 1);
  } finally {
    kb.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
