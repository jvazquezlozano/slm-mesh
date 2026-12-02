import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { ChunkingOptions } from './types.ts';
import type { SqliteHybridKb } from './sqliteKb.ts';
import {
  SUPPORTED_KB_EXTENSIONS,
  extractDocumentFromBuffer,
  extractDocumentFromFile,
} from './extractors.ts';

export type IngestionJobStatus = 'queued' | 'running' | 'paused' | 'completed' | 'failed';

export interface IngestionJobSnapshot {
  jobId: string;
  kind: 'directory' | 'buffer';
  rootPath: string;
  namespace: string;
  status: IngestionJobStatus;
  /** User-configurable CPU/IO resource budget slider: 10 (quiet background) .. 100 (full speed). */
  resourcePct: number;
  throttleDelayMs: number;
  totalFiles: number;
  processedFiles: number;
  ingested: number;
  updated: number;
  skipped: number;
  chunksWritten: number;
  avgMsPerFile: number;
  etaMs: number | null;
  errors: Array<{ source: string; message: string }>;
  startedAt: string;
  finishedAt: string | null;
  elapsedMs: number;
}

const SKIPPED_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.slm-mesh']);

function normalizeNamespace(ns?: string): string {
  if (!ns) return '';
  const cleaned = ns.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').trim();
  if (cleaned.includes('..')) {
    throw new Error(`Invalid KB namespace "${ns}"`);
  }
  return cleaned ? `${cleaned}/` : '';
}

export function clampResourcePct(pct?: number): number {
  if (typeof pct !== 'number' || Number.isNaN(pct)) return 50;
  return Math.max(10, Math.min(100, Math.round(pct)));
}

/**
 * Translates a 10%..100% resource slider into inter-file pacing delay (ms):
 * - 100% (Turbo / Overnight): 0 ms delay
 * - 50%  (Balanced):          ~60 ms delay
 * - 10%  (Eco / Silent PC):   ~450 ms delay
 */
export function computeThrottleDelayMs(resourcePct: number): number {
  const pct = clampResourcePct(resourcePct);
  if (pct >= 95) return 0;
  const ratio = (100 - pct) / 90; // 0..1
  return Math.round(ratio * ratio * 450);
}

/**
 * Pure ETA estimator for UI slider preview (before or during indexing):
 * Given remaining files, measured avg processing ms/file, and resourcePct, predicts total remaining ms.
 */
export function estimateIngestionEtaMs(params: {
  remainingFiles: number;
  avgWorkMsPerFile: number;
  resourcePct: number;
}): number {
  const remaining = Math.max(0, params.remainingFiles);
  if (remaining === 0) return 0;
  const throttle = computeThrottleDelayMs(params.resourcePct);
  const perFile = Math.max(1, params.avgWorkMsPerFile) + throttle;
  return Math.round(remaining * perFile);
}

/**
 * Crash-safe, resumable asynchronous KB ingestion queue backed by SQLite checkpoints:
 * - Persists every job and discovered file queue to SQLite (`checkpointDbPath`).
 * - If the PC shuts down or the user pauses mid-indexing (e.g. file 4,218 / 10,000),
 *   reopening and calling `resumeIncompleteJobs()` continues cleanly from file 4,219.
 * - Supports live resource throttling (`10%..100%`) with real-time ETA recalculation.
 */
export class AsyncIngestionQueue {
  private readonly kb: SqliteHybridKb;
  private readonly chunkOptions?: ChunkingOptions;
  private readonly db: DatabaseSync;
  private readonly jobs = new Map<string, IngestionJobSnapshot>();
  private readonly pausedJobs = new Set<string>();
  private readonly pendingJobIds: string[] = [];
  private readonly activeSleeps = new Set<() => void>();
  private draining = false;
  private closed = false;

  constructor(
    kb: SqliteHybridKb,
    options?: { chunkOptions?: ChunkingOptions; checkpointDbPath?: string },
  ) {
    this.kb = kb;
    this.chunkOptions = options?.chunkOptions;
    this.db = new DatabaseSync(options?.checkpointDbPath ?? ':memory:');
    this.initCheckpointSchema();
    this.hydrateSavedJobs();
  }

  private initCheckpointSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;

      CREATE TABLE IF NOT EXISTS ingestion_jobs (
        job_id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        root_path TEXT NOT NULL,
        namespace TEXT NOT NULL,
        status TEXT NOT NULL,
        resource_pct INTEGER NOT NULL,
        total_files INTEGER NOT NULL,
        processed_files INTEGER NOT NULL,
        ingested INTEGER NOT NULL,
        updated INTEGER NOT NULL,
        skipped INTEGER NOT NULL,
        chunks_written INTEGER NOT NULL,
        avg_ms_per_file REAL NOT NULL,
        errors_json TEXT NOT NULL,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        elapsed_ms REAL NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ingestion_job_files (
        job_id TEXT NOT NULL,
        abs_path TEXT NOT NULL,
        source TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        PRIMARY KEY (job_id, abs_path)
      );

      CREATE INDEX IF NOT EXISTS idx_ing_files_job_status ON ingestion_job_files(job_id, status);
    `);
  }

  private hydrateSavedJobs(): void {
    const rows = this.db.prepare('SELECT * FROM ingestion_jobs ORDER BY started_at ASC').all() as Array<{
      job_id: string;
      kind: 'directory' | 'buffer';
      root_path: string;
      namespace: string;
      status: IngestionJobStatus;
      resource_pct: number;
      total_files: number;
      processed_files: number;
      ingested: number;
      updated: number;
      skipped: number;
      chunks_written: number;
      avg_ms_per_file: number;
      errors_json: string;
      started_at: string;
      finished_at: string | null;
      elapsed_ms: number;
    }>;

    for (const r of rows) {
      // Any job that was "running" when the PC powered off becomes "paused" (resumable!)
      const recoveredStatus: IngestionJobStatus = r.status === 'running' ? 'paused' : r.status;
      const throttleDelayMs = computeThrottleDelayMs(r.resource_pct);
      const remaining = Math.max(0, r.total_files - r.processed_files);
      const snap: IngestionJobSnapshot = {
        jobId: r.job_id,
        kind: r.kind,
        rootPath: r.root_path,
        namespace: r.namespace,
        status: recoveredStatus,
        resourcePct: r.resource_pct,
        throttleDelayMs,
        totalFiles: r.total_files,
        processedFiles: r.processed_files,
        ingested: r.ingested,
        updated: r.updated,
        skipped: r.skipped,
        chunksWritten: r.chunks_written,
        avgMsPerFile: r.avg_ms_per_file,
        etaMs:
          recoveredStatus === 'completed' || recoveredStatus === 'failed'
            ? 0
            : estimateIngestionEtaMs({
                remainingFiles: remaining,
                avgWorkMsPerFile: r.avg_ms_per_file || 25,
                resourcePct: r.resource_pct,
              }),
        errors: JSON.parse(r.errors_json) as Array<{ source: string; message: string }>,
        startedAt: r.started_at,
        finishedAt: r.finished_at,
        elapsedMs: r.elapsed_ms,
      };
      this.jobs.set(snap.jobId, snap);
      if (recoveredStatus === 'paused') {
        this.pausedJobs.add(snap.jobId);
        this.persistJob(snap);
      }
    }
  }

  private persistJob(job: IngestionJobSnapshot): void {
    if (this.closed) return;
    this.db
      .prepare(
        `INSERT OR REPLACE INTO ingestion_jobs(
          job_id, kind, root_path, namespace, status, resource_pct,
          total_files, processed_files, ingested, updated, skipped, chunks_written,
          avg_ms_per_file, errors_json, started_at, finished_at, elapsed_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        job.jobId,
        job.kind,
        job.rootPath,
        job.namespace,
        job.status,
        job.resourcePct,
        job.totalFiles,
        job.processedFiles,
        job.ingested,
        job.updated,
        job.skipped,
        job.chunksWritten,
        job.avgMsPerFile,
        JSON.stringify(job.errors),
        job.startedAt,
        job.finishedAt,
        job.elapsedMs,
      );
  }

  getJob(jobId: string): IngestionJobSnapshot | undefined {
    const j = this.jobs.get(jobId);
    return j ? { ...j, errors: [...j.errors] } : undefined;
  }

  listJobs(): IngestionJobSnapshot[] {
    return [...this.jobs.values()]
      .map((j) => ({ ...j, errors: [...j.errors] }))
      .reverse();
  }

  /** Adjusts the 10%..100% resource slider live and immediately recalculates ETA. */
  setJobResourcePct(jobId: string, resourcePct: number): IngestionJobSnapshot {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error(`Unknown ingestion job "${jobId}"`);
    job.resourcePct = clampResourcePct(resourcePct);
    job.throttleDelayMs = computeThrottleDelayMs(job.resourcePct);
    const remaining = Math.max(0, job.totalFiles - job.processedFiles);
    job.etaMs =
      job.status === 'completed' || job.status === 'failed'
        ? 0
        : estimateIngestionEtaMs({
            remainingFiles: remaining,
            avgWorkMsPerFile: job.avgMsPerFile || 25,
            resourcePct: job.resourcePct,
          });
    this.persistJob(job);
    return { ...job, errors: [...job.errors] };
  }

  private interruptibleSleep(ms: number): Promise<void> {
    if (ms <= 0 || this.closed) return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        this.activeSleeps.delete(finish);
        resolve();
      };
      const timer = setTimeout(finish, ms);
      this.activeSleeps.add(finish);
    });
  }

  pauseJob(jobId: string): IngestionJobSnapshot {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error(`Unknown ingestion job "${jobId}"`);
    if (job.status === 'running' || job.status === 'queued') {
      this.pausedJobs.add(jobId);
      job.status = 'paused';
      this.persistJob(job);
      for (const wake of [...this.activeSleeps]) wake();
    }
    return { ...job, errors: [...job.errors] };
  }

  resumeJob(jobId: string): IngestionJobSnapshot {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error(`Unknown ingestion job "${jobId}"`);
    if (job.status === 'paused' || job.status === 'queued') {
      this.pausedJobs.delete(jobId);
      job.status = 'queued';
      this.persistJob(job);
      if (!this.pendingJobIds.includes(jobId)) {
        this.pendingJobIds.push(jobId);
      }
      void this.drain();
    }
    return { ...job, errors: [...job.errors] };
  }

  /** Automatically resumes all jobs interrupted by power loss or restart. */
  resumeIncompleteJobs(): string[] {
    const resumed: string[] = [];
    for (const job of this.jobs.values()) {
      if (job.kind === 'directory' && (job.status === 'paused' || job.status === 'queued')) {
        this.resumeJob(job.jobId);
        resumed.push(job.jobId);
      }
    }
    return resumed;
  }

  async waitForJob(jobId: string, timeoutMs = 30_000): Promise<IngestionJobSnapshot> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const snap = this.getJob(jobId);
      if (!snap) throw new Error(`Unknown ingestion job "${jobId}"`);
      if (snap.status === 'completed' || snap.status === 'failed' || snap.status === 'paused') {
        return snap;
      }
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`Timed out waiting for ingestion job "${jobId}"`);
  }

  submitBuffer(params: {
    filename: string;
    buffer: Buffer;
    namespace?: string;
    chunkOptions?: ChunkingOptions;
  }): IngestionJobSnapshot {
    const prefix = normalizeNamespace(params.namespace);
    const safeName = path.basename(params.filename).replace(/\\/g, '/');
    const source = `${prefix}${safeName}`;
    const job: IngestionJobSnapshot = {
      jobId: `ing-${randomUUID().slice(0, 8)}`,
      kind: 'buffer',
      rootPath: safeName,
      namespace: prefix.replace(/\/$/, ''),
      status: 'running',
      resourcePct: 100,
      throttleDelayMs: 0,
      totalFiles: 1,
      processedFiles: 0,
      ingested: 0,
      updated: 0,
      skipped: 0,
      chunksWritten: 0,
      avgMsPerFile: 0,
      etaMs: null,
      errors: [],
      startedAt: new Date().toISOString(),
      finishedAt: null,
      elapsedMs: 0,
    };
    this.jobs.set(job.jobId, job);
    this.persistJob(job);

    void (async () => {
      const t0 = performance.now();
      try {
        const extracted = await extractDocumentFromBuffer(safeName, params.buffer);
        const res = await this.kb.ingestText(source, extracted.text, params.chunkOptions ?? this.chunkOptions);
        job.processedFiles = 1;
        if (res.status === 'ingested') job.ingested = 1;
        else if (res.status === 'updated') job.updated = 1;
        else job.skipped = 1;
        job.chunksWritten = res.chunksWritten;
        job.status = 'completed';
      } catch (err) {
        job.processedFiles = 1;
        job.errors.push({ source, message: err instanceof Error ? err.message : String(err) });
        job.status = 'failed';
      } finally {
        job.elapsedMs = Number((performance.now() - t0).toFixed(2));
        job.avgMsPerFile = job.elapsedMs;
        job.etaMs = 0;
        job.finishedAt = new Date().toISOString();
        this.persistJob(job);
      }
    })();

    return { ...job, errors: [...job.errors] };
  }

  submitDirectory(params: {
    dirPath: string;
    namespace?: string;
    resourcePct?: number;
    chunkOptions?: ChunkingOptions;
  }): IngestionJobSnapshot {
    const prefix = normalizeNamespace(params.namespace);
    const root = path.resolve(params.dirPath);
    const pct = clampResourcePct(params.resourcePct ?? 50);

    const job: IngestionJobSnapshot = {
      jobId: `ing-${randomUUID().slice(0, 8)}`,
      kind: 'directory',
      rootPath: root,
      namespace: prefix.replace(/\/$/, ''),
      status: 'queued',
      resourcePct: pct,
      throttleDelayMs: computeThrottleDelayMs(pct),
      totalFiles: 0,
      processedFiles: 0,
      ingested: 0,
      updated: 0,
      skipped: 0,
      chunksWritten: 0,
      avgMsPerFile: 0,
      etaMs: null,
      errors: [],
      startedAt: new Date().toISOString(),
      finishedAt: null,
      elapsedMs: 0,
    };

    this.jobs.set(job.jobId, job);
    this.persistJob(job);
    this.pendingJobIds.push(job.jobId);
    void this.drain(params.chunkOptions);
    return { ...job, errors: [...job.errors] };
  }

  private async drain(chunkOptions?: ChunkingOptions): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.pendingJobIds.length > 0) {
        const jobId = this.pendingJobIds.shift()!;
        await this.processDirectoryJob(jobId, chunkOptions);
      }
    } finally {
      this.draining = false;
    }
  }

  private async processDirectoryJob(jobId: string, chunkOptions?: ChunkingOptions): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job || this.pausedJobs.has(jobId)) return;

    const runStart = performance.now();
    job.status = 'running';
    this.persistJob(job);

    try {
      // Discover files only on first run (when checkpoint table has 0 files for this job)
      const existingCount = (
        this.db.prepare('SELECT COUNT(*) AS n FROM ingestion_job_files WHERE job_id = ?').get(jobId) as {
          n: number;
        }
      ).n;

      if (existingCount === 0) {
        const files: string[] = [];
        const walk = async (cur: string) => {
          const entries = await fs.readdir(cur, { withFileTypes: true });
          for (const entry of entries) {
            if (entry.name.startsWith('.') || SKIPPED_DIRS.has(entry.name)) continue;
            const full = path.join(cur, entry.name);
            if (entry.isDirectory()) {
              await walk(full);
            } else if (entry.isFile() && SUPPORTED_KB_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
              files.push(full);
            }
          }
        };
        await walk(job.rootPath);
        files.sort();

        const prefix = job.namespace ? `${job.namespace}/` : '';
        const insertFile = this.db.prepare(
          'INSERT OR IGNORE INTO ingestion_job_files(job_id, abs_path, source, status) VALUES (?, ?, ?, ?)',
        );
        this.db.exec('BEGIN');
        try {
          for (const f of files) {
            const rel = path.relative(job.rootPath, f).replace(/\\/g, '/');
            insertFile.run(jobId, f, `${prefix}${rel}`, 'pending');
          }
          this.db.exec('COMMIT');
        } catch (err) {
          this.db.exec('ROLLBACK');
          throw err;
        }
        job.totalFiles = files.length;
        this.persistJob(job);
      }

      const pendingFiles = this.db
        .prepare("SELECT abs_path, source FROM ingestion_job_files WHERE job_id = ? AND status = 'pending' ORDER BY abs_path ASC")
        .all(jobId) as Array<{ abs_path: string; source: string }>;

      const markFile = this.db.prepare(
        'UPDATE ingestion_job_files SET status = ? WHERE job_id = ? AND abs_path = ?',
      );

      for (const item of pendingFiles) {
        if (this.closed) return;
        if (this.pausedJobs.has(jobId)) {
          job.status = 'paused';
          this.persistJob(job);
          return;
        }

        const fStart = performance.now();
        try {
          const extracted = await extractDocumentFromFile(item.abs_path);
          if (this.closed) return;
          const res = await this.kb.ingestText(
            item.source,
            extracted.text,
            chunkOptions ?? this.chunkOptions,
          );
          if (this.closed) return;
          if (res.status === 'ingested') job.ingested++;
          else if (res.status === 'updated') job.updated++;
          else job.skipped++;
          job.chunksWritten += res.chunksWritten;
          markFile.run('done', jobId, item.abs_path);
        } catch (err) {
          if (this.closed) return;
          job.errors.push({
            source: item.source,
            message: err instanceof Error ? err.message : String(err),
          });
          markFile.run('failed', jobId, item.abs_path);
        }

        const workMs = Math.max(0.5, performance.now() - fStart);
        job.processedFiles += 1;
        job.avgMsPerFile =
          job.avgMsPerFile === 0
            ? Number(workMs.toFixed(2))
            : Number((job.avgMsPerFile * 0.7 + workMs * 0.3).toFixed(2));
        job.elapsedMs = Number((job.elapsedMs + workMs).toFixed(2));

        const remaining = Math.max(0, job.totalFiles - job.processedFiles);
        job.throttleDelayMs = computeThrottleDelayMs(job.resourcePct);
        job.etaMs = estimateIngestionEtaMs({
          remainingFiles: remaining,
          avgWorkMsPerFile: job.avgMsPerFile,
          resourcePct: job.resourcePct,
        });
        this.persistJob(job);

        if (remaining > 0 && !this.closed) {
          if (job.throttleDelayMs > 0) {
            await this.interruptibleSleep(job.throttleDelayMs);
          } else {
            await new Promise((r) => setImmediate(r));
          }
        }
      }

      job.etaMs = 0;
      job.finishedAt = new Date().toISOString();
      job.elapsedMs = Number((job.elapsedMs + (performance.now() - runStart) * 0.001).toFixed(2));
      job.status =
        job.errors.length > 0 && job.ingested + job.updated + job.skipped === 0 ? 'failed' : 'completed';
      this.persistJob(job);
    } catch (err) {
      job.errors.push({ source: job.rootPath, message: err instanceof Error ? err.message : String(err) });
      job.status = 'failed';
      job.finishedAt = new Date().toISOString();
      this.persistJob(job);
    }
  }

  close(): void {
    this.closed = true;
    for (const wake of [...this.activeSleeps]) wake();
    this.db.close();
  }
}
