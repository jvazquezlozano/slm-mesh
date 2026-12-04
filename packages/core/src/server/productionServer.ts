import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { runDoctor } from '../doctor.ts';
import { WorkspaceManager } from '../workspace/workspaceManager.ts';
import type {
  KbWorkspaceConfig,
  McpServerConfigEntry,
  PipelineConfig,
  SerializableSectorConfig,
  WorkspaceConfig,
} from '../workspace/types.ts';

export interface ProductionServerOptions {
  workspaceDir: string;
  port?: number;
  host?: string;
  /** Optional API key protecting all `/v1/*` routes except `/v1/health` (recommended for LAN). */
  apiKey?: string;
  /** Background TTL sweep cadence in ms (default 15_000). Set 0 to disable timer. */
  ttlSweepIntervalMs?: number;
  /** Automatically resume any interrupted SQLite-checkpointed ingestion jobs on boot (default true). */
  autoResumeJobs?: boolean;
  /** When true and tier1 is still in `mock` mode, auto-connect to a running local llama-server/colibri/Ollama. */
  autoConnectLocal?: boolean;
  /** Optional handler for serving the Studio UI at `/` or `/studio`. */
  studioHtmlProvider?: () => string;
}

const LOCAL_SERVER_CANDIDATES = [
  { name: 'llama-server', baseUrl: 'http://127.0.0.1:8080', watts: 18 },
  { name: 'JustVugg/colibri', baseUrl: 'http://127.0.0.1:8000', watts: 18 },
  { name: 'Ollama', baseUrl: 'http://127.0.0.1:11434', watts: 20 },
];

async function detectRunningLocalServer(): Promise<{
  name: string;
  baseUrl: string;
  model: string;
  watts: number;
} | null> {
  for (const cand of LOCAL_SERVER_CANDIDATES) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 900);
    try {
      const resp = await fetch(`${cand.baseUrl}/v1/models`, { signal: controller.signal });
      if (!resp.ok) continue;
      const json = (await resp.json().catch(() => ({}))) as {
        data?: Array<{ id?: string }>;
        models?: Array<{ name?: string; model?: string }>;
      };
      const firstId =
        json.data?.[0]?.id ??
        json.models?.[0]?.name ??
        json.models?.[0]?.model ??
        'local-slm';
      return { name: cand.name, baseUrl: cand.baseUrl, model: firstId, watts: cand.watts };
    } catch {
      // try next candidate
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

export interface RunningProductionServer {
  url: string;
  host: string;
  port: number;
  workspace: WorkspaceManager;
  close: () => Promise<void>;
}

const MAX_JSON_BYTES = 2 * 1024 * 1024; // 2 MB cap for regular API calls
const MAX_UPLOAD_JSON_BYTES = 16 * 1024 * 1024; // 16 MB cap for browser folder/file batch ingest

function setSecurityHeaders(res: http.ServerResponse): void {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader(
    'content-security-policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-src 'self';",
  );
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  setSecurityHeaders(res);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(
  req: http.IncomingMessage,
  maxBytes = MAX_JSON_BYTES,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    let raw = '';
    req.on('data', (chunk: Buffer) => {
      bytes += chunk.byteLength;
      if (bytes > maxBytes) {
        reject(new Error(`Request payload exceeds ${maxBytes} bytes limit`));
        req.destroy();
        return;
      }
      raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw) as Record<string, unknown>);
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function isAuthorized(req: http.IncomingMessage, expectedKey?: string): boolean {
  if (!expectedKey) return true;
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    return constantTimeEquals(auth.slice(7).trim(), expectedKey);
  }
  const xKey = req.headers['x-api-key'];
  if (typeof xKey === 'string') {
    return constantTimeEquals(xKey.trim(), expectedKey);
  }
  return false;
}

function redactWorkspaceConfig(cfg: WorkspaceConfig): WorkspaceConfig {
  const clone = structuredClone(cfg);
  if (clone.runtime.tier1.apiKey) clone.runtime.tier1.apiKey = '[REDACTED]';
  if (clone.runtime.tier2?.apiKey) clone.runtime.tier2.apiKey = '[REDACTED]';
  if (clone.runtime.teacher?.apiKey) clone.runtime.teacher.apiKey = '[REDACTED]';
  return clone;
}

/**
 * Headless Production Runtime Server (`slm-mesh serve`) backed by persistent `WorkspaceManager`:
 * - Zero hardcoded domains/sectors (100% driven by `<workspaceDir>/mesh.json`)
 * - Full `/v1/*` REST API + OpenAI-compatible `/v1/chat/completions` & `/v1/models`
 * - Real background TTL reaper for sectors & lazy MCP servers
 * - Optional Bearer API-key authentication & crash-safe ingestion auto-resume
 */
export async function startProductionServer(
  options: ProductionServerOptions,
): Promise<RunningProductionServer> {
  const host = options.host ?? '127.0.0.1';
  const requestedPort = options.port ?? 4100;
  const apiKey = options.apiKey ?? process.env.SLM_MESH_API_KEY;
  const startedAtMs = Date.now();

  const workspace = WorkspaceManager.open(options.workspaceDir);
  const doctor = await runDoctor();

  if (options.autoConnectLocal && workspace.getConfig().runtime.tier1.mode === 'mock') {
    const detected = await detectRunningLocalServer();
    if (detected) {
      const rt = workspace.getConfig().runtime;
      workspace.updateRuntime({
        ...rt,
        tier1: {
          ...rt.tier1,
          mode: 'openai-compat',
          baseUrl: detected.baseUrl,
          model: detected.model,
          assumedLocalWatts: detected.watts,
        },
      });
    }
  }

  if (options.autoResumeJobs !== false) {
    workspace.ingestionQueue.resumeIncompleteJobs();
  }

  let reaperSweeps = 0;
  let reaperTimer: NodeJS.Timeout | null = null;
  const sweepMs = options.ttlSweepIntervalMs ?? 15_000;
  if (sweepMs > 0) {
    reaperTimer = setInterval(() => {
      workspace.loadBalancer.lifecycle.sweep();
      workspace.mcpGateway.sweepIdleServers();
      void workspace.sleepTrainer.tickIdleScheduler().catch(() => {});
      reaperSweeps++;
    }, sweepMs);
    reaperTimer.unref();
  }

  const server = http.createServer(async (req, res) => {
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', `http://${host}`);
    const pathname = url.pathname;

    try {
      // Optional Studio UI entrypoint (when not in --headless mode)
      if (method === 'GET' && (pathname === '/' || pathname === '/studio') && options.studioHtmlProvider) {
        setSecurityHeaders(res);
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(options.studioHtmlProvider());
        return;
      }

      // Public liveness healthcheck
      if (method === 'GET' && pathname === '/v1/health') {
        const sectors = workspace.loadBalancer.lifecycle.snapshot();
        const awake = sectors.filter((s) => s.state === 'hot').length;
        sendJson(res, 200, {
          ok: true,
          workspace: workspace.getConfig().name,
          rootDir: workspace.rootDir,
          nodeVersion: doctor.nodeVersion,
          fts5Ok: doctor.nodeSqliteFts5,
          uptimeSec: Number(((Date.now() - startedAtMs) / 1000).toFixed(1)),
          rssMb: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1)),
          sectorsAwake: awake,
          sectorsDormant: sectors.length - awake,
        });
        return;
      }

      // Enforce optional API key on all other `/v1/*` routes
      if (pathname.startsWith('/v1/') && !isAuthorized(req, apiKey)) {
        sendJson(res, 401, { error: 'Unauthorized: valid Bearer token or x-api-key required' });
        return;
      }

      // Metrics & telemetry
      if (method === 'GET' && pathname === '/v1/metrics') {
        const auditLog = workspace.mcpGateway.getAuditLog();
        const approvedTraces = workspace.traceStore.listTraces({ onlyApproved: true, limit: 500 });
        const pendingTraces = workspace.traceStore.listTraces({ onlyUnapproved: true, limit: 500 });
        const autoTrainThreshold = 30;
        const neuralApproved = approvedTraces.filter((t) => t.tier >= 1).length;
        sendJson(res, 200, {
          uptimeSec: Number(((Date.now() - startedAtMs) / 1000).toFixed(1)),
          rssMb: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1)),
          reaperSweeps,
          sectors: workspace.loadBalancer.lifecycle.snapshot(),
          kbStats: workspace.kb.stats(),
          kbInventory: workspace.kb.inventory(),
          energy: workspace.traceStore.energySummary(),
          ingestionJobs: workspace.ingestionQueue.listJobs(),
          mcpStatuses: workspace.mcpGateway.listServerStatuses(),
          autoTraining: {
            approvedNeuralTraces: neuralApproved,
            pendingReviewTraces: pendingTraces.length,
            threshold: autoTrainThreshold,
            progressPct: Math.min(100, Math.round((neuralApproved / autoTrainThreshold) * 100)),
            readyForSleepTraining: neuralApproved >= autoTrainThreshold,
          },
          sleepTraining: workspace.sleepTrainer.statusSummary(),
          firewall: {
            total: auditLog.length,
            blocked: auditLog.filter((a) => !a.allowed).length,
          },
        });
        return;
      }

      // Workspace config & runtime/KB updates
      if (method === 'GET' && pathname === '/v1/workspace') {
        sendJson(res, 200, redactWorkspaceConfig(workspace.getConfig()));
        return;
      }
      if (method === 'PUT' && pathname === '/v1/workspace/runtime') {
        const body = await readJsonBody(req);
        const updated = workspace.updateRuntime(body as unknown as WorkspaceConfig['runtime']);
        sendJson(res, 200, redactWorkspaceConfig(updated));
        return;
      }
      if (method === 'POST' && pathname === '/v1/runtime/autodetect') {
        const detected = await detectRunningLocalServer();
        if (!detected) {
          sendJson(res, 404, {
            connected: false,
            error: 'No local OpenAI-compatible server detected on :8080 (llama-server), :8000 (colibri), or :11434 (Ollama)',
          });
          return;
        }
        const rt = workspace.getConfig().runtime;
        const updated = workspace.updateRuntime({
          ...rt,
          tier1: {
            ...rt.tier1,
            mode: 'openai-compat',
            baseUrl: detected.baseUrl,
            model: detected.model,
            assumedLocalWatts: detected.watts,
          },
        });
        sendJson(res, 200, { connected: true, detected, workspace: redactWorkspaceConfig(updated) });
        return;
      }
      if (method === 'PUT' && pathname === '/v1/workspace/kb') {
        const body = await readJsonBody(req);
        const updated = workspace.updateKbConfig(body as Partial<KbWorkspaceConfig>);
        sendJson(res, 200, redactWorkspaceConfig(updated));
        return;
      }

      // Optional external starter templates (`templates/*.json` — never hardcoded in engine!)
      if (method === 'GET' && pathname === '/v1/templates') {
        const templatesDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../../../templates');
        const list: Array<{ id: string; name: string; description: string; sectorCount: number }> = [];
        if (fs.existsSync(templatesDir)) {
          for (const file of fs.readdirSync(templatesDir).sort()) {
            if (!file.endsWith('.json')) continue;
            const parsed = JSON.parse(fs.readFileSync(path.join(templatesDir, file), 'utf8')) as WorkspaceConfig;
            list.push({
              id: file.replace(/\.json$/, ''),
              name: parsed.name,
              description: parsed.description ?? '',
              sectorCount: parsed.sectors?.length ?? 0,
            });
          }
        }
        sendJson(res, 200, { templates: list });
        return;
      }

      if (method === 'POST' && pathname === '/v1/workspace/template') {
        const body = await readJsonBody(req);
        const templateId = String(body.templateId ?? '').replace(/[^a-z0-9_-]/gi, '');
        if (!templateId) {
          sendJson(res, 400, { error: 'Field "templateId" is required' });
          return;
        }
        const templatesDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../../../templates');
        const tplPath = path.join(templatesDir, `${templateId}.json`);
        if (!fs.existsSync(tplPath)) {
          sendJson(res, 404, { error: `Template "${templateId}" not found` });
          return;
        }
        const parsed = JSON.parse(fs.readFileSync(tplPath, 'utf8')) as WorkspaceConfig;
        const updated = await workspace.applyTemplateConfig(parsed);
        sendJson(res, 200, redactWorkspaceConfig(updated));
        return;
      }

      // Sectors CRUD & lifecycle sweep
      if (method === 'GET' && pathname === '/v1/sectors') {
        sendJson(res, 200, {
          configs: workspace.getConfig().sectors,
          states: workspace.loadBalancer.lifecycle.snapshot(),
        });
        return;
      }
      if (method === 'POST' && pathname === '/v1/sectors') {
        const body = await readJsonBody(req);
        const updated = workspace.upsertSector(body as unknown as SerializableSectorConfig);
        sendJson(res, 200, { sectors: updated.sectors, states: workspace.loadBalancer.lifecycle.snapshot() });
        return;
      }
      if (method === 'POST' && pathname === '/v1/sectors/sweep') {
        const body = await readJsonBody(req);
        const mode = body.mode;
        const now =
          mode === 'warm'
            ? Date.now() + 120_000
            : mode === 'cold'
              ? Date.now() + 1_200_000
              : Date.now();
        const report = workspace.loadBalancer.lifecycle.sweep(now);
        const cooledMcp = workspace.mcpGateway.sweepIdleServers(now);
        sendJson(res, 200, { report, cooledMcp, states: workspace.loadBalancer.lifecycle.snapshot() });
        return;
      }

      const sectorMatch = pathname.match(/^\/v1\/sectors\/([^/]+)(?:\/(invoke))?$/);
      if (sectorMatch) {
        const sectorId = decodeURIComponent(sectorMatch[1]);
        const subAction = sectorMatch[2];
        if (method === 'DELETE' && !subAction) {
          const deleted = workspace.deleteSector(sectorId);
          sendJson(res, deleted ? 200 : 404, { deleted, sectorId });
          return;
        }
        if (method === 'POST' && subAction === 'invoke') {
          const body = await readJsonBody(req);
          const text = typeof body.text === 'string' ? body.text : '';
          if (!text.trim()) {
            sendJson(res, 400, { error: 'Field "text" is required' });
            return;
          }
          const decision = await workspace.loadBalancer.dispatch({
            text,
            metadata: (body.metadata as Record<string, unknown> | undefined) ?? undefined,
            forceSectorId: sectorId,
          });
          sendJson(res, 200, decision);
          return;
        }
      }

      // Unified Chat-First Workbench endpoint (Pure Markdown Chat | Auto Meta-Architect | Auto-Routed Mesh)
      if (method === 'POST' && pathname === '/v1/chat') {
        workspace.sleepTrainer.notifyChatActivity();
        const body = await readJsonBody(req);
        const text = typeof body.text === 'string' ? body.text : '';
        if (!text.trim()) {
          sendJson(res, 400, { error: 'Field "text" is required' });
          return;
        }
        const mode = typeof body.mode === 'string' ? body.mode : 'auto';
        const history = Array.isArray(body.history)
          ? (body.history as Array<{ role: 'user' | 'assistant'; content: string }>)
          : [];
        const forceSectorId = typeof body.sectorId === 'string' && body.sectorId ? body.sectorId : undefined;

        const normText = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        const autoArchitectIntent =
          mode === 'auto' &&
          !forceSectorId &&
          (/\b(crea|crear|haz|hacer|arma|armar|disena|disenar|construye|construir|genera|generar|monta|montar|quiero|necesito|build|create|design|make)\b.{0,50}\b(agentes?|micro-?agentes?|sectores?|grupo\s+de\s+agentes?|equipo\s+de\s+agentes?|agents?|agent\s+team)\b/i.test(
            normText,
          ) ||
            /^(un|una|unos|dos|tres)\s+(agentes?|micro-?agentes?|equipo|grupo)\s+(que|para|de)\b/i.test(
              normText,
            ));

        if (mode === 'architect' || autoArchitectIntent) {
          const proposal = await workspace.proposeArchitecture(text);
          sendJson(res, 200, { kind: 'architect_proposal', proposal });
          return;
        }

        const hasSectors = workspace.getConfig().sectors.length > 0;
        if (mode === 'pure' || (!hasSectors && !forceSectorId)) {
          const decision = await workspace.loadBalancer.pureChat({ text, history });
          sendJson(res, 200, { kind: 'chat_reply', decision });
          return;
        }

        const decision = await workspace.loadBalancer.dispatch({ text, forceSectorId });
        sendJson(res, 200, { kind: 'chat_reply', decision });
        return;
      }

      // Meta-Architect endpoints (propose & atomically apply micro-agent teams)
      if (method === 'POST' && pathname === '/v1/architect/propose') {
        const body = await readJsonBody(req);
        const goal = typeof body.goal === 'string' ? body.goal.trim() : '';
        if (!goal) {
          sendJson(res, 400, { error: 'Field "goal" is required' });
          return;
        }
        const proposal = await workspace.proposeArchitecture(goal);
        sendJson(res, 200, proposal);
        return;
      }

      if (method === 'POST' && pathname === '/v1/architect/apply') {
        const body = await readJsonBody(req);
        const sectors = Array.isArray(body.sectors)
          ? (body.sectors as SerializableSectorConfig[])
          : [];
        if (sectors.length === 0) {
          sendJson(res, 400, { error: 'Non-empty "sectors" array is required' });
          return;
        }
        const updated = workspace.applyProposedSectors(sectors);
        sendJson(res, 200, {
          sectors: updated.sectors,
          states: workspace.loadBalancer.lifecycle.snapshot(),
        });
        return;
      }

      // Automatic Cognitive Load Balancer dispatch
      if (method === 'POST' && pathname === '/v1/dispatch') {
        workspace.sleepTrainer.notifyChatActivity();
        const body = await readJsonBody(req);
        const text = typeof body.text === 'string' ? body.text : '';
        if (!text.trim()) {
          sendJson(res, 400, { error: 'Field "text" is required' });
          return;
        }
        const decision = await workspace.loadBalancer.dispatch({
          text,
          metadata: (body.metadata as Record<string, unknown> | undefined) ?? undefined,
          forceSectorId: typeof body.sectorId === 'string' ? body.sectorId : undefined,
        });
        sendJson(res, 200, decision);
        return;
      }

      // OpenAI-Compatible Models & Chat Completions Facade (`model: "slm-mesh/<sector>" | "slm-mesh/auto"`)
      if (method === 'GET' && pathname === '/v1/models') {
        const nowSec = Math.floor(Date.now() / 1000);
        const models = [
          { id: 'slm-mesh/auto', object: 'model', created: nowSec, owned_by: 'slm-mesh-local' },
          ...workspace.getConfig().sectors.map((s) => ({
            id: `slm-mesh/${s.id}`,
            object: 'model',
            created: nowSec,
            owned_by: 'slm-mesh-local',
          })),
        ];
        sendJson(res, 200, { object: 'list', data: models });
        return;
      }

      if (method === 'POST' && pathname === '/v1/chat/completions') {
        workspace.sleepTrainer.notifyChatActivity();
        const body = await readJsonBody(req);
        const model = typeof body.model === 'string' ? body.model : 'slm-mesh/auto';
        const messages = Array.isArray(body.messages)
          ? (body.messages as Array<{ role?: string; content?: string }>)
          : [];
        const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
        if (!lastUser.trim()) {
          sendJson(res, 400, { error: { message: 'messages array must include a non-empty user message' } });
          return;
        }

        const requestedSector = model.startsWith('slm-mesh/') ? model.slice('slm-mesh/'.length) : model;
        const forceSectorId =
          requestedSector && requestedSector !== 'auto' ? requestedSector : undefined;

        const decision = await workspace.loadBalancer.dispatch({
          text: lastUser,
          forceSectorId,
        });

        sendJson(res, 200, {
          id: `chatcmpl-${randomUUID().slice(0, 12)}`,
          object: 'chat.completion',
          created: Math.floor(Date.now() / 1000),
          model: `slm-mesh/${decision.sectorId}`,
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                content: JSON.stringify(decision.output),
              },
              finish_reason: 'stop',
            },
          ],
          usage: {
            prompt_tokens: decision.telemetry.promptTokensEst,
            completion_tokens: decision.telemetry.completionTokensEst,
            total_tokens:
              decision.telemetry.promptTokensEst + decision.telemetry.completionTokensEst,
          },
          x_slm_mesh: {
            traceId: decision.traceId,
            tier: decision.tier,
            sectorId: decision.sectorId,
            wakeStateBefore: decision.wakeStateBefore,
            escalatedFromTier1: decision.escalatedFromTier1,
            citations: decision.citations,
            extractedSpans: decision.extractedSpans ?? [],
            greenCompute: decision.telemetry.greenCompute,
          },
        });
        return;
      }

      // Pipelines CRUD & execution
      if (method === 'GET' && pathname === '/v1/pipelines') {
        sendJson(res, 200, { pipelines: workspace.getConfig().pipelines });
        return;
      }
      if (method === 'POST' && pathname === '/v1/pipelines') {
        const body = await readJsonBody(req);
        const updated = workspace.upsertPipeline(body as unknown as PipelineConfig);
        sendJson(res, 200, { pipelines: updated.pipelines });
        return;
      }
      const pipeMatch = pathname.match(/^\/v1\/pipelines\/([^/]+)(?:\/(run))?$/);
      if (pipeMatch) {
        const pipeId = decodeURIComponent(pipeMatch[1]);
        const sub = pipeMatch[2];
        if (method === 'DELETE' && !sub) {
          const deleted = workspace.deletePipeline(pipeId);
          sendJson(res, deleted ? 200 : 404, { deleted, pipelineId: pipeId });
          return;
        }
        if (method === 'POST' && sub === 'run') {
          const body = await readJsonBody(req);
          const result = await workspace.runConfiguredPipeline(
            pipeId,
            (body.input as Record<string, unknown> | undefined) ?? body,
          );
          sendJson(res, 200, result);
          return;
        }
      }

      // Hybrid KB inventory, query & resumable ingestion jobs
      if (method === 'GET' && pathname === '/v1/kb/inventory') {
        sendJson(res, 200, workspace.kb.inventory());
        return;
      }

      if (method === 'POST' && pathname === '/v1/kb/ingest/files') {
        const body = await readJsonBody(req, MAX_UPLOAD_JSON_BYTES);
        const files = Array.isArray(body.files)
          ? (body.files as Array<{
              filename?: string;
              contentBase64?: string;
              contentText?: string;
              namespace?: string;
            }>)
          : [];
        if (files.length === 0) {
          sendJson(res, 400, { error: 'Non-empty "files" array is required' });
          return;
        }
        const resourcePct = typeof body.resourcePct === 'number' ? body.resourcePct : 60;
        const kbRoot = path.resolve(workspace.rootDir, 'kb');
        fs.mkdirSync(kbRoot, { recursive: true });
        let written = 0;
        const savedSources: string[] = [];

        for (const f of files) {
          const nsPart =
            typeof f.namespace === 'string' && f.namespace.trim()
              ? f.namespace.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
              : '';
          const rawRel = String(f.filename ?? 'document.txt').replace(/\\/g, '/').replace(/^\/+/, '');
          const segments = `${nsPart ? `${nsPart}/` : ''}${rawRel}`
            .split('/')
            .map((s) => s.trim())
            .filter((s) => s && s !== '.' && s !== '..');
          if (segments.length === 0) continue;

          const relPath = segments.join('/');
          const destPath = path.resolve(kbRoot, relPath);
          if (!destPath.startsWith(`${kbRoot}${path.sep}`)) continue;

          const buf =
            typeof f.contentBase64 === 'string'
              ? Buffer.from(f.contentBase64, 'base64')
              : Buffer.from(String(f.contentText ?? ''), 'utf8');
          if (buf.byteLength === 0) continue;

          fs.mkdirSync(path.dirname(destPath), { recursive: true });
          fs.writeFileSync(destPath, buf);
          written++;
          savedSources.push(relPath);
        }

        if (written === 0) {
          sendJson(res, 400, { error: 'No valid non-empty supported files were uploaded' });
          return;
        }

        const job = workspace.ingestionQueue.submitDirectory({
          dirPath: kbRoot,
          resourcePct,
        });
        sendJson(res, 202, { accepted: written, savedSources, job });
        return;
      }

      if (method === 'POST' && pathname === '/v1/kb/query') {
        const body = await readJsonBody(req);
        const query = typeof body.query === 'string' ? body.query.trim() : '';
        if (!query) {
          sendJson(res, 400, { error: 'Field "query" is required' });
          return;
        }
        const cfg = workspace.getConfig().kb;
        const result = await workspace.kb.search(query, {
          topK: typeof body.topK === 'number' ? body.topK : 5,
          sourcePrefix: typeof body.sourcePrefix === 'string' ? body.sourcePrefix : undefined,
          lexicalWeight: typeof body.lexicalWeight === 'number' ? body.lexicalWeight : cfg.lexicalWeight,
          vectorWeight: typeof body.vectorWeight === 'number' ? body.vectorWeight : cfg.vectorWeight,
          rrfK: typeof body.rrfK === 'number' ? body.rrfK : cfg.rrfK,
        });
        sendJson(res, 200, result);
        return;
      }

      if (method === 'POST' && pathname === '/v1/kb/ingest/text') {
        const body = await readJsonBody(req);
        const filename = typeof body.filename === 'string' ? body.filename : 'document.md';
        const content = typeof body.content === 'string' ? body.content : '';
        const namespace = typeof body.namespace === 'string' ? body.namespace : undefined;
        if (!content.trim()) {
          sendJson(res, 400, { error: 'Field "content" is required' });
          return;
        }
        const job = workspace.ingestionQueue.submitBuffer({
          filename,
          buffer: Buffer.from(content, 'utf8'),
          namespace,
        });
        sendJson(res, 202, job);
        return;
      }

      if (method === 'POST' && pathname === '/v1/kb/ingest/directory') {
        const body = await readJsonBody(req);
        const dirPath = typeof body.dirPath === 'string' ? body.dirPath.trim() : '';
        if (!dirPath) {
          sendJson(res, 400, { error: 'Field "dirPath" is required' });
          return;
        }
        const job = workspace.ingestionQueue.submitDirectory({
          dirPath: path.resolve(dirPath),
          namespace: typeof body.namespace === 'string' ? body.namespace : undefined,
          resourcePct: typeof body.resourcePct === 'number' ? body.resourcePct : 50,
        });
        sendJson(res, 202, job);
        return;
      }

      if (method === 'GET' && pathname === '/v1/kb/jobs') {
        sendJson(res, 200, { jobs: workspace.ingestionQueue.listJobs() });
        return;
      }

      const jobMatch = pathname.match(/^\/v1\/kb\/jobs\/([^/]+)(?:\/(pause|resume))?$/);
      if (jobMatch) {
        const jobId = decodeURIComponent(jobMatch[1]);
        const action = jobMatch[2];
        if (method === 'GET' && !action) {
          const snap = workspace.ingestionQueue.getJob(jobId);
          sendJson(res, snap ? 200 : 404, snap ?? { error: 'Job not found' });
          return;
        }
        if (method === 'PATCH' && !action) {
          const body = await readJsonBody(req);
          if (typeof body.resourcePct !== 'number') {
            sendJson(res, 400, { error: 'Numeric field "resourcePct" (10..100) is required' });
            return;
          }
          sendJson(res, 200, workspace.ingestionQueue.setJobResourcePct(jobId, body.resourcePct));
          return;
        }
        if (method === 'POST' && action === 'pause') {
          sendJson(res, 200, workspace.ingestionQueue.pauseJob(jobId));
          return;
        }
        if (method === 'POST' && action === 'resume') {
          sendJson(res, 200, workspace.ingestionQueue.resumeJob(jobId));
          return;
        }
      }

      // MCP servers CRUD & CISO audit log
      if (method === 'GET' && pathname === '/v1/mcp/servers') {
        sendJson(res, 200, { servers: workspace.getConfig().mcpServers });
        return;
      }
      if (method === 'POST' && pathname === '/v1/mcp/servers') {
        const body = await readJsonBody(req);
        const updated = await workspace.upsertMcpServer(body as unknown as McpServerConfigEntry);
        sendJson(res, 200, { servers: updated.mcpServers });
        return;
      }
      const mcpMatch = pathname.match(/^\/v1\/mcp\/servers\/([^/]+)(?:\/(discover))?$/);
      if (mcpMatch) {
        const srvId = decodeURIComponent(mcpMatch[1]);
        const sub = mcpMatch[2];
        if (method === 'DELETE' && !sub) {
          const deleted = await workspace.deleteMcpServer(srvId);
          sendJson(res, deleted ? 200 : 404, { deleted, serverId: srvId });
          return;
        }
        if (method === 'POST' && sub === 'discover') {
          const tools = await workspace.mcpGateway.discoverTools(srvId);
          sendJson(res, 200, { serverId: srvId, tools });
          return;
        }
      }

      if (method === 'GET' && pathname === '/v1/audit') {
        sendJson(res, 200, { auditLog: workspace.mcpGateway.getAuditLog() });
        return;
      }

      // Sleep-Time Resumable LoRA Trainer API (`/v1/training/sleep*`)
      if (method === 'GET' && pathname === '/v1/training/sleep') {
        sendJson(res, 200, workspace.sleepTrainer.statusSummary());
        return;
      }

      if (method === 'PUT' && pathname === '/v1/training/sleep/settings') {
        const body = await readJsonBody(req);
        const updated = workspace.sleepTrainer.updateSettings({
          policy:
            body.policy === 'sleep-time-sliced' ||
            body.policy === 'background-throttled' ||
            body.policy === 'manual'
              ? body.policy
              : undefined,
          onlyOnAcPower: typeof body.onlyOnAcPower === 'boolean' ? body.onlyOnAcPower : undefined,
          idleWaitSeconds: typeof body.idleWaitSeconds === 'number' ? body.idleWaitSeconds : undefined,
          chunkSteps: typeof body.chunkSteps === 'number' ? body.chunkSteps : undefined,
          totalSteps: typeof body.totalSteps === 'number' ? body.totalSteps : undefined,
          backend:
            body.backend === 'mlx-lm' || body.backend === 'unsloth-cuda' || body.backend === 'dry-run'
              ? body.backend
              : undefined,
        });
        sendJson(res, 200, updated);
        return;
      }

      if (method === 'POST' && pathname === '/v1/training/sleep/jobs') {
        const body = await readJsonBody(req);
        const sectorId = typeof body.sectorId === 'string' ? body.sectorId.trim() : '';
        const sector = workspace.getConfig().sectors.find((s) => s.id === sectorId);
        if (!sector) {
          sendJson(res, 404, { error: `Sector "${sectorId}" not found` });
          return;
        }
        const job = workspace.sleepTrainer.enqueueJob({
          sector,
          baseModel:
            typeof body.baseModel === 'string' && body.baseModel.trim()
              ? body.baseModel.trim()
              : workspace.getConfig().runtime.tier1.model,
          backend:
            body.backend === 'mlx-lm' || body.backend === 'unsloth-cuda' || body.backend === 'dry-run'
              ? body.backend
              : undefined,
          totalSteps: typeof body.totalSteps === 'number' ? body.totalSteps : undefined,
          chunkSteps: typeof body.chunkSteps === 'number' ? body.chunkSteps : undefined,
        });
        sendJson(res, 202, job);
        return;
      }

      const sleepJobMatch = pathname.match(/^\/v1\/training\/sleep\/jobs\/([^/]+)\/(step|pause|resume)$/);
      if (sleepJobMatch && method === 'POST') {
        const jobId = decodeURIComponent(sleepJobMatch[1]);
        const action = sleepJobMatch[2];
        if (action === 'step') {
          const updated = await workspace.sleepTrainer.runNextChunk(jobId);
          sendJson(res, 200, updated);
          return;
        }
        if (action === 'pause') {
          sendJson(res, 200, workspace.sleepTrainer.pauseJob(jobId));
          return;
        }
        if (action === 'resume') {
          sendJson(res, 200, workspace.sleepTrainer.resumeJob(jobId));
          return;
        }
      }

      // In-House Training Lab API (`/v1/training/*`)
      if (method === 'GET' && pathname === '/v1/training/traces') {
        const traces = workspace.traceStore.listTraces({
          sectorId: url.searchParams.get('sector') ?? undefined,
          onlyEscalated: url.searchParams.get('onlyEscalated') === 'true',
          onlyUnapproved: url.searchParams.get('onlyUnapproved') === 'true',
          onlyApproved: url.searchParams.get('onlyApproved') === 'true',
          limit: url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : 100,
        });
        sendJson(res, 200, { traces });
        return;
      }

      const traceReviewMatch = pathname.match(/^\/v1\/training\/traces\/([^/]+)$/);
      if (traceReviewMatch && method === 'PATCH') {
        const traceId = decodeURIComponent(traceReviewMatch[1]);
        const body = await readJsonBody(req);
        const updated = workspace.traceStore.reviewTrace(traceId, {
          approved: typeof body.approved === 'boolean' ? body.approved : undefined,
          editedOutputJson:
            body.editedOutputJson && typeof body.editedOutputJson === 'object'
              ? (body.editedOutputJson as Record<string, unknown>)
              : undefined,
          feedbackNote: typeof body.feedbackNote === 'string' ? body.feedbackNote : undefined,
        });
        sendJson(res, updated ? 200 : 404, updated ?? { error: 'Trace not found' });
        return;
      }

      const trainSectorMatch = pathname.match(
        /^\/v1\/training\/sectors\/([^/]+)\/(bundle|feedback-proposal|graduation-candidates)$/,
      );
      if (trainSectorMatch && method === 'POST') {
        const sectorId = decodeURIComponent(trainSectorMatch[1]);
        const action = trainSectorMatch[2];
        const sector = workspace.getConfig().sectors.find((s) => s.id === sectorId);
        if (!sector) {
          sendJson(res, 404, { error: `Sector "${sectorId}" not found` });
          return;
        }
        const body = await readJsonBody(req);

        if (action === 'bundle') {
          const result = workspace.trainingLab.buildTrainingBundle(sector, {
            targetBackend:
              (body.targetBackend as 'mlx-lm' | 'unsloth-cuda' | 'openvino-int4' | 'onnx-mnr-embedder') ??
              'mlx-lm',
            baseModel:
              typeof body.baseModel === 'string'
                ? body.baseModel
                : workspace.getConfig().runtime.tier1.model,
            rank: typeof body.rank === 'number' ? body.rank : 16,
            alpha: typeof body.alpha === 'number' ? body.alpha : 32,
            epochs: typeof body.epochs === 'number' ? body.epochs : 3,
            learningRate: typeof body.learningRate === 'number' ? body.learningRate : 2e-4,
            minConfidence: typeof body.minConfidence === 'number' ? body.minConfidence : 0.85,
            onlyApproved: body.onlyApproved !== false,
          });
          sendJson(res, 200, result);
          return;
        }

        if (action === 'feedback-proposal') {
          const proposal = workspace.trainingLab.proposeSkillImprovement({
            sector,
            traceId: String(body.traceId ?? ''),
            humanFeedback: String(body.humanFeedback ?? ''),
            correctedOutputJson: (body.correctedOutputJson as Record<string, unknown>) ?? {},
          });
          sendJson(res, 200, proposal);
          return;
        }

        if (action === 'graduation-candidates') {
          const candidates = await workspace.trainingLab.detectSymbolicGraduations({
            sector,
            minSupport: typeof body.minSupport === 'number' ? body.minSupport : 3,
            minConsistencyPct: typeof body.minConsistencyPct === 'number' ? body.minConsistencyPct : 95,
          });
          sendJson(res, 200, { candidates });
          return;
        }
      }

      if (method === 'GET' && pathname === '/v1/traces/export-lora') {
        const sectorId = url.searchParams.get('sector') ?? undefined;
        const minConfidence = url.searchParams.get('minConfidence')
          ? Number(url.searchParams.get('minConfidence'))
          : 0.85;
        const jsonl = workspace.traceStore.exportLoraJsonl({
          sectorId,
          onlyApproved: url.searchParams.get('includeUnapproved') !== 'true',
          minConfidence,
        });
        setSecurityHeaders(res);
        res.writeHead(200, {
          'content-type': 'application/x-ndjson; charset=utf-8',
          'content-disposition': 'attachment; filename="slm-mesh-lora-dataset.jsonl"',
        });
        res.end(jsonl ? `${jsonl}\n` : '');
        return;
      }

      sendJson(res, 404, { error: `Route not found: ${method} ${pathname}` });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(requestedPort, host, () => resolve());
  });

  const addr = server.address();
  const actualPort = addr && typeof addr === 'object' ? addr.port : requestedPort;

  return {
    url: `http://${host}:${actualPort}`,
    host,
    port: actualPort,
    workspace,
    close: async () => {
      if (reaperTimer) {
        clearInterval(reaperTimer);
        reaperTimer = null;
      }
      await workspace.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
