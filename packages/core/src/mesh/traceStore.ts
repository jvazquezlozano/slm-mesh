import { DatabaseSync } from 'node:sqlite';
import type { LoraExportRecord } from './types.ts';

export interface StoredTraceInput {
  traceId: string;
  sectorId: string;
  tier: 0 | 0.5 | 1 | 2;
  systemPrompt: string;
  userPrompt: string;
  outputJson: Record<string, unknown>;
  confidence: number;
  approved?: boolean;
  localWh: number;
  savedWh: number;
}

export interface LoraExportOptions {
  sectorId?: string;
  onlyApproved?: boolean;
  minConfidence?: number;
}

/**
 * Air-gapped SQLite store (Node 24 native `node:sqlite`) for:
 * 1. Auditable micro-agent & orchestrator traces (including Green Compute Wh deltas)
 * 2. Shared workflow state across multi-sector pipelines
 * 3. 100% in-house ChatML JSONL dataset export for offline MLX / Unsloth / HF LoRA training
 */
export class SqliteTraceStore {
  readonly dbPath: string;
  private readonly db: DatabaseSync;

  constructor(dbPath = ':memory:') {
    this.dbPath = dbPath;
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;

      CREATE TABLE IF NOT EXISTS traces (
        trace_id TEXT PRIMARY KEY,
        sector_id TEXT NOT NULL,
        tier INTEGER NOT NULL,
        system_prompt TEXT NOT NULL,
        user_prompt TEXT NOT NULL,
        output_json TEXT NOT NULL,
        confidence REAL NOT NULL,
        approved INTEGER NOT NULL DEFAULT 0,
        local_wh REAL NOT NULL,
        saved_wh REAL NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_traces_sector ON traces(sector_id);

      CREATE TABLE IF NOT EXISTS mesh_state (
        run_id TEXT NOT NULL,
        key TEXT NOT NULL,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (run_id, key)
      );
    `);
  }

  recordTrace(trace: StoredTraceInput): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO traces(
          trace_id, sector_id, tier, system_prompt, user_prompt,
          output_json, confidence, approved, local_wh, saved_wh, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        trace.traceId,
        trace.sectorId,
        trace.tier,
        trace.systemPrompt,
        trace.userPrompt,
        JSON.stringify(trace.outputJson),
        trace.confidence,
        trace.approved ? 1 : 0,
        trace.localWh,
        trace.savedWh,
        new Date().toISOString(),
      );
  }

  approveTrace(traceId: string): boolean {
    const res = this.db.prepare('UPDATE traces SET approved = 1 WHERE trace_id = ?').run(traceId);
    return Number(res.changes) > 0;
  }

  setRunState(runId: string, key: string, value: unknown): void {
    this.db
      .prepare('INSERT OR REPLACE INTO mesh_state(run_id, key, value_json, updated_at) VALUES (?, ?, ?, ?)')
      .run(runId, key, JSON.stringify(value), new Date().toISOString());
  }

  getRunState(runId: string): Record<string, unknown> {
    const rows = this.db
      .prepare('SELECT key, value_json FROM mesh_state WHERE run_id = ?')
      .all(runId) as Array<{ key: string; value_json: string }>;
    const out: Record<string, unknown> = {};
    for (const r of rows) {
      out[r.key] = JSON.parse(r.value_json);
    }
    return out;
  }

  exportLoraRecords(options?: LoraExportOptions): LoraExportRecord[] {
    const clauses: string[] = ['tier >= 1'];
    const params: Array<string | number> = [];

    if (options?.sectorId) {
      clauses.push('sector_id = ?');
      params.push(options.sectorId);
    }
    if (options?.onlyApproved) {
      clauses.push('approved = 1');
    }
    if (typeof options?.minConfidence === 'number') {
      clauses.push('confidence >= ?');
      params.push(options.minConfidence);
    }

    const sql = `SELECT trace_id, sector_id, tier, system_prompt, user_prompt, output_json, confidence
                 FROM traces
                 WHERE ${clauses.join(' AND ')}
                 ORDER BY created_at ASC`;

    const rows = this.db.prepare(sql).all(...params) as Array<{
      trace_id: string;
      sector_id: string;
      tier: number;
      system_prompt: string;
      user_prompt: string;
      output_json: string;
      confidence: number;
    }>;

    return rows.map((row) => ({
      messages: [
        { role: 'system', content: row.system_prompt },
        { role: 'user', content: row.user_prompt },
        { role: 'assistant', content: row.output_json },
      ],
      metadata: {
        traceId: row.trace_id,
        sectorId: row.sector_id,
        tier: Number(row.tier),
        confidence: Number(row.confidence),
      },
    }));
  }

  exportLoraJsonl(options?: LoraExportOptions): string {
    const records = this.exportLoraRecords(options);
    return records.map((r) => JSON.stringify({ messages: r.messages })).join('\n');
  }

  energySummary(): { totalTraces: number; totalLocalWh: number; totalSavedWh: number } {
    const row = this.db
      .prepare('SELECT COUNT(*) AS n, COALESCE(SUM(local_wh), 0) AS lw, COALESCE(SUM(saved_wh), 0) AS sw FROM traces')
      .get() as { n: number; lw: number; sw: number };
    return {
      totalTraces: Number(row.n),
      totalLocalWh: Number(Number(row.lw).toFixed(6)),
      totalSavedWh: Number(Number(row.sw).toFixed(6)),
    };
  }

  close(): void {
    this.db.close();
  }
}
