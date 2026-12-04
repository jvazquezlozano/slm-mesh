import fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  ChunkingOptions,
  EmbeddingProvider,
  KbDirectoryIngestSummary,
  KbEvalCase,
  KbEvalCaseResult,
  KbEvalReport,
  KbIngestResult,
  KbSearchHit,
  KbSearchOptions,
  KbSearchResponse,
  KbStats,
} from './types.ts';
import { buildSafeFtsQuery, chunkDocument, sha256Hex } from './chunker.ts';
import { DeterministicHashEmbedder } from './embedder.ts';
import { cosineSimilarityInt8, fuseReciprocalRank, quantizeToInt8 } from './vectors.ts';

export class KbEmbeddingDriftError extends Error {
  readonly storedEmbedderId: string;
  readonly storedDimensions: number;
  readonly requestedEmbedderId: string;
  readonly requestedDimensions: number;

  constructor(params: {
    storedEmbedderId: string;
    storedDimensions: number;
    requestedEmbedderId: string;
    requestedDimensions: number;
  }) {
    super(
      `KB embedding drift detected: database was indexed with "${params.storedEmbedderId}" (${params.storedDimensions}d), ` +
        `but opened with "${params.requestedEmbedderId}" (${params.requestedDimensions}d). ` +
        `Use the matching embedder or re-index into a fresh KB database.`,
    );
    this.name = 'KbEmbeddingDriftError';
    this.storedEmbedderId = params.storedEmbedderId;
    this.storedDimensions = params.storedDimensions;
    this.requestedEmbedderId = params.requestedEmbedderId;
    this.requestedDimensions = params.requestedDimensions;
  }
}

export interface SqliteHybridKbOptions {
  dbPath?: string;
  embedder?: EmbeddingProvider;
}

const ALLOWED_EXTENSIONS = new Set(['.md', '.txt', '.json']);
const SKIPPED_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.slm-mesh']);

/**
 * Air-gapped Hybrid Knowledge Base built on Node 24 native `node:sqlite`:
 * - FTS5 BM25 with `unicode61 remove_diacritics 2` (native Spanish accent-folding)
 * - L2-normalized Int8 quantized dense vectors stored as SQLite BLOBs (4x smaller than Float32)
 * - Reciprocal Rank Fusion (RRF) with traceable [source#chunk] citations
 * - `kb_meta` embedding-drift guard & SHA-256 incremental deduplication
 */
export class SqliteHybridKb {
  readonly dbPath: string;
  readonly embedder: EmbeddingProvider;
  private readonly db: DatabaseSync;

  constructor(options?: SqliteHybridKbOptions) {
    this.dbPath = options?.dbPath ?? ':memory:';
    this.embedder = options?.embedder ?? new DeterministicHashEmbedder();
    this.db = new DatabaseSync(this.dbPath);
    this.initSchemaAndVerifyMeta();
  }

  private initSchemaAndVerifyMeta(): void {
    this.db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA journal_mode = WAL;

      CREATE TABLE IF NOT EXISTS kb_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS documents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source TEXT UNIQUE NOT NULL,
        sha256 TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS chunks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        doc_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        chunk_index INTEGER NOT NULL,
        heading TEXT NOT NULL,
        content TEXT NOT NULL,
        sha256 TEXT NOT NULL,
        vector_int8 BLOB NOT NULL,
        vector_scale REAL NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_chunks_doc_id ON chunks(doc_id);

      CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
        content,
        heading,
        source,
        tokenize = "unicode61 remove_diacritics 2"
      );
    `);

    const getMeta = this.db.prepare('SELECT value FROM kb_meta WHERE key = ?');
    const storedId = (getMeta.get('embedder_id') as { value?: string } | undefined)?.value;
    const storedDimsRaw = (getMeta.get('dimensions') as { value?: string } | undefined)?.value;

    if (storedId && storedDimsRaw) {
      const storedDims = Number(storedDimsRaw);
      if (storedId !== this.embedder.id || storedDims !== this.embedder.dimensions) {
        this.db.close();
        throw new KbEmbeddingDriftError({
          storedEmbedderId: storedId,
          storedDimensions: storedDims,
          requestedEmbedderId: this.embedder.id,
          requestedDimensions: this.embedder.dimensions,
        });
      }
    } else {
      const upsertMeta = this.db.prepare('INSERT OR REPLACE INTO kb_meta(key, value) VALUES (?, ?)');
      upsertMeta.run('schema_version', '1');
      upsertMeta.run('embedder_id', this.embedder.id);
      upsertMeta.run('dimensions', String(this.embedder.dimensions));
      upsertMeta.run('quantization', 'int8-symmetric-l2');
    }
  }

  async ingestText(
    source: string,
    content: string,
    chunkOptions?: ChunkingOptions,
  ): Promise<KbIngestResult> {
    const cleanSource = source.replace(/\\/g, '/').trim();
    if (!cleanSource) throw new Error('Source identifier cannot be empty');

    const docSha = sha256Hex(content);
    const existing = this.db
      .prepare('SELECT id, sha256 FROM documents WHERE source = ?')
      .get(cleanSource) as { id: number; sha256: string } | undefined;

    if (existing && existing.sha256 === docSha) {
      return { source: cleanSource, status: 'skipped', chunksWritten: 0, sha256: docSha };
    }

    const chunks = chunkDocument(content, chunkOptions);
    const embeddedChunks: Array<{
      index: number;
      heading: string;
      content: string;
      sha256: string;
      blob: Uint8Array;
      scale: number;
    }> = [];

    for (const chunk of chunks) {
      const rawVec = await this.embedder.embedPassage(`${chunk.heading}\n${chunk.content}`);
      if (rawVec.length !== this.embedder.dimensions) {
        throw new Error(
          `Embedder "${this.embedder.id}" returned ${rawVec.length}d vector, expected ${this.embedder.dimensions}d`,
        );
      }
      const { quantized, scale } = quantizeToInt8(rawVec);
      embeddedChunks.push({
        ...chunk,
        blob: new Uint8Array(quantized.buffer, quantized.byteOffset, quantized.byteLength),
        scale,
      });
    }

    const now = new Date().toISOString();
    this.db.exec('BEGIN');
    try {
      let docId: number;
      let status: 'ingested' | 'updated' = 'ingested';

      if (existing) {
        status = 'updated';
        docId = existing.id;
        const oldIds = this.db
          .prepare('SELECT id FROM chunks WHERE doc_id = ?')
          .all(docId) as Array<{ id: number }>;
        const delFts = this.db.prepare('DELETE FROM chunks_fts WHERE rowid = ?');
        for (const row of oldIds) {
          delFts.run(row.id);
        }
        this.db.prepare('DELETE FROM chunks WHERE doc_id = ?').run(docId);
        this.db
          .prepare('UPDATE documents SET sha256 = ?, updated_at = ? WHERE id = ?')
          .run(docSha, now, docId);
      } else {
        const res = this.db
          .prepare('INSERT INTO documents(source, sha256, updated_at) VALUES (?, ?, ?)')
          .run(cleanSource, docSha, now);
        docId = Number(res.lastInsertRowid);
      }

      const insertChunk = this.db.prepare(
        `INSERT INTO chunks(doc_id, chunk_index, heading, content, sha256, vector_int8, vector_scale)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      const insertFts = this.db.prepare(
        'INSERT INTO chunks_fts(rowid, content, heading, source) VALUES (?, ?, ?, ?)',
      );

      for (const c of embeddedChunks) {
        const res = insertChunk.run(
          docId,
          c.index,
          c.heading,
          c.content,
          c.sha256,
          c.blob,
          c.scale,
        );
        const chunkId = Number(res.lastInsertRowid);
        insertFts.run(chunkId, c.content, c.heading, cleanSource);
      }

      this.db.exec('COMMIT');
      return {
        source: cleanSource,
        status,
        chunksWritten: embeddedChunks.length,
        sha256: docSha,
      };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  async ingestDirectory(
    dirPath: string,
    chunkOptions?: ChunkingOptions,
  ): Promise<KbDirectoryIngestSummary> {
    const t0 = performance.now();
    const root = path.resolve(dirPath);
    const files: string[] = [];

    const walk = async (current: string) => {
      const entries = await fs.readdir(current, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith('.') || SKIPPED_DIRS.has(entry.name)) continue;
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) {
          await walk(full);
        } else if (entry.isFile() && ALLOWED_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
          files.push(full);
        }
      }
    };

    await walk(root);
    files.sort();

    let ingested = 0;
    let updated = 0;
    let skipped = 0;
    let totalChunksWritten = 0;

    for (const file of files) {
      const rel = path.relative(root, file).replace(/\\/g, '/');
      const content = await fs.readFile(file, 'utf8');
      const res = await this.ingestText(rel, content, chunkOptions);
      if (res.status === 'ingested') ingested++;
      else if (res.status === 'updated') updated++;
      else skipped++;
      totalChunksWritten += res.chunksWritten;
    }

    return {
      filesScanned: files.length,
      ingested,
      updated,
      skipped,
      totalChunksWritten,
      elapsedMs: Number((performance.now() - t0).toFixed(2)),
    };
  }

  async search(query: string, opts?: KbSearchOptions): Promise<KbSearchResponse> {
    const t0 = performance.now();
    const topK = Math.max(1, opts?.topK ?? 5);
    const candidateLimit = Math.max(topK * 4, 25);

    // 1. Lexical BM25 via native SQLite FTS5
    const lexicalRanks = new Map<number, number>();
    const safeFts = buildSafeFtsQuery(query);
    if (safeFts) {
      const ftsSql = opts?.sourcePrefix
        ? `SELECT chunks_fts.rowid AS chunk_id
           FROM chunks_fts
           JOIN chunks ON chunks.id = chunks_fts.rowid
           JOIN documents ON documents.id = chunks.doc_id
           WHERE chunks_fts MATCH ? AND documents.source LIKE ?
           ORDER BY bm25(chunks_fts) ASC
           LIMIT ?`
        : `SELECT rowid AS chunk_id
           FROM chunks_fts
           WHERE chunks_fts MATCH ?
           ORDER BY bm25(chunks_fts) ASC
           LIMIT ?`;

      const rows = (
        opts?.sourcePrefix
          ? this.db.prepare(ftsSql).all(safeFts, `${opts.sourcePrefix}%`, candidateLimit)
          : this.db.prepare(ftsSql).all(safeFts, candidateLimit)
      ) as Array<{ chunk_id: number }>;

      rows.forEach((row, idx) => {
        lexicalRanks.set(Number(row.chunk_id), idx + 1);
      });
    }

    // 2. Dense Int8 Cosine Similarity Scan
    const queryVec = await this.embedder.embedQuery(query);
    const { quantized: qInt8, scale: qScale } = quantizeToInt8(queryVec);

    const scanSql = opts?.sourcePrefix
      ? `SELECT c.id, c.chunk_index, c.heading, c.content, c.vector_int8, c.vector_scale, d.source
         FROM chunks c
         JOIN documents d ON d.id = c.doc_id
         WHERE d.source LIKE ?`
      : `SELECT c.id, c.chunk_index, c.heading, c.content, c.vector_int8, c.vector_scale, d.source
         FROM chunks c
         JOIN documents d ON d.id = c.doc_id`;

    const allRows = (
      opts?.sourcePrefix ? this.db.prepare(scanSql).all(`${opts.sourcePrefix}%`) : this.db.prepare(scanSql).all()
    ) as Array<{
      id: number;
      chunk_index: number;
      heading: string;
      content: string;
      vector_int8: Uint8Array;
      vector_scale: number;
      source: string;
    }>;

    const rowMap = new Map<number, (typeof allRows)[number]>();
    const vecScored: Array<{ id: number; score: number }> = [];

    for (const row of allRows) {
      const id = Number(row.id);
      rowMap.set(id, row);
      const storedInt8 = new Int8Array(
        row.vector_int8.buffer,
        row.vector_int8.byteOffset,
        row.vector_int8.byteLength,
      );
      const score = cosineSimilarityInt8(qInt8, qScale, storedInt8, Number(row.vector_scale));
      vecScored.push({ id, score });
    }

    vecScored.sort((a, b) => b.score - a.score);
    const vectorRanks = new Map<number, number>();
    const vectorScores = new Map<number, number>();
    vecScored.slice(0, candidateLimit).forEach((item, idx) => {
      vectorRanks.set(item.id, idx + 1);
      vectorScores.set(item.id, item.score);
    });
    for (const item of vecScored) {
      if (!vectorScores.has(item.id)) vectorScores.set(item.id, item.score);
    }

    // 3. Reciprocal Rank Fusion (RRF)
    const rrfScores = fuseReciprocalRank({
      lexicalRanks,
      vectorRanks,
      k: opts?.rrfK ?? 60,
      lexicalWeight: opts?.lexicalWeight ?? 1.0,
      vectorWeight: opts?.vectorWeight ?? 1.0,
    });

    const rankedIds = [...rrfScores.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, topK);

    const hits: KbSearchHit[] = [];
    for (const [id, rrfScore] of rankedIds) {
      const row = rowMap.get(id);
      if (!row) continue;
      hits.push({
        chunkId: id,
        source: row.source,
        chunkIndex: Number(row.chunk_index),
        citation: `[${row.source}#${row.chunk_index}]`,
        heading: row.heading,
        content: row.content,
        rrfScore: Number(rrfScore.toFixed(6)),
        lexicalRank: lexicalRanks.get(id) ?? null,
        vectorRank: vectorRanks.get(id) ?? null,
        vectorScore: Number((vectorScores.get(id) ?? 0).toFixed(4)),
      });
    }

    return {
      query,
      embedderId: this.embedder.id,
      latencyMs: Number((performance.now() - t0).toFixed(2)),
      totalChunksScanned: allRows.length,
      hits,
    };
  }

  async evaluate(cases: KbEvalCase[], topK = 3): Promise<KbEvalReport> {
    const results: KbEvalCaseResult[] = [];
    let hit1Sum = 0;
    let recallSum = 0;
    let mrrSum = 0;
    let latencySum = 0;

    for (const c of cases) {
      const res = await this.search(c.query, { topK });
      const retrievedSources: string[] = [];
      for (const hit of res.hits) {
        if (!retrievedSources.includes(hit.source)) retrievedSources.push(hit.source);
      }

      const expectedSet = new Set(c.expectedSources);
      const matched = [...expectedSet].filter((s) => retrievedSources.includes(s)).length;
      const recallAtK = expectedSet.size > 0 ? matched / expectedSet.size : 1;
      const hitAt1 = retrievedSources.length > 0 && expectedSet.has(retrievedSources[0]);

      let reciprocalRank = 0;
      for (let i = 0; i < retrievedSources.length; i++) {
        if (expectedSet.has(retrievedSources[i])) {
          reciprocalRank = 1 / (i + 1);
          break;
        }
      }

      hit1Sum += hitAt1 ? 1 : 0;
      recallSum += recallAtK;
      mrrSum += reciprocalRank;
      latencySum += res.latencyMs;

      results.push({
        query: c.query,
        expectedSources: c.expectedSources,
        retrievedSources,
        hitAt1,
        recallAtK: Number(recallAtK.toFixed(4)),
        reciprocalRank: Number(reciprocalRank.toFixed(4)),
        latencyMs: res.latencyMs,
      });
    }

    const n = Math.max(1, cases.length);
    return {
      topK,
      totalCases: cases.length,
      hitRateAt1: Number((hit1Sum / n).toFixed(4)),
      recallAtK: Number((recallSum / n).toFixed(4)),
      mrr: Number((mrrSum / n).toFixed(4)),
      avgLatencyMs: Number((latencySum / n).toFixed(2)),
      cases: results,
    };
  }

  stats(): KbStats {
    const docs = (this.db.prepare('SELECT COUNT(*) AS n FROM documents').get() as { n: number }).n;
    const chunks = (this.db.prepare('SELECT COUNT(*) AS n FROM chunks').get() as { n: number }).n;
    const quant =
      (this.db.prepare("SELECT value FROM kb_meta WHERE key = 'quantization'").get() as { value?: string })
        ?.value ?? 'int8-symmetric-l2';
    return {
      dbPath: this.dbPath,
      embedderId: this.embedder.id,
      dimensions: this.embedder.dimensions,
      quantization: quant,
      documentCount: Number(docs),
      chunkCount: Number(chunks),
    };
  }

  inventory(): {
    namespaces: string[];
    documents: Array<{ source: string; chunkCount: number; headings: string[]; updatedAt: string }>;
  } {
    const docRows = this.db
      .prepare(
        `SELECT d.id, d.source, d.updated_at, COUNT(c.id) AS chunk_count
         FROM documents d
         LEFT JOIN chunks c ON c.doc_id = d.id
         GROUP BY d.id
         ORDER BY d.source ASC`,
      )
      .all() as Array<{ id: number; source: string; updated_at: string; chunk_count: number }>;

    const headingStmt = this.db.prepare(
      'SELECT DISTINCT heading FROM chunks WHERE doc_id = ? LIMIT 6',
    );
    const nsSet = new Set<string>();
    const documents = docRows.map((d) => {
      const slash = d.source.indexOf('/');
      if (slash > 0) nsSet.add(`${d.source.slice(0, slash + 1)}`);
      const headings = (headingStmt.all(d.id) as Array<{ heading: string }>)
        .map((h) => h.heading)
        .filter(Boolean);
      return {
        source: d.source,
        chunkCount: Number(d.chunk_count),
        headings,
        updatedAt: d.updated_at,
      };
    });
    return {
      namespaces: Array.from(nsSet).sort(),
      documents,
    };
  }

  close(): void {
    this.db.close();
  }
}
