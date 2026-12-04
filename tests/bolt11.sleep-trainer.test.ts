import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  OpenAICompatProvider,
  SleepTimeTrainer,
  InHouseTrainingLab,
  SqliteTraceStore,
  inspectHardwareTrainingProfile,
} from '../packages/core/src/index.ts';
import { startStudioServer } from '../packages/studio/src/index.ts';

test('HardwareGuard detects host RAM and selects safe Sleep-Time vs Background training profile', () => {
  const hw = inspectHardwareTrainingProfile({ skipSubprocessProbes: true });
  assert.ok(hw.totalRamGb > 0);
  assert.ok(hw.safeChunkSteps >= 10);
  assert.ok(hw.recommendedPolicy === 'sleep-time-sliced' || hw.recommendedPolicy === 'background-throttled');
  assert.ok(hw.ramBudgetNote.includes('GB RAM'));
});

test('SleepTimeTrainer preempts running micro-chunk immediately on chat activity and resumes from SQLite checkpoint across restart', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slm-mesh-sleep-preempt-'));
  const dbPath = path.join(tmpDir, 'sleep.sqlite');
  const tracesPath = path.join(tmpDir, 'traces.sqlite');
  const lorasDir = path.join(tmpDir, 'loras');
  const trainingDir = path.join(tmpDir, 'training');

  const traceStore = new SqliteTraceStore(tracesPath);
  const lab = new InHouseTrainingLab({ trainingRootDir: trainingDir, traceStore });
  const promoted: Array<{ sectorId: string; loraPath: string }> = [];

  const sector = {
    id: 'log-parser',
    role: 'Security log parser',
    systemPrompt: 'Parse logs to JSON.',
    triggers: ['log', 'guardduty'],
    outputSchema: { type: 'object' as const, required: ['severity'], properties: { severity: { type: 'string' } } },
  };

  // Seed 4 approved traces so bundle creation succeeds cleanly
  for (let i = 0; i < 4; i++) {
    traceStore.recordTrace({
      traceId: `tr-${i}`,
      sectorId: 'log-parser',
      tier: 1,
      systemPrompt: sector.systemPrompt,
      userPrompt: `GuardDuty finding #${i}`,
      outputJson: { severity: 'high', confidence: 0.95 },
      confidence: 0.95,
      approved: true,
      localWh: 0.008,
      savedWh: 0.15,
    });
  }

  let chunkStartResolve: (() => void) | null = null;
  const chunkStarted = new Promise<void>((r) => { chunkStartResolve = r; });

  const trainer1 = new SleepTimeTrainer({
    checkpointDbPath: dbPath,
    lorasDir,
    trainingLab: lab,
    skipHardwareSubprocessProbes: true,
    chunkExecutor: async ({ job, signal }) => {
      chunkStartResolve?.();
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, 1500);
        signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
      });
      return {
        stepsCompleted: signal.aborted ? 5 : 15,
        checkpointPath: path.join(job.bundleDir, 'ckpt-partial.json'),
        loss: 0.72,
        preempted: signal.aborted,
      };
    },
  });

  try {
    trainer1.updateSettings({ policy: 'sleep-time-sliced', idleWaitSeconds: 60, chunkSteps: 15, totalSteps: 20, backend: 'dry-run' });
    const job = trainer1.enqueueJob({ sector, baseModel: 'Qwen2.5-3B-Instruct-Q4_K_M.gguf', totalSteps: 20, chunkSteps: 15 });

    // Start slow chunk, wait until active, then preempt via live chat!
    const runPromise = trainer1.runNextChunk(job.jobId);
    await chunkStarted;
    const preempted = trainer1.notifyChatActivity();
    assert.equal(preempted, true);

    const afterPreempt = await runPromise;
    assert.equal(afterPreempt.status, 'paused_for_chat');
    assert.equal(afterPreempt.completedSteps, 5);
    assert.equal(afterPreempt.preemptionsByChat, 1);
  } finally {
    trainer1.close();
  }

  // Reopen a brand-new SleepTimeTrainer on the SAME SQLite file (simulates reboot / app restart)
  const trainer2 = new SleepTimeTrainer({
    checkpointDbPath: dbPath,
    lorasDir,
    trainingLab: lab,
    skipHardwareSubprocessProbes: true,
    onPromoteLora: (sectorId, loraPath) => promoted.push({ sectorId, loraPath }),
  });

  try {
    trainer2.updateSettings({ policy: 'sleep-time-sliced', idleWaitSeconds: 60, chunkSteps: 15, totalSteps: 20, backend: 'dry-run' });
    const recovered = trainer2.listJobs()[0];
    assert.equal(recovered.completedSteps, 5);
    assert.equal(recovered.status, 'paused_for_chat');

    // Too early (only 10s idle < 60s) -> must NOT trigger
    const early = await trainer2.tickIdleScheduler(Date.now() + 10_000);
    assert.equal(early.triggered, false);

    // After 120s idle -> runs remaining 15 steps -> reaches 20/20 -> passes A/B Gate & promotes LoRA!
    const idleRun = await trainer2.tickIdleScheduler(Date.now() + 120_000);
    assert.equal(idleRun.triggered, true);
    assert.equal(idleRun.job?.status, 'completed_promoted');
    assert.equal(idleRun.job?.completedSteps, 20);
    assert.ok(idleRun.job?.promotedLoraPath && fs.existsSync(idleRun.job.promotedLoraPath));
    assert.equal(promoted.length, 1);
    assert.equal(promoted[0].sectorId, 'log-parser');
  } finally {
    trainer2.close();
    traceStore.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('OpenAICompatProvider hot-swaps native llama-server LoRA adapters via /lora-adapters per sector', async () => {
  let postedAdapters: Array<{ id: number; scale: number }> | null = null;
  const server = http.createServer((req, res) => {
    if (req.url === '/lora-adapters' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify([
          { id: 0, path: '/models/loras/log-parser-lora.gguf', scale: 0 },
          { id: 1, path: '/models/loras/marketing-lora.gguf', scale: 1 },
        ]),
      );
      return;
    }
    if (req.url === '/lora-adapters' && req.method === 'POST') {
      let raw = '';
      req.on('data', (d) => { raw += d; });
      req.on('end', () => {
        postedAdapters = JSON.parse(raw);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
      return;
    }
    if (req.url === '/v1/chat/completions') {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '{"ok":true}' } }] })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
      return;
    }
    res.writeHead(404).end();
  });

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as { port: number };
  const provider = new OpenAICompatProvider({
    baseUrl: `http://127.0.0.1:${port}`,
    model: 'Qwen2.5-3B-Instruct-Q4_K_M.gguf',
  });

  try {
    const out = await provider.generate({
      messages: [{ role: 'user', content: 'Analyze GuardDuty finding' }],
      loraPath: '~/.slm-mesh/loras/log-parser-lora.gguf',
      loraScale: 0.9,
    });
    assert.deepEqual(postedAdapters, [
      { id: 0, scale: 0.9 },
      { id: 1, scale: 0 },
    ]);
    assert.equal(out.telemetry.loraApplied, 'log-parser-lora.gguf');
  } finally {
    server.close();
  }
});

test('Sleep-Time HTTP API enqueues job, runs micro-chunks, promotes sector.loraPath into mesh.json', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slm-mesh-sleep-http-'));
  const studio = await startStudioServer({ workspaceDir: tmpDir, port: 0, host: '127.0.0.1', ttlSweepIntervalMs: 0 });
  try {
    // Create 1 sector
    await fetch(`${studio.url}/v1/sectors`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id: 'soc-triage',
        role: 'SOC triage',
        systemPrompt: 'Triage alerts.',
        triggers: ['alert'],
        outputSchema: { type: 'object', required: ['severity'], properties: { severity: { type: 'string' } } },
      }),
    });

    // Enqueue 10-step dry-run Sleep-Time job with 5 steps/chunk
    const enq = (await (
      await fetch(`${studio.url}/v1/training/sleep/jobs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sectorId: 'soc-triage', backend: 'dry-run', totalSteps: 10, chunkSteps: 5 }),
      })
    ).json()) as { jobId: string; completedSteps: number };
    assert.equal(enq.completedSteps, 0);

    // Chunk 1 -> 5/10
    const c1 = (await (
      await fetch(`${studio.url}/v1/training/sleep/jobs/${enq.jobId}/step`, { method: 'POST', body: '{}' })
    ).json()) as { completedSteps: number; status: string };
    assert.equal(c1.completedSteps, 5);
    assert.notEqual(c1.status, 'completed_promoted');

    // Chunk 2 -> 10/10 -> A/B Gate -> promoted into mesh.json!
    const c2 = (await (
      await fetch(`${studio.url}/v1/training/sleep/jobs/${enq.jobId}/step`, { method: 'POST', body: '{}' })
    ).json()) as { completedSteps: number; status: string; promotedLoraPath: string };
    assert.equal(c2.completedSteps, 10);
    assert.equal(c2.status, 'completed_promoted');
    assert.ok(c2.promotedLoraPath.endsWith('soc-triage-lora.gguf'));

    // Verify sector in mesh.json now carries promoted loraPath!
    const ws = (await (await fetch(`${studio.url}/v1/workspace`)).json()) as {
      sectors: Array<{ id: string; loraPath?: string }>;
    };
    assert.equal(ws.sectors[0].loraPath, c2.promotedLoraPath);
  } finally {
    await studio.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
