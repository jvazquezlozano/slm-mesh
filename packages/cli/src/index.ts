#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { MockSlmProvider, runDoctor } from '../../core/src/index.ts';

const STARTER_MESH_YAML = `# slm-mesh — Declarative Local Micro-Agent Orchestrator (Bolt 1 starter)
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

const [, , cmd, arg1] = process.argv;

if (cmd === 'doctor') {
  await cmdDoctor();
} else if (cmd === 'init') {
  cmdInit(path.resolve(arg1 ?? '.'));
} else if (cmd === 'demo-runtime') {
  await cmdDemoRuntime();
} else {
  console.log(`slm-mesh v0.1.0 — Local Sovereign Micro-Agent Framework

Commands:
  slm-mesh doctor          Check Node 24, SQLite FTS5, hardware, local GGUF models, and local servers
  slm-mesh init [dir]      Scaffold starter mesh.yaml and micro-agent spec
  slm-mesh demo-runtime    Run streaming + JSON-Schema + Green-Compute telemetry smoke check
`);
}
