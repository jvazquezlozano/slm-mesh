import http from 'node:http';
import {
  CognitiveLoadBalancer,
  GuardedMcpGateway,
  MockSlmProvider,
  SqliteHybridKb,
  SqliteTraceStore,
  ToolFirewallDeniedError,
  runDoctor,
  type McpTransportClient,
} from '../../core/src/index.ts';
import { renderStudioHtml } from './ui.ts';

export interface StudioServerOptions {
  port?: number;
  host?: string;
}

export interface RunningStudioServer {
  url: string;
  port: number;
  close: () => Promise<void>;
}

const MAX_BODY_BYTES = 65_536;

function setSecurityHeaders(res: http.ServerResponse): void {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader(
    'content-security-policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:;",
  );
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    let raw = '';
    req.on('data', (chunk: Buffer) => {
      bytes += chunk.byteLength;
      if (bytes > MAX_BODY_BYTES) {
        reject(new Error('Request body exceeds 64 KB limit'));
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

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  setSecurityHeaders(res);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

export async function startStudioServer(options?: StudioServerOptions): Promise<RunningStudioServer> {
  const host = options?.host ?? '127.0.0.1';
  const requestedPort = options?.port ?? 4100;

  const kb = new SqliteHybridKb({ dbPath: ':memory:' });
  const traceStore = new SqliteTraceStore(':memory:');
  const doctor = await runDoctor();

  // Seed air-gapped Hybrid KB with Spanish + English operational policies
  await kb.ingestText(
    'politicas/reembolsos.md',
    '# Política de Reembolsos y Facturación\n\nLas solicitudes de reembolso se aprueban en 5 días hábiles adjuntando factura CFDI vigente y número de orden.',
  );
  await kb.ingestText(
    'compliance/anexo13.md',
    '# Continuidad Operativa y SLA Crítico\n\nTodo proveedor crítico debe garantizar un SLA mínimo de 99.5% y notificación de incidentes de seguridad en menos de 4 horas.',
  );
  await kb.ingestText(
    'mail/triage-rules.md',
    '# Corporate Email Triage Rules\n\nBilling & CFDI requests route to Finance (medium priority); security incidents route to CISO (critical priority).',
  );
  await kb.ingestText(
    'operacion/cold-start.md',
    '# Scale-to-Zero Sector Lifecycle\n\nSectors cool from Hot (5-15 ms) to Warm-Sleep mmap (50-180 ms) and Deep Cold (0 W / 0 MB RAM) using disk KV-cache snapshots.',
  );

  const tier1 = new MockSlmProvider({
    model: 'nemotron-bolt-e4b-q4 (local)',
    chunkDelayMs: 4,
    responder: (req) => {
      const last = req.messages[req.messages.length - 1]?.content ?? '';
      if (last.toLowerCase().includes('ambigua')) {
        return JSON.stringify({
          compliant: false,
          risk: 'high',
          confidence: 0.61,
          summary: 'Cláusula ambigua detectada; requiere revisión de Orquestador Tier 2.',
        });
      }
      return JSON.stringify({
        intent: 'billing_cfdi',
        priority: 'medium',
        owner: 'finanzas',
        confidence: 0.94,
      });
    },
  });

  const tier2 = new MockSlmProvider({
    model: 'local-orchestrator-14b (local)',
    chunkDelayMs: 5,
    responder: () =>
      JSON.stringify({
        compliant: false,
        risk: 'high',
        confidence: 0.96,
        summary: 'Incumple SLA 99.5% y notificación <4h [compliance/anexo13.md#0]; escalar remediación vía MCP.',
      }),
  });

  const lb = new CognitiveLoadBalancer({
    tier1Provider: tier1,
    tier2Provider: tier2,
    kb,
    traceStore,
    maxHops: 6,
  });

  lb.registerSector({
    id: 'invoice-check',
    role: 'Deterministic CFDI XML & RFC validator',
    systemPrompt: 'Validate CFDI XML strictly.',
    triggers: ['xml', 'cfdi', 'rfc'],
    tier0Rules: [
      {
        id: 'missing-rfc',
        description: 'Reject invoice missing RFC without waking any LLM',
        evaluate: (inp) =>
          inp.text.toLowerCase().includes('sin rfc')
            ? {
                matched: true,
                output: { valid: false, reason: 'RFC faltante en XML CFDI', confidence: 1 },
                reason: 'Tier 0 rejected invalid XML in <1 ms (0 LLM tokens)',
              }
            : { matched: false },
      },
    ],
    outputSchema: {
      type: 'object',
      required: ['valid', 'reason', 'confidence'],
      properties: { valid: { type: 'boolean' }, reason: { type: 'string' }, confidence: { type: 'number' } },
    },
  });

  lb.registerSector({
    id: 'email-triage',
    role: 'Corporate email triage micro-agent',
    systemPrompt: 'Classify corporate email into strict JSON.',
    triggers: ['correo', 'email', 'factura', 'pago'],
    kbSourcePrefix: 'mail/',
    loraPath: '~/.slm-mesh/loras/email-triage-22mb.gguf',
    examples: [
      {
        user: 'Correo: Solicito factura CFDI.',
        assistantJson: { intent: 'billing_cfdi', priority: 'medium', owner: 'finanzas', confidence: 0.95 },
      },
    ],
    outputSchema: {
      type: 'object',
      required: ['intent', 'priority', 'owner', 'confidence'],
      properties: {
        intent: { type: 'string' },
        priority: { type: 'string' },
        owner: { type: 'string' },
        confidence: { type: 'number' },
      },
    },
  });

  lb.registerSector({
    id: 'compliance-auditor',
    role: 'Regulatory contract compliance auditor',
    systemPrompt: 'Audit contract clauses against local regulatory Mini-KB.',
    triggers: ['contrato', 'cláusula', 'sla', 'auditar'],
    kbSourcePrefix: 'compliance/',
    confidenceThreshold: 0.85,
    outputSchema: {
      type: 'object',
      required: ['compliant', 'risk', 'confidence', 'summary'],
      properties: {
        compliant: { type: 'boolean' },
        risk: { type: 'string' },
        confidence: { type: 'number' },
        summary: { type: 'string' },
      },
    },
  });

  lb.registerSector({
    id: 'hr-onboarding',
    role: 'HR onboarding helper (dormant)',
    systemPrompt: 'Answer HR onboarding questions.',
    triggers: ['vacaciones', 'nomina'],
    outputSchema: { type: 'object', required: ['answer'], properties: { answer: { type: 'string' } } },
  });

  lb.registerSector({
    id: 'ciso-secops',
    role: 'CISO SecOps triage (dormant)',
    systemPrompt: 'Assess security incidents.',
    triggers: ['cve', 'breach', 'phishing'],
    outputSchema: { type: 'object', required: ['severity'], properties: { severity: { type: 'string' } } },
  });

  const localMcp: McpTransportClient = {
    serverId: 'studio-local-mcp',
    isWarm: () => false,
    listTools: async () => [],
    callTool: async (name, args) => ({
      content: [{ type: 'text', text: `Executed ${name} (${JSON.stringify(args)})` }],
    }),
    sweepIdle: () => false,
    close: async () => {},
  };

  const gateway = new GuardedMcpGateway();
  gateway.registerServer(localMcp, [
    {
      name: 'read_policy',
      inputSchema: {
        type: 'object',
        required: ['path'],
        additionalProperties: false,
        properties: { path: { type: 'string' }, note: { type: 'string' } },
      },
    },
    {
      name: 'fetch_webhook',
      inputSchema: { type: 'object', required: ['url'], properties: { url: { type: 'string' } } },
    },
  ]);

  const studioPolicy = {
    sectorId: 'compliance-auditor',
    allowedTools: ['read_policy', 'fetch_webhook'],
    workspaceRoot: process.cwd(),
  };

  const html = renderStudioHtml();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://${host}`);

    try {
      if (req.method === 'GET' && url.pathname === '/') {
        setSecurityHeaders(res);
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/state') {
        sendJson(res, 200, {
          nodeVersion: doctor.nodeVersion,
          fts5Ok: doctor.nodeSqliteFts5,
          sectors: lb.lifecycle.snapshot(),
          kbStats: kb.stats(),
          energy: traceStore.energySummary(),
          auditLog: gateway.getAuditLog(),
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/dispatch') {
        const body = await readJsonBody(req);
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (!text) {
          sendJson(res, 400, { error: 'Field "text" is required' });
          return;
        }
        const decision = await lb.dispatch({ text });
        sendJson(res, 200, decision);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/sectors/sweep') {
        const body = await readJsonBody(req);
        const mode = body.mode === 'warm' ? 'warm' : 'cold';
        const futureNow = Date.now() + (mode === 'warm' ? 120_000 : 1_200_000);
        const report = lb.lifecycle.sweep(futureNow);
        sendJson(res, 200, { report, sectors: lb.lifecycle.snapshot() });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/kb/search') {
        const body = await readJsonBody(req);
        const query = typeof body.query === 'string' ? body.query.trim() : '';
        const topK = typeof body.topK === 'number' ? body.topK : 3;
        if (!query) {
          sendJson(res, 400, { error: 'Field "query" is required' });
          return;
        }
        const results = await kb.search(query, { topK });
        sendJson(res, 200, results);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/firewall/test') {
        const body = await readJsonBody(req);
        const kind = String(body.kind ?? 'rbac');
        try {
          if (kind === 'rbac') {
            await gateway.invoke({ serverId: 'studio-local-mcp', toolName: 'delete_database', args: {}, policy: studioPolicy });
          } else if (kind === 'traversal') {
            await gateway.invoke({ serverId: 'studio-local-mcp', toolName: 'read_policy', args: { path: '../../etc/passwd' }, policy: studioPolicy });
          } else if (kind === 'ssrf') {
            await gateway.invoke({
              serverId: 'studio-local-mcp',
              toolName: 'fetch_webhook',
              args: { url: 'http://169.254.169.254/latest/meta-data/' },
              policy: studioPolicy,
            });
          } else {
            const ok = await gateway.invoke({
              serverId: 'studio-local-mcp',
              toolName: 'read_policy',
              args: { path: 'docs/ai-dlc/02-threat-model.md', note: 'api token sk-live1234567890abcdef' },
              policy: studioPolicy,
            });
            sendJson(res, 200, { allowed: true, response: ok });
            return;
          }
          sendJson(res, 200, { allowed: true });
        } catch (err) {
          if (err instanceof ToolFirewallDeniedError) {
            sendJson(res, 200, { allowed: false, code: err.code, message: err.message });
            return;
          }
          throw err;
        }
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/export-lora') {
        const jsonl = traceStore.exportLoraJsonl({ onlyApproved: true, minConfidence: 0.85 });
        setSecurityHeaders(res);
        res.writeHead(200, {
          'content-type': 'application/x-ndjson; charset=utf-8',
          'content-disposition': 'attachment; filename="slm-mesh-lora-dataset.jsonl"',
        });
        res.end(jsonl ? `${jsonl}\n` : '');
        return;
      }

      sendJson(res, 404, { error: 'Not found' });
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
    port: actualPort,
    close: async () => {
      await gateway.closeAll();
      kb.close();
      traceStore.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
