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
  origin?: 'runtime' | 'teacher-synth' | 'augmented' | 'human-golden';
  feedbackNote?: string;
  localWh: number;
  savedWh: number;
}

export interface ListTracesFilter {
  sectorId?: string;
  onlyEscalated?: boolean;
  onlyUnapproved?: boolean;
  onlyApproved?: boolean;
  limit?: number;
}

export interface StoredTraceRow {
  traceId: string;
  sectorId: string;
  tier: number;
  origin: 'runtime' | 'teacher-synth' | 'augmented' | 'human-golden';
  systemPrompt: string;
  userPrompt: string;
  outputJson: Record<string, unknown>;
  confidence: number;
  approved: boolean;
  feedbackNote: string;
  localWh: number;
  savedWh: number;
  createdAt: string;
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
        tier REAL NOT NULL,
        origin TEXT NOT NULL DEFAULT 'runtime',
        system_prompt TEXT NOT NULL,
        user_prompt TEXT NOT NULL,
        output_json TEXT NOT NULL,
        confidence REAL NOT NULL,
        approved INTEGER NOT NULL DEFAULT 0,
        feedback_note TEXT NOT NULL DEFAULT '',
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

    // Backwards-compatible migration for existing v0.1.0 trace databases
    const cols = this.db.prepare('PRAGMA table_info(traces)').all() as Array<{ name: string }>;
    const colNames = new Set(cols.map((c) => c.name));
    if (!colNames.has('origin')) {
      this.db.exec("ALTER TABLE traces ADD COLUMN origin TEXT NOT NULL DEFAULT 'runtime'");
    }
    if (!colNames.has('feedback_note')) {
      this.db.exec("ALTER TABLE traces ADD COLUMN feedback_note TEXT NOT NULL DEFAULT ''");
    }
  }

  recordTrace(trace: StoredTraceInput): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO traces(
          trace_id, sector_id, tier, origin, system_prompt, user_prompt,
          output_json, confidence, approved, feedback_note, local_wh, saved_wh, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        trace.traceId,
        trace.sectorId,
        trace.tier,
        trace.origin ?? 'runtime',
        trace.systemPrompt,
        trace.userPrompt,
        JSON.stringify(trace.outputJson),
        trace.confidence,
        trace.approved ? 1 : 0,
        trace.feedbackNote ?? '',
        trace.localWh,
        trace.savedWh,
        new Date().toISOString(),
      );
  }

  approveTrace(traceId: string): boolean {
    const res = this.db.prepare('UPDATE traces SET approved = 1 WHERE trace_id = ?').run(traceId);
    return Number(res.changes) > 0;
  }

  getTrace(traceId: string): StoredTraceRow | undefined {
    const row = this.db
      .prepare(
        `SELECT trace_id, sector_id, tier, origin, system_prompt, user_prompt,
                output_json, confidence, approved, feedback_note, local_wh, saved_wh, created_at
         FROM traces WHERE trace_id = ?`,
      )
      .get(traceId) as
      | {
          trace_id: string;
          sector_id: string;
          tier: number;
          origin: StoredTraceRow['origin'];
          system_prompt: string;
          user_prompt: string;
          output_json: string;
          confidence: number;
          approved: number;
          feedback_note: string;
          local_wh: number;
          saved_wh: number;
          created_at: string;
        }
      | undefined;
    if (!row) return undefined;
    return {
      traceId: row.trace_id,
      sectorId: row.sector_id,
      tier: Number(row.tier),
      origin: row.origin,
      systemPrompt: row.system_prompt,
      userPrompt: row.user_prompt,
      outputJson: JSON.parse(row.output_json) as Record<string, unknown>,
      confidence: Number(row.confidence),
      approved: Number(row.approved) === 1,
      feedbackNote: row.feedback_note,
      localWh: Number(row.local_wh),
      savedWh: Number(row.saved_wh),
      createdAt: row.created_at,
    };
  }

  listTraces(filter?: ListTracesFilter): StoredTraceRow[] {
    const clauses: string[] = ['1 = 1'];
    const params: Array<string | number> = [];
    if (filter?.sectorId) {
      clauses.push('sector_id = ?');
      params.push(filter.sectorId);
    }
    if (filter?.onlyEscalated) {
      clauses.push('tier >= 2');
    }
    if (filter?.onlyUnapproved) {
      clauses.push('approved = 0');
    }
    if (filter?.onlyApproved) {
      clauses.push('approved = 1');
    }
    const limit = Math.max(1, Math.min(500, filter?.limit ?? 100));
    params.push(limit);

    const rows = this.db
      .prepare(
        `SELECT trace_id, sector_id, tier, origin, system_prompt, user_prompt,
                output_json, confidence, approved, feedback_note, local_wh, saved_wh, created_at
         FROM traces
         WHERE ${clauses.join(' AND ')}
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(...params) as Array<{
      trace_id: string;
      sector_id: string;
      tier: number;
      origin: StoredTraceRow['origin'];
      system_prompt: string;
      user_prompt: string;
      output_json: string;
      confidence: number;
      approved: number;
      feedback_note: string;
      local_wh: number;
      saved_wh: number;
      created_at: string;
    }>;

    return rows.map((row) => ({
      traceId: row.trace_id,
      sectorId: row.sector_id,
      tier: Number(row.tier),
      origin: row.origin,
      systemPrompt: row.system_prompt,
      userPrompt: row.user_prompt,
      outputJson: JSON.parse(row.output_json) as Record<string, unknown>,
      confidence: Number(row.confidence),
      approved: Number(row.approved) === 1,
      feedbackNote: row.feedback_note,
      localWh: Number(row.local_wh),
      savedWh: Number(row.saved_wh),
      createdAt: row.created_at,
    }));
  }

  reviewTrace(
    traceId: string,
    update: {
      approved?: boolean;
      editedOutputJson?: Record<string, unknown>;
      feedbackNote?: string;
    },
  ): StoredTraceRow | undefined {
    const existing = this.getTrace(traceId);
    if (!existing) return undefined;
    const nextApproved = update.approved ?? existing.approved;
    const nextOutput = update.editedOutputJson ?? existing.outputJson;
    const nextNote = update.feedbackNote ?? existing.feedbackNote;
    this.db
      .prepare('UPDATE traces SET approved = ?, output_json = ?, feedback_note = ? WHERE trace_id = ?')
      .run(nextApproved ? 1 : 0, JSON.stringify(nextOutput), nextNote, traceId);
    return this.getTrace(traceId);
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
