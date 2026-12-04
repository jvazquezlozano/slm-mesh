#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {
  CognitiveLoadBalancer,
  DeterministicHashEmbedder,
  GuardedMcpGateway,
  LazyStdioMcpClient,
  MockSlmProvider,
  OnnxInt8Embedder,
  SqliteHybridKb,
  SqliteTraceStore,
  ToolFirewallDeniedError,
  WorkspaceManager,
  generateServiceManifest,
  runDoctor,
  startProductionServer,
  type EmbeddingProvider,
  type KbEvalCase,
  type WorkspaceConfig,
} from '../../core/src/index.ts';
import { renderStudioHtml, startStudioServer } from '../../studio/src/index.ts';

const STARTER_MESH_YAML = `# slm-mesh — Declarative Local Micro-Agent Orchestrator
version: 1
runtime:
  mode: embedded # embedded (node-llama-cpp) | openai-compat | mock
  slm_model: Qwen2.5-3B-Instruct-Q4_K_M.gguf
  orchestrator_model: Qwen2.5-7B-Instruct-Q4_K_M.gguf
  embedding_model: multilingual-e5-small-int8

security:
  air_gapped: true
  redact_secrets_in_logs: true
  max_hops: 6

agents:
  - id: classifier
    path: ./agents/classifier/agent.yaml
`;

const STARTER_AGENT_YAML = `id: classifier
role: Atomic document & intent classifier (Small-First 3B Micro-Agent)
max_tokens: 256
temperature: 0.1
allowed_tools: []
output_schema:
  type: object
  required: [category, confidence, reason]
  properties:
    category: { type: string }
    confidence: { type: number }
    reason: { type: string }
`;

function parseFlags(args: string[]): { positional: string[]; flags: Record<string, string | boolean> } {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = args[i + 1];
      if (next && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(token);
    }
  }
  return { positional, flags };
}

function createEmbedder(flags: Record<string, string | boolean>): EmbeddingProvider {
  if (flags.onnx) {
    return new OnnxInt8Embedder({ localFilesOnly: Boolean(flags.offline) });
  }
  return new DeterministicHashEmbedder();
}

async function cmdDoctor() {
  const report = await runDoctor();
  console.log('\n=== slm-mesh doctor (Local Air-Gapped Readiness) ===');
  console.log(`Node.js:              ${report.nodeVersion}`);
  console.log(`Native SQLite FTS5:   ${report.nodeSqliteFts5 ? 'OK' : 'MISSING'}`);
  console.log(`Hardware:             ${report.platform}/${report.arch} · ${report.cpuCount} CPUs · ${report.totalRamGb} GB RAM (${report.freeRamGb} GB free)`);
  console.log(`Model Cache Dir:      ${report.modelCacheDir}`);
  console.log(`Cached GGUF Models:   ${report.cachedGgufModels.length > 0 ? report.cachedGgufModels.join(', ') : 'None yet (place a 3B-4B GGUF here)'}`);
  console.log(`node-llama-cpp:       ${report.embeddedLlamaInstalled ? 'Installed (Metal/CUDA/Vulkan/CPU ready)' : 'Not installed yet (optional until local GGUF run)'}`);
  console.log('Local OpenAI-Compat Servers:');
  for (const s of report.localServers) {
    console.log(`  - ${s.name.padEnd(18)} ${s.url.padEnd(36)} -> ${s.reachable ? 'ONLINE' : 'offline'}`);
  }
  console.log('');
}

async function cmdInit(targetDir: string, flags: Record<string, string | boolean>) {
  const templateName = typeof flags.template === 'string' ? flags.template : 'blank';
  const templatesDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../../templates');
  const templatePath = path.join(templatesDir, `${templateName}.json`);

  let initialCfg: WorkspaceConfig | undefined;
  if (fs.existsSync(templatePath)) {
    initialCfg = JSON.parse(fs.readFileSync(templatePath, 'utf8')) as WorkspaceConfig;
    initialCfg.name = path.basename(targetDir) || initialCfg.name;
  } else if (templateName !== 'blank') {
    console.error(`Unknown template "${templateName}". Available: blank, marketing, support, devops`);
    process.exitCode = 1;
    return;
  }

  const ws = WorkspaceManager.open(targetDir, initialCfg);
  try {
    console.log(`\n=== slm-mesh init (Zero-Hardcode Persistent Workspace) ===`);
    console.log(`Workspace Dir:  ${ws.rootDir}`);
    console.log(`Config File:    ${ws.configPath}`);
    console.log(`Template:       ${templateName}`);
    console.log(`Sectors:        ${ws.getConfig().sectors.length}`);
    console.log(`KB Database:    ${ws.kbDbPath}`);
    console.log(`Traces DB:      ${ws.tracesDbPath}\n`);
  } finally {
    await ws.close();
  }
}

async function cmdDemoRuntime() {
  const provider = new MockSlmProvider({ chunkDelayMs: 6 });
  console.log('\n=== slm-mesh demo-runtime (Streaming + JSON Schema + Green Compute Telemetry) ===\n');
  process.stdout.write('Stream output: ');
  let finalResult;
  for await (const chunk of provider.stream({
    messages: [
      { role: 'system', content: 'Clasifica el documento en JSON estricto.' },
      { role: 'user', content: 'Anexo 13 CNBV: plan de continuidad operativa y bitácora de incidentes.' },
    ],
    jsonSchema: {
      type: 'object',
      required: ['category', 'requires_audit', 'confidence'],
      properties: {
        category: { type: 'string' },
        requires_audit: { type: 'boolean' },
        confidence: { type: 'number' },
      },
    },
  })) {
    if (chunk.delta) process.stdout.write(chunk.delta);
    if (chunk.done && chunk.result) finalResult = chunk.result;
  }
  console.log('\n\nTelemetry:');
  console.log(JSON.stringify(finalResult?.telemetry, null, 2));
}

async function cmdIngest(dirArg: string | undefined, flags: Record<string, string | boolean>) {
  if (!dirArg) {
    console.error('Usage: slm-mesh ingest <directory> [--db .slm-mesh/kb.sqlite] [--onnx]');
    process.exitCode = 1;
    return;
  }
  const dbPath = path.resolve(typeof flags.db === 'string' ? flags.db : '.slm-mesh/kb.sqlite');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const kb = new SqliteHybridKb({ dbPath, embedder: createEmbedder(flags) });
  try {
    const summary = await kb.ingestDirectory(path.resolve(dirArg));
    console.log('\n=== slm-mesh ingest ===');
    console.log(JSON.stringify({ dbPath, ...summary, stats: kb.stats() }, null, 2));
  } finally {
    kb.close();
  }
}

async function cmdQuery(queryArg: string | undefined, flags: Record<string, string | boolean>) {
  if (!queryArg) {
    console.error('Usage: slm-mesh query "<question>" [--db .slm-mesh/kb.sqlite] [--top-k 5] [--onnx]');
    process.exitCode = 1;
    return;
  }
  const dbPath = path.resolve(typeof flags.db === 'string' ? flags.db : '.slm-mesh/kb.sqlite');
  const topK = typeof flags['top-k'] === 'string' ? Number(flags['top-k']) : 5;
  const kb = new SqliteHybridKb({ dbPath, embedder: createEmbedder(flags) });
  try {
    const res = await kb.search(queryArg, { topK });
    console.log(`\n=== slm-mesh query (${res.latencyMs} ms · ${res.totalChunksScanned} chunks scanned) ===\n`);
    for (const hit of res.hits) {
      console.log(`${hit.citation}  heading="${hit.heading}"  rrf=${hit.rrfScore}  lexRank=${hit.lexicalRank ?? '-'}  vecRank=${hit.vectorRank ?? '-'}  cos=${hit.vectorScore}`);
      console.log(`  ${hit.content.replace(/\s+/g, ' ').slice(0, 160)}\n`);
    }
  } finally {
    kb.close();
  }
}

async function cmdEval(evalPathArg: string | undefined, flags: Record<string, string | boolean>) {
  if (!evalPathArg) {
    console.error('Usage: slm-mesh eval <golden.json> [--db .slm-mesh/kb.sqlite] [--top-k 3] [--onnx]');
    process.exitCode = 1;
    return;
  }
  const dbPath = path.resolve(typeof flags.db === 'string' ? flags.db : '.slm-mesh/kb.sqlite');
  const topK = typeof flags['top-k'] === 'string' ? Number(flags['top-k']) : 3;
  const cases = JSON.parse(fs.readFileSync(path.resolve(evalPathArg), 'utf8')) as KbEvalCase[];
  const kb = new SqliteHybridKb({ dbPath, embedder: createEmbedder(flags) });
  try {
    const report = await kb.evaluate(cases, topK);
    console.log('\n=== slm-mesh eval ===');
    console.log(JSON.stringify(report, null, 2));
  } finally {
    kb.close();
  }
}

async function cmdDemoKb() {
  console.log('\n=== slm-mesh demo-kb (Air-Gapped node:sqlite FTS5 + Int8 Vectors + RRF) ===\n');
  const kb = new SqliteHybridKb({ dbPath: ':memory:' });
  try {
    const docs: Array<[string, string]> = [
      [
        'politicas/reembolsos.md',
        '# Política de Reembolsos y Facturación\n\nLas solicitudes de reembolso se aprueban en un máximo de 5 días hábiles cuando el cliente adjunta el CFDI y número de orden.',
      ],
      [
        'seguridad/control-acceso.md',
        '# Control de Acceso y CISO Firewall\n\nTodo micro-agente opera bajo mínimo privilegio. Las herramientas MCP requieren allowlist explícita, validación JSON Schema y redacción automática de secretos.',
      ],
      [
        'operacion/cold-start.md',
        '# Scale-to-Zero y Despertar de Sectores\n\nLos sectores inactivos pasan de Hot (5-15 ms) a Warm-Sleep mmap (50-180 ms) y Deep Cold (0 W / 0 MB RAM) usando snapshots de KV-cache en disco.',
      ],
      [
        'finanzas/viaticos.md',
        '# Viáticos Corporativos\n\nLos comprobantes de hospedaje y transporte deben cargarse al portal interno antes del cierre mensual para evitar retenciones fiscales.',
      ],
    ];

    for (const [source, content] of docs) {
      await kb.ingestText(source, content);
    }
    const dedupeCheck = await kb.ingestText(docs[0][0], docs[0][1]);
    console.log('KB Stats:', JSON.stringify(kb.stats()));
    console.log(`SHA-256 Dedupe Check (${docs[0][0]}): status=${dedupeCheck.status}\n`);

    // Deliberately omit accents ("politica", "facturacion") to verify FTS5 remove_diacritics 2
    const query = 'cual es la politica de reembolso y facturacion con CFDI';
    const res = await kb.search(query, { topK: 3 });
    console.log(`Query: "${query}" (${res.latencyMs} ms)`);
    for (const hit of res.hits) {
      console.log(`  ${hit.citation}  rrf=${hit.rrfScore}  lexRank=${hit.lexicalRank ?? '-'}  vecRank=${hit.vectorRank ?? '-'}  cos=${hit.vectorScore}`);
    }

    const evalReport = await kb.evaluate(
      [
        { query: 'politica de reembolso y CFDI', expectedSources: ['politicas/reembolsos.md'] },
        { query: 'allowlist MCP y minimo privilegio CISO', expectedSources: ['seguridad/control-acceso.md'] },
        { query: 'warm sleep mmap y snapshots KV cache', expectedSources: ['operacion/cold-start.md'] },
      ],
      3,
    );
    console.log('\nGolden Evaluation:');
    console.log(
      JSON.stringify(
        {
          topK: evalReport.topK,
          hitRateAt1: evalReport.hitRateAt1,
          recallAtK: evalReport.recallAtK,
          mrr: evalReport.mrr,
          avgLatencyMs: evalReport.avgLatencyMs,
        },
        null,
        2,
      ),
    );
  } finally {
    kb.close();
  }
}

async function cmdExportLora(flags: Record<string, string | boolean>) {
  const dbPath = path.resolve(typeof flags.db === 'string' ? flags.db : '.slm-mesh/traces.sqlite');
  const outPath = typeof flags.out === 'string' ? path.resolve(flags.out) : undefined;
  const sectorId = typeof flags.sector === 'string' ? flags.sector : undefined;
  const onlyApproved = flags['include-unapproved'] ? false : true;
  const minConfidence = typeof flags['min-confidence'] === 'string' ? Number(flags['min-confidence']) : 0.85;

  const store = new SqliteTraceStore(dbPath);
  try {
    const jsonl = store.exportLoraJsonl({ sectorId, onlyApproved, minConfidence });
    const count = jsonl ? jsonl.split('\n').length : 0;
    if (outPath) {
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, jsonl ? `${jsonl}\n` : '', 'utf8');
      console.log(`Exported ${count} in-house ChatML LoRA records -> ${outPath}`);
    } else {
      console.log(`\n=== slm-mesh export-lora (${count} records · MLX/Unsloth ChatML JSONL) ===\n`);
      console.log(jsonl || '(no matching traces yet)');
    }
  } finally {
    store.close();
  }
}

async function cmdDemoMesh() {
  console.log('\n=== slm-mesh demo-mesh (Cognitive Load Balancer + Scale-to-Zero + LoRA Export) ===\n');
  const kb = new SqliteHybridKb({ dbPath: ':memory:' });
  const traceStore = new SqliteTraceStore(':memory:');
  try {
    await kb.ingestText(
      'compliance/anexo13.md',
      '# Política de Continuidad y Penalizaciones\n\nTodo proveedor crítico debe comprometer un SLA mínimo de 99.5% y notificación de incidentes en menos de 4 horas.',
    );
    await kb.ingestText(
      'mail/triage-rules.md',
      '# Reglas de Triage de Correo\n\nCorreos de facturación o CFDI van a Finanzas con prioridad media; incidentes de seguridad van a CISO con prioridad crítica.',
    );

    const tier1 = new MockSlmProvider({
      model: 'nemotron-bolt-e4b-q4 (sim)',
      chunkDelayMs: 2,
      responder: (req) => {
        const last = req.messages[req.messages.length - 1]?.content ?? '';
        if (last.includes('cláusula ambigua')) {
          return JSON.stringify({ compliant: false, risk: 'high', confidence: 0.62, summary: 'Requiere revisión de orquestador' });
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
      model: 'local-orchestrator-14b (sim)',
      chunkDelayMs: 3,
      responder: () =>
        JSON.stringify({
          compliant: false,
          risk: 'high',
          confidence: 0.95,
          summary: 'Incumple SLA 99.5% y notificación <4h [compliance/anexo13.md#0]; escalar remediación.',
        }),
    });

    const lb = new CognitiveLoadBalancer({
      tier1Provider: tier1,
      tier2Provider: tier2,
      kb,
      traceStore,
      maxHops: 4,
    });

    // Register 5 corporate sectors — all start deep-cold (0 W / 0 MB)
    lb.registerSector({
      id: 'invoice-check',
      role: 'Deterministic CFDI XML & RFC validator',
      systemPrompt: 'Valida CFDI en JSON estricto.',
      triggers: ['xml', 'cfdi', 'rfc'],
      tier0Rules: [
        {
          id: 'missing-rfc',
          description: 'Reject invoice missing RFC immediately without waking any LLM',
          evaluate: (inp) =>
            inp.text.toLowerCase().includes('sin rfc')
              ? {
                  matched: true,
                  output: { valid: false, reason: 'RFC faltante en XML CFDI', confidence: 1 },
                  reason: 'Tier 0 rejected invalid XML in <1 ms (0 LLM tokens, 0 sectors woken)',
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
      systemPrompt: 'Clasifica el correo corporativo en JSON estricto.',
      triggers: ['correo', 'email', 'factura'],
      kbSourcePrefix: 'mail/',
      examples: [
        {
          user: 'Correo: Solicito factura CFDI de mi pago.',
          assistantJson: { intent: 'billing_cfdi', priority: 'medium', owner: 'finanzas', confidence: 0.96 },
        },
      ],
      loraPath: '~/.slm-mesh/loras/email-triage-22mb.gguf',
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
      systemPrompt: 'Audita cláusulas contractuales contra la mini-KB normativa en JSON estricto.',
      triggers: ['contrato', 'cláusula', 'sla'],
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
      role: 'HR onboarding helper (stays dormant)',
      systemPrompt: 'Responde dudas de onboarding.',
      triggers: ['vacaciones', 'nomina'],
      outputSchema: { type: 'object', required: ['answer'], properties: { answer: { type: 'string' } } },
    });

    lb.registerSector({
      id: 'ciso-secops',
      role: 'CISO incident triage (stays dormant)',
      systemPrompt: 'Evalúa alertas de seguridad.',
      triggers: ['cve', 'breach', 'phishing'],
      outputSchema: { type: 'object', required: ['severity'], properties: { severity: { type: 'string' } } },
    });

    const t0 = 1_000_000;
    const e1 = await lb.dispatch({ text: 'Factura XML CFDI recibida sin RFC del emisor.' }, t0);
    const e2 = await lb.dispatch({ text: 'Correo de cliente solicitando factura y estatus de pago.' }, t0 + 1_000);
    const e3 = await lb.dispatch({ text: 'Auditar contrato proveedor con cláusula ambigua de SLA.' }, t0 + 2_000);

    console.log('1) Event 1 (Tier 0 Fast-Path):', JSON.stringify({ tier: e1.tier, sector: e1.sectorId, wake: e1.wakeStateBefore, output: e1.output, localWh: e1.telemetry.greenCompute.localWh }));
    console.log('2) Event 2 (Tier 1 Wake-on-Skill):', JSON.stringify({ tier: e2.tier, sector: e2.sectorId, wakeFrom: e2.wakeStateBefore, citations: e2.citations, output: e2.output, savedPct: e2.telemetry.greenCompute.energySavedPct }));
    console.log('3) Event 3 (Tier 2 Escalation):', JSON.stringify({ tier: e3.tier, sector: e3.sectorId, escalated: e3.escalatedFromTier1, citations: e3.citations, output: e3.output }));

    console.log('\nSector States Right After Dispatch (notice hr-onboarding & ciso-secops stayed deep-cold at 0 MB):');
    for (const st of lb.lifecycle.snapshot()) {
      console.log(`  - ${st.id.padEnd(20)} state=${st.state.padEnd(11)} ram=${String(st.estimatedRamMb).padStart(2)} MB  wakes=${st.wakeCount}  lora=${st.loraLoaded}`);
    }

    const sweepWarm = lb.lifecycle.sweep(t0 + 120_000);
    const sweepCold = lb.lifecycle.sweep(t0 + 1_200_000);
    console.log('\nTTL Sleep Sweeps:', JSON.stringify({ after2m: sweepWarm.cooledToWarmSleep, after20m: sweepCold.cooledToDeepCold, finalDeepCold: sweepCold.deepColdCount }));

    const loraJsonl = traceStore.exportLoraJsonl({ onlyApproved: true, minConfidence: 0.85 });
    console.log(`\nIn-House LoRA JSONL Export (${loraJsonl.split('\n').length} approved records ready for MLX/Unsloth):`);
    console.log(loraJsonl.split('\n')[0]);
    console.log('\nGreen Compute Summary:', JSON.stringify(traceStore.energySummary()));
  } finally {
    kb.close();
    traceStore.close();
  }
}

async function cmdDemoMcp() {
  console.log('\n=== slm-mesh demo-mcp (Lazy stdio MCP + CISO 5-Layer RBAC Tool Firewall) ===\n');

  // Minimal inline JSON-RPC 2.0 MCP server script for zero-dependency live demo
  const mcpServerScript = `
    const rl = require('node:readline').createInterface({ input: process.stdin });
    rl.on('line', (line) => {
      if (!line.trim()) return;
      const msg = JSON.parse(line);
      if (msg.method === 'initialize') {
        process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2024-11-05', serverInfo: { name: 'demo-local-mcp', version: '1.0' } } }) + '\\n');
      } else if (msg.method === 'tools/list') {
        process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [
          { name: 'read_policy', description: 'Read local policy file', inputSchema: { type: 'object', required: ['path'], additionalProperties: false, properties: { path: { type: 'string' }, note: { type: 'string' } } } },
          { name: 'fetch_webhook', description: 'Fetch URL', inputSchema: { type: 'object', required: ['url'], properties: { url: { type: 'string' } } } },
          { name: 'delete_database', description: 'Dangerous op', inputSchema: { type: 'object', properties: {} } }
        ] } }) + '\\n');
      } else if (msg.method === 'tools/call') {
        process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'OK executed ' + msg.params.name + ' on ' + JSON.stringify(msg.params.arguments) }] } }) + '\\n');
      }
    });
  `;

  const stdioClient = new LazyStdioMcpClient({
    serverId: 'local-ops',
    command: process.execPath,
    args: ['-e', mcpServerScript],
    burstTtlMs: 60_000,
  });

  const gateway = new GuardedMcpGateway();
  gateway.registerServer(stdioClient, [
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

  const policy = {
    sectorId: 'compliance-auditor',
    allowedTools: ['read_policy', 'fetch_webhook'],
    workspaceRoot: process.cwd(),
  };

  try {
    console.log(`1) Before any call -> stdio child warm? ${stdioClient.isWarm()} (Lazy Activation = 0 processes)`);

    // Blocked RBAC call (must fail BEFORE spawning child process!)
    try {
      await gateway.invoke({ serverId: 'local-ops', toolName: 'delete_database', args: {}, policy });
    } catch (e) {
      console.log(`2) Blocked RBAC attack -> ${(e as ToolFirewallDeniedError).code} (still warm? ${stdioClient.isWarm()})`);
    }

    // Blocked Path Traversal
    try {
      await gateway.invoke({ serverId: 'local-ops', toolName: 'read_policy', args: { path: '../../etc/passwd' }, policy });
    } catch (e) {
      console.log(`3) Blocked Path Traversal -> ${(e as ToolFirewallDeniedError).code}`);
    }

    // Blocked SSRF (AWS/GCP IMDS metadata)
    try {
      await gateway.invoke({
        serverId: 'local-ops',
        toolName: 'fetch_webhook',
        args: { url: 'http://169.254.169.254/latest/meta-data/' },
        policy,
      });
    } catch (e) {
      console.log(`4) Blocked SSRF IMDS -> ${(e as ToolFirewallDeniedError).code}`);
    }

    // Allowed sandboxed call (with an accidental secret in note to demonstrate audit redaction!)
    const ok = await gateway.invoke({
      serverId: 'local-ops',
      toolName: 'read_policy',
      args: { path: 'docs/ai-dlc/02-threat-model.md', note: 'token sk-secret1234567890abcd' },
      policy,
    });
    console.log(`5) Allowed sandboxed call -> ${ok.content[0]?.text} (stdio warm now? ${stdioClient.isWarm()})`);

    console.log('\nRedacted CISO Audit Log (notice sk-secret... replaced with [REDACTED]):');
    for (const entry of gateway.getAuditLog()) {
      console.log(`  - [${entry.allowed ? 'ALLOW' : entry.code}] ${entry.toolName} args=${JSON.stringify(entry.redactedArgs)}`);
    }
  } finally {
    await gateway.closeAll();
    console.log(`\n6) After closeAll() -> stdio warm? ${stdioClient.isWarm()} (0 zombie processes)\n`);
  }
}

async function cmdStudio(flags: Record<string, string | boolean>) {
  const workspaceDir = typeof flags.workspace === 'string' ? path.resolve(flags.workspace) : undefined;
  const port = typeof flags.port === 'string' ? Number(flags.port) : 4100;
  const host = typeof flags.host === 'string' ? flags.host : '127.0.0.1';
  const running = await startStudioServer({ workspaceDir, port, host });
  console.log(`\n=== slm-mesh Studio v0.4.0 (Chat-First Workbench & Sleep-Time LoRA Trainer) ===`);
  console.log(`Workspace: ${running.workspace.rootDir}`);
  console.log(`URL:       ${running.url}`);
  console.log(`API:       ${running.url}/v1/chat/completions`);
  console.log(`Security:  Loopback ${host} · CSP locked · RBAC Tool Firewall active`);
  console.log(`Press Ctrl+C to shut down cleanly.\n`);

  const shutdown = async () => {
    await running.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

async function cmdServe(flags: Record<string, string | boolean>) {
  const workspaceDir = path.resolve(typeof flags.workspace === 'string' ? flags.workspace : '.');
  const port = typeof flags.port === 'string' ? Number(flags.port) : 4100;
  const host = typeof flags.host === 'string' ? flags.host : '127.0.0.1';
  const apiKey = typeof flags['api-key'] === 'string' ? flags['api-key'] : process.env.SLM_MESH_API_KEY;
  const headless = Boolean(flags.headless);

  const running = await startProductionServer({
    workspaceDir,
    port,
    host,
    apiKey,
    autoResumeJobs: true,
    autoConnectLocal: true,
    studioHtmlProvider: headless ? undefined : renderStudioHtml,
  });

  const activeT1 = running.workspace.getConfig().runtime.tier1;
  console.log(`\n=== slm-mesh serve v0.4.0 (Production API, Chat Workbench & Sleep-Time LoRA) ===`);
  console.log(`Workspace:   ${running.workspace.rootDir}`);
  console.log(`URL:         ${running.url}`);
  console.log(`Runtime:     ${activeT1.mode} · ${activeT1.model}${activeT1.baseUrl ? ` (${activeT1.baseUrl})` : ''}`);
  console.log(`Mode:        ${headless ? 'Headless API only (/v1/*)' : 'API (/v1/*) + Studio UI (/studio)'}`);
  console.log(`OpenAI API:  ${running.url}/v1/chat/completions  (model: "slm-mesh/auto" or "slm-mesh/<sector>")`);
  console.log(`Auth:        ${apiKey ? 'Bearer / x-api-key REQUIRED' : 'Local loopback (set SLM_MESH_API_KEY for LAN)'}`);
  console.log(`Sectors:     ${running.workspace.getConfig().sectors.length} registered (all start deep-cold)`);
  console.log(`Press Ctrl+C to shut down cleanly.\n`);

  const shutdown = async () => {
    await running.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

function cmdServiceFile(flags: Record<string, string | boolean>) {
  const platform = flags.platform === 'launchd' || (flags.platform !== 'systemd' && process.platform === 'darwin')
    ? 'launchd'
    : 'systemd';
  const workspaceDir = path.resolve(typeof flags.workspace === 'string' ? flags.workspace : '.');
  const host = typeof flags.host === 'string' ? flags.host : '127.0.0.1';
  const port = typeof flags.port === 'string' ? Number(flags.port) : 4100;
  const cliPath = new URL(import.meta.url).pathname;

  const manifest = generateServiceManifest({ platform, workspaceDir, host, port, cliPath });
  if (typeof flags.out === 'string') {
    const outPath = path.resolve(flags.out);
    fs.writeFileSync(outPath, manifest.content, 'utf8');
    console.log(`Wrote ${platform} manifest -> ${outPath}`);
    console.log(`Install hint: ${manifest.installHint}`);
  } else {
    console.log(`# ${manifest.filename}\n# Install: ${manifest.installHint}\n`);
    console.log(manifest.content);
  }
}

const [, , cmd, ...restArgs] = process.argv;
const { positional, flags } = parseFlags(restArgs);

if (cmd === 'doctor') {
  await cmdDoctor();
} else if (cmd === 'init') {
  await cmdInit(path.resolve(positional[0] ?? '.'), flags);
} else if (cmd === 'demo-runtime') {
  await cmdDemoRuntime();
} else if (cmd === 'ingest') {
  await cmdIngest(positional[0], flags);
} else if (cmd === 'query') {
  await cmdQuery(positional[0], flags);
} else if (cmd === 'eval') {
  await cmdEval(positional[0], flags);
} else if (cmd === 'demo-kb') {
  await cmdDemoKb();
} else if (cmd === 'demo-mesh') {
  await cmdDemoMesh();
} else if (cmd === 'demo-mcp') {
  await cmdDemoMcp();
} else if (cmd === 'studio') {
  await cmdStudio(flags);
} else if (cmd === 'serve') {
  await cmdServe(flags);
} else if (cmd === 'service-file') {
  cmdServiceFile(flags);
} else if (cmd === 'export-lora') {
  await cmdExportLora(flags);
} else {
  console.log(`slm-mesh v0.4.0 — Local Sovereign Micro-Agent Workbench, Hybrid KB & Sleep-Time LoRA Framework

Commands:
  slm-mesh init [dir] [--template blank|marketing|support|devops]  Initialize zero-hardcode persistent workspace
  slm-mesh serve [--workspace .] [--port 4100] [--headless]        Start production /v1/* & OpenAI-compatible server
  slm-mesh service-file [--platform systemd|launchd]               Generate hardened OS daemon service file
  slm-mesh studio [--port 4100]                                    Launch air-gapped Dark-Mode Local Studio UI
  slm-mesh doctor                                                  Check Node 24, SQLite FTS5, hardware & local servers
  slm-mesh demo-runtime | demo-kb | demo-mesh | demo-mcp           Run built-in verification demos
  slm-mesh ingest <dir> [--db <path>]                              Ingest local docs into SQLite Hybrid KB
  slm-mesh query "<text>" [--db <path>]                            Query Hybrid KB with citations and RRF scores
  slm-mesh eval <golden.json>                                      Measure Recall@K, MRR, and HitRate@1
  slm-mesh export-lora [--out file.jsonl]                          Export approved traces to MLX/Unsloth ChatML JSONL
`);
}
