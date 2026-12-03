import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  InHouseTrainingLab,
  MockSlmProvider,
  SqliteHybridKb,
  SqliteTraceStore,
  startProductionServer,
  type SerializableSectorConfig,
} from '../packages/core/src/index.ts';

const SAMPLE_SECTOR: SerializableSectorConfig = {
  id: 'ticket-router',
  role: 'Route customer tickets cleanly into strict JSON',
  systemPrompt: 'Classify incoming support tickets by queue and urgency.',
  triggers: ['refund', 'outage', 'ticket'],
  tier05Patterns: [
    { label: 'order_id', pattern: 'ORD-\\d{4,8}' },
    { label: 'amount', pattern: '\\$\\d+(?:,\\d{3})*' },
  ],
  kbSourcePrefix: 'support/',
  outputSchema: {
    type: 'object',
    required: ['queue', 'priority', 'confidence'],
    properties: {
      queue: { type: 'string' },
      priority: { type: 'string' },
      confidence: { type: 'number' },
    },
  },
};

test('Offline Teacher synthesis filters invalid schema outputs, populates HITL queue & produces ONNX contrastive pairs', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slm-mesh-train-'));
  const kb = new SqliteHybridKb({ dbPath: ':memory:' });
  const traceStore = new SqliteTraceStore(':memory:');
  try {
    await kb.ingestText('support/refunds.md', '# Refunds\n\nOrders over $100 with ORD ID go to billing queue.');
    await kb.ingestText('support/outages.md', '# Outages\n\nProduction downtime is routed to SRE critical.');

    let callIdx = 0;
    const teacher = new MockSlmProvider({
      model: 'colibri-moe-teacher-local',
      chunkDelayMs: 0,
      responder: () => {
        callIdx++;
        // Inject 1 intentionally invalid response to verify schema rejection gate
        if (callIdx === 2) return 'not valid json at all';
        return JSON.stringify({ queue: 'billing', priority: 'medium', confidence: 0.91 });
      },
    });

    const lab = new InHouseTrainingLab({ trainingRootDir: tmpDir, traceStore, kb });
    const res = await lab.synthesizeWithLocalTeacher({
      sector: SAMPLE_SECTOR,
      teacherProvider: teacher,
      seedPrompts: ['Need refund for ORD-55412 amount $250'],
      axes: ['noisy-real-world', 'boundary-low-confidence', 'adversarial-injection', 'onnx-contrastive'],
    });

    assert.equal(res.attempted, 3);
    assert.equal(res.accepted, 2);
    assert.equal(res.rejectedInvalidSchema, 1);
    assert.equal(res.onnxContrastivePairs.length, 1);

    // Synthesized records land in HITL queue unapproved by default
    const unapproved = traceStore.listTraces({ sectorId: 'ticket-router', onlyUnapproved: true });
    assert.equal(unapproved.length, 2);
  } finally {
    kb.close();
    traceStore.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Self-improving feedback proposal edits trace, emits principle diff, and generates reproducible offline bundles', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slm-mesh-bundle-'));
  const traceStore = new SqliteTraceStore(':memory:');
  try {
    for (let i = 1; i <= 6; i++) {
      traceStore.recordTrace({
        traceId: `tr-${i}`,
        sectorId: 'ticket-router',
        tier: 1,
        systemPrompt: SAMPLE_SECTOR.systemPrompt,
        userPrompt: `Refund request #${i} for ORD-${10000 + i} ($${i * 100})`,
        outputJson: { queue: 'billing', priority: 'medium', confidence: 0.93 },
        confidence: 0.93,
        approved: i !== 1,
        localWh: 0.0002,
        savedWh: 0.05,
      });
    }

    const lab = new InHouseTrainingLab({ trainingRootDir: tmpDir, traceStore });

    // Human reviews trace tr-1 and turns feedback into a principle addition + approved golden case
    const proposal = lab.proposeSkillImprovement({
      sector: SAMPLE_SECTOR,
      traceId: 'tr-1',
      humanFeedback: 'When a customer mentions duplicate charge, always route to billing with high priority.',
      correctedOutputJson: { queue: 'billing', priority: 'high', confidence: 0.98 },
    });
    assert.ok(proposal.proposedSystemPrompt.includes('duplicate charge'));
    assert.equal(traceStore.getTrace('tr-1')?.approved, true);

    // Build MLX Apple Silicon bundle (verifies 85/15 split & executable run.sh)
    const mlxBundle = lab.buildTrainingBundle(SAMPLE_SECTOR, {
      targetBackend: 'mlx-lm',
      baseModel: 'mlx-community/Qwen2.5-3B-Instruct-4bit',
      rank: 16,
      alpha: 32,
    });
    assert.equal(mlxBundle.deduplicatedCount, 6);
    assert.equal(mlxBundle.trainCount + mlxBundle.validCount, 6);
    assert.ok(mlxBundle.validCount >= 1);
    assert.ok(fs.existsSync(mlxBundle.trainFile));
    assert.ok(fs.existsSync(mlxBundle.validFile));
    assert.ok(fs.readFileSync(mlxBundle.scriptFile, 'utf8').includes('mlx_lm.lora'));

    // Build OpenVINO INT4 bundle
    const ovBundle = lab.buildTrainingBundle(SAMPLE_SECTOR, {
      targetBackend: 'openvino-int4',
      baseModel: 'Qwen/Qwen2.5-3B-Instruct',
    });
    assert.ok(fs.readFileSync(ovBundle.scriptFile, 'utf8').includes('optimum-cli export openvino'));
  } finally {
    traceStore.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('A/B Benchmark Gate promotes improved candidate LoRA and blocks regressions', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slm-mesh-ab-'));
  const traceStore = new SqliteTraceStore(':memory:');
  try {
    const lab = new InHouseTrainingLab({ trainingRootDir: tmpDir, traceStore });
    const cases = [
      { input: 'Refund ORD-1001', expectedFields: { queue: 'billing', priority: 'high' } },
      { input: 'Server outage 503', expectedFields: { queue: 'sre', priority: 'critical' } },
    ];

    const baseProvider = new MockSlmProvider({
      model: 'base-3b',
      chunkDelayMs: 0,
      responder: () => JSON.stringify({ queue: 'billing', priority: 'low', confidence: 0.75 }),
    });

    const betterLora = new MockSlmProvider({
      model: 'base-3b+lora-v1',
      chunkDelayMs: 0,
      responder: (req) => {
        const msg = req.messages[req.messages.length - 1]?.content ?? '';
        return msg.includes('outage')
          ? JSON.stringify({ queue: 'sre', priority: 'critical', confidence: 0.96 })
          : JSON.stringify({ queue: 'billing', priority: 'high', confidence: 0.95 });
      },
    });

    const brokenLora = new MockSlmProvider({
      model: 'base-3b+broken',
      chunkDelayMs: 0,
      responder: () => 'invalid broken output',
    });

    const passGate = await lab.runAbBenchmarkGate({
      sector: SAMPLE_SECTOR,
      baseProvider,
      candidateProvider: betterLora,
      goldenCases: cases,
    });
    assert.equal(passGate.recommendedPromote, true);
    assert.equal(passGate.candidate.fieldAccuracyPct, 100);
    assert.ok(passGate.deltaFieldAccuracyPct > 0);

    const failGate = await lab.runAbBenchmarkGate({
      sector: SAMPLE_SECTOR,
      baseProvider,
      candidateProvider: brokenLora,
      goldenCases: cases,
    });
    assert.equal(failGate.recommendedPromote, false);
    assert.ok(failGate.verdictReason.startsWith('BLOCKED'));
  } finally {
    traceStore.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Neuro-Symbolic Graduation detects consistent approved traces and exposes /v1/training/* HTTP routes', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slm-mesh-grad-'));
  const server = await startProductionServer({
    workspaceDir: tmpDir,
    port: 0,
    host: '127.0.0.1',
    ttlSweepIntervalMs: 0,
  });

  try {
    server.workspace.upsertSector(SAMPLE_SECTOR);
    for (let i = 1; i <= 4; i++) {
      server.workspace.traceStore.recordTrace({
        traceId: `g-${i}`,
        sectorId: 'ticket-router',
        tier: 1,
        systemPrompt: SAMPLE_SECTOR.systemPrompt,
        userPrompt: `Customer requested refund on ORD-7700${i} for $${i * 150}`,
        outputJson: { queue: 'billing', priority: 'medium', confidence: 0.94 },
        confidence: 0.94,
        approved: true,
        localWh: 0.0002,
        savedWh: 0.05,
      });
    }

    // List traces via REST API
    const tracesRes = (await (await fetch(`${server.url}/v1/training/traces?sector=ticket-router`)).json()) as {
      traces: Array<{ traceId: string }>;
    };
    assert.equal(tracesRes.traces.length, 4);

    // Detect Neuro-Symbolic Graduation candidate via REST API
    const gradRes = (await (
      await fetch(`${server.url}/v1/training/sectors/ticket-router/graduation-candidates`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ minSupport: 3, minConsistencyPct: 95 }),
      })
    ).json()) as {
      candidates: Array<{ supportCount: number; consistencyPct: number; proposedRule: { id: string; all: unknown[] } }>;
    };
    assert.equal(gradRes.candidates.length, 1);
    assert.equal(gradRes.candidates[0].supportCount, 4);
    assert.equal(gradRes.candidates[0].consistencyPct, 100);
    assert.equal(gradRes.candidates[0].proposedRule.all.length, 2);

    // Generate bundle via REST API
    const bundleRes = (await (
      await fetch(`${server.url}/v1/training/sectors/ticket-router/bundle`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ targetBackend: 'unsloth-cuda', baseModel: 'Qwen/Qwen2.5-3B-Instruct' }),
      })
    ).json()) as { trainCount: number; validCount: number; scriptFile: string };
    assert.equal(bundleRes.trainCount + bundleRes.validCount, 4);
    assert.ok(fs.existsSync(bundleRes.scriptFile));
  } finally {
    await server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
