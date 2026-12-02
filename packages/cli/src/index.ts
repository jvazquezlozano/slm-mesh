#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {
  DeterministicHashEmbedder,
  MockSlmProvider,
  OnnxInt8Embedder,
  SqliteHybridKb,
  runDoctor,
  type EmbeddingProvider,
  type KbEvalCase,
} from '../../core/src/index.ts';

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

function cmdInit(targetDir: string) {
  const meshFile = path.join(targetDir, 'mesh.yaml');
  const agentDir = path.join(targetDir, 'agents', 'classifier');
  const agentFile = path.join(agentDir, 'agent.yaml');

  fs.mkdirSync(agentDir, { recursive: true });
  if (!fs.existsSync(meshFile)) {
    fs.writeFileSync(meshFile, STARTER_MESH_YAML, 'utf8');
    console.log(`Created ${meshFile}`);
  } else {
    console.log(`Skipped (exists): ${meshFile}`);
  }
  if (!fs.existsSync(agentFile)) {
    fs.writeFileSync(agentFile, STARTER_AGENT_YAML, 'utf8');
    console.log(`Created ${agentFile}`);
  } else {
    console.log(`Skipped (exists): ${agentFile}`);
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

const [, , cmd, ...restArgs] = process.argv;
const { positional, flags } = parseFlags(restArgs);

if (cmd === 'doctor') {
  await cmdDoctor();
} else if (cmd === 'init') {
  cmdInit(path.resolve(positional[0] ?? '.'));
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
} else {
  console.log(`slm-mesh v0.1.0 — Local Sovereign Micro-Agent & Hybrid KB Framework

Commands:
  slm-mesh doctor                         Check Node 24, SQLite FTS5, hardware, local GGUF models, and local servers
  slm-mesh init [dir]                     Scaffold starter mesh.yaml and micro-agent spec
  slm-mesh demo-runtime                   Run streaming + JSON-Schema + Green-Compute telemetry smoke check
  slm-mesh demo-kb                        Run air-gapped Hybrid KB (SQLite FTS5 + Int8 vectors + RRF + eval) demo
  slm-mesh ingest <dir> [--db <path>]     Ingest .md/.txt/.json files into local SQLite Hybrid KB (SHA-256 dedupe)
  slm-mesh query "<text>" [--db <path>]   Query Hybrid KB with citations and RRF scores
  slm-mesh eval <golden.json>             Measure Recall@K, MRR, and HitRate@1 on a golden dataset
`);
}
