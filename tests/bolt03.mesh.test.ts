import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CognitiveLoadBalancer,
  MockSlmProvider,
  SectorLifecycleManager,
  SqliteHybridKb,
  SqliteTraceStore,
} from '../packages/core/src/index.ts';

test('Tier 0 deterministic fast-path resolves matching events without waking any sector or calling the SLM', async () => {
  let slmCalls = 0;
  const tier1 = new MockSlmProvider({
    chunkDelayMs: 0,
    responder: () => {
      slmCalls++;
      return JSON.stringify({ valid: true, confidence: 0.9 });
    },
  });

  const lb = new CognitiveLoadBalancer({ tier1Provider: tier1 });
  lb.registerSector({
    id: 'invoice-check',
    role: 'Invoice validator',
    systemPrompt: 'Validate CFDI XML',
    triggers: ['cfdi', 'xml'],
    tier0Rules: [
      {
        id: 'missing-rfc',
        description: 'Reject missing RFC',
        evaluate: (inp) =>
          inp.text.includes('NO_RFC')
            ? { matched: true, output: { valid: false, reason: 'Missing RFC', confidence: 1 } }
            : { matched: false },
      },
    ],
    outputSchema: {
      type: 'object',
      required: ['valid', 'confidence'],
      properties: { valid: { type: 'boolean' }, confidence: { type: 'number' } },
    },
  });

  const decision = await lb.dispatch({ text: 'CFDI XML payload NO_RFC' });
  assert.equal(decision.tier, 0);
  assert.equal(decision.wakeStateBefore, 'unwoken');
  assert.equal(slmCalls, 0);
  assert.equal(lb.lifecycle.getState('invoice-check')?.state, 'deep-cold');
  assert.equal(lb.lifecycle.getState('invoice-check')?.wakeCount, 0);
});

test('Tier 1 Wake-on-Skill wakes ONLY the matched sector while sibling sectors stay deep-cold at 0 MB', async () => {
  const kb = new SqliteHybridKb({ dbPath: ':memory:' });
  try {
    await kb.ingestText('mail/billing.md', '# Facturación\n\nEnviar CFDI al departamento de Finanzas.');
    await kb.ingestText('secret/hr.md', '# Nómina\n\nSalarios ejecutivos confidenciales.');

    const tier1 = new MockSlmProvider({
      chunkDelayMs: 0,
      responder: () => JSON.stringify({ owner: 'finanzas', priority: 'medium', confidence: 0.93 }),
    });

    const lb = new CognitiveLoadBalancer({ tier1Provider: tier1, kb });
    lb.registerSector({
      id: 'email-triage',
      role: 'Email triage',
      systemPrompt: 'Classify corporate email',
      triggers: ['correo', 'cfdi'],
      kbSourcePrefix: 'mail/',
      loraPath: 'loras/email-25mb.gguf',
      outputSchema: {
        type: 'object',
        required: ['owner', 'priority', 'confidence'],
        properties: {
          owner: { type: 'string' },
          priority: { type: 'string' },
          confidence: { type: 'number' },
        },
      },
    });
    lb.registerSector({
      id: 'hr-helper',
      role: 'HR helper',
      systemPrompt: 'HR Q&A',
      triggers: ['nomina', 'vacaciones'],
      kbSourcePrefix: 'secret/',
      outputSchema: { type: 'object', required: ['answer'], properties: { answer: { type: 'string' } } },
    });

    const res = await lb.dispatch({ text: 'Nuevo correo solicitando factura CFDI' });
    assert.equal(res.tier, 1);
    assert.equal(res.sectorId, 'email-triage');
    assert.equal(res.wakeStateBefore, 'deep-cold');
    assert.equal(res.schemaValid, true);
    assert.deepEqual(res.citations, ['[mail/billing.md#0]']);

    // Matched sector woke with LoRA overlay; sibling stayed deep-cold at 0 MB
    assert.equal(lb.lifecycle.getState('email-triage')?.state, 'hot');
    assert.equal(lb.lifecycle.getState('email-triage')?.loraLoaded, true);
    assert.equal(lb.lifecycle.getState('hr-helper')?.state, 'deep-cold');
    assert.equal(lb.lifecycle.getState('hr-helper')?.estimatedRamMb, 0);
  } finally {
    kb.close();
  }
});

test('CognitiveLoadBalancer escalates to Tier 2 Local Orchestrator when Tier 1 confidence < threshold', async () => {
  const tier1 = new MockSlmProvider({
    model: 'slm-3b',
    chunkDelayMs: 0,
    responder: () => JSON.stringify({ compliant: false, confidence: 0.55 }),
  });
  const tier2 = new MockSlmProvider({
    model: 'orchestrator-14b',
    chunkDelayMs: 0,
    responder: () => JSON.stringify({ compliant: false, confidence: 0.96 }),
  });

  const lb = new CognitiveLoadBalancer({ tier1Provider: tier1, tier2Provider: tier2 });
  lb.registerSector({
    id: 'compliance-auditor',
    role: 'Audit compliance',
    systemPrompt: 'Audit contract',
    triggers: ['contrato'],
    confidenceThreshold: 0.85,
    outputSchema: {
      type: 'object',
      required: ['compliant', 'confidence'],
      properties: { compliant: { type: 'boolean' }, confidence: { type: 'number' } },
    },
  });

  const res = await lb.dispatch({ text: 'Revisar contrato con cláusula dudosa' });
  assert.equal(res.tier, 2);
  assert.equal(res.escalatedFromTier1, true);
  assert.equal(res.confidence, 0.96);
  assert.equal(res.telemetry.model, 'orchestrator-14b');
});

test('SectorLifecycleManager transitions Hot -> Warm-Sleep -> Deep-Cold deterministically by TTL', () => {
  const mgr = new SectorLifecycleManager();
  mgr.register({
    id: 'legal-qa',
    role: 'Legal QA',
    systemPrompt: 'Answer legal',
    triggers: ['legal'],
    warmTtlMs: 30_000,
    coldTtlMs: 120_000,
    outputSchema: { type: 'object', required: ['ok'], properties: { ok: { type: 'boolean' } } },
  });

  assert.equal(mgr.getState('legal-qa')?.state, 'deep-cold');
  mgr.wake('legal-qa', 1_000);
  assert.equal(mgr.getState('legal-qa')?.state, 'hot');

  // After 40s -> warm-sleep
  const s1 = mgr.sweep(41_000);
  assert.deepEqual(s1.cooledToWarmSleep, ['legal-qa']);
  assert.equal(mgr.getState('legal-qa')?.state, 'warm-sleep');
  assert.equal(mgr.getState('legal-qa')?.estimatedRamMb, 0);

  // After 130s -> deep-cold
  const s2 = mgr.sweep(131_000);
  assert.deepEqual(s2.cooledToDeepCold, ['legal-qa']);
  assert.equal(mgr.getState('legal-qa')?.state, 'deep-cold');
});

test('Multi-sector pipeline enforces maxHops, persists shared SQLite state, and exports approved LoRA JSONL', async () => {
  const traceStore = new SqliteTraceStore(':memory:');
  try {
    const tier1 = new MockSlmProvider({
      chunkDelayMs: 0,
      responder: (req) => {
        const user = req.messages[req.messages.length - 1]?.content ?? '';
        if (user.includes('EXTRACT')) {
          return JSON.stringify({ slaPct: 98.0, confidence: 0.94 });
        }
        return JSON.stringify({ compliant: false, action: 'remediate', confidence: 0.92 });
      },
    });

    const lb = new CognitiveLoadBalancer({ tier1Provider: tier1, traceStore, maxHops: 2 });
    lb.registerSector({
      id: 'contract-extractor',
      role: 'Extract SLA',
      systemPrompt: 'Extract SLA JSON',
      triggers: ['extract'],
      outputSchema: {
        type: 'object',
        required: ['slaPct', 'confidence'],
        properties: { slaPct: { type: 'number' }, confidence: { type: 'number' } },
      },
    });
    lb.registerSector({
      id: 'compliance-auditor',
      role: 'Audit SLA',
      systemPrompt: 'Audit SLA JSON',
      triggers: ['audit'],
      outputSchema: {
        type: 'object',
        required: ['compliant', 'action', 'confidence'],
        properties: {
          compliant: { type: 'boolean' },
          action: { type: 'string' },
          confidence: { type: 'number' },
        },
      },
    });

    // Enforce maxHops budget
    await assert.rejects(
      () =>
        lb.runPipeline([
          { sectorId: 'contract-extractor', saveAs: 'a', buildInput: () => ({ text: 'EXTRACT' }) },
          { sectorId: 'compliance-auditor', saveAs: 'b', buildInput: () => ({ text: 'AUDIT' }) },
          { sectorId: 'compliance-auditor', saveAs: 'c', buildInput: () => ({ text: 'AUDIT' }) },
        ]),
      /exceeding configured maxHops budget/,
    );

    const run = await lb.runPipeline(
      [
        { sectorId: 'contract-extractor', saveAs: 'extracted', buildInput: () => ({ text: 'EXTRACT SLA 98%' }) },
        {
          sectorId: 'compliance-auditor',
          saveAs: 'audit',
          buildInput: (state) => ({ text: `AUDIT ${JSON.stringify(state.extracted)}` }),
        },
      ],
      { dossierId: 'DOS-2026-01' },
    );

    assert.equal(run.hopsExecuted, 2);
    assert.equal((run.sharedState.extracted as { slaPct: number }).slaPct, 98);
    assert.equal((run.sharedState.audit as { action: string }).action, 'remediate');

    const persisted = traceStore.getRunState(run.runId);
    assert.equal(persisted.dossierId, 'DOS-2026-01');

    const jsonl = traceStore.exportLoraJsonl({ onlyApproved: true, minConfidence: 0.9 });
    const lines = jsonl.split('\n').filter(Boolean);
    assert.equal(lines.length, 2);
    const parsedLine = JSON.parse(lines[0]) as { messages: Array<{ role: string; content: string }> };
    assert.equal(parsedLine.messages.length, 3);
    assert.equal(parsedLine.messages[0].role, 'system');
    assert.equal(parsedLine.messages[2].role, 'assistant');
  } finally {
    traceStore.close();
  }
});
