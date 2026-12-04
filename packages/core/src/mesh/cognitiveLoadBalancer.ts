import { randomUUID } from 'node:crypto';
import type { ChatMessage, InferenceProvider, JsonSchema } from '../runtime/types.ts';
import { buildTelemetry, estimateTokens } from '../runtime/telemetry.ts';
import type { SqliteHybridKb } from '../kb/sqliteKb.ts';
import type { KbSearchHit } from '../kb/types.ts';
import { SectorLifecycleManager } from './sectorLifecycle.ts';
import {
  DeclarativeSpanExtractor,
  evaluateSymbolicRule,
  type ExtractedSpan,
} from './tier05Extractor.ts';
import type { SqliteTraceStore } from './traceStore.ts';
import type {
  DispatchInput,
  MicroAgentPack,
  PipelineRunResult,
  PipelineStepSpec,
  RoutingDecision,
} from './types.ts';

export interface CognitiveLoadBalancerOptions {
  tier1Provider: InferenceProvider;
  tier2Provider?: InferenceProvider;
  kb?: SqliteHybridKb;
  lifecycle?: SectorLifecycleManager;
  traceStore?: SqliteTraceStore;
  maxHops?: number;
}

function validateAgainstSchema(
  obj: unknown,
  schema: JsonSchema,
): { valid: boolean; reason?: string } {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { valid: false, reason: 'Output is not a JSON object' };
  }
  const record = obj as Record<string, unknown>;
  for (const reqKey of schema.required ?? []) {
    if (!(reqKey in record) || record[reqKey] === undefined || record[reqKey] === null) {
      return { valid: false, reason: `Missing required field "${reqKey}"` };
    }
  }
  for (const [key, propSpec] of Object.entries(schema.properties ?? {})) {
    if (!(key in record)) continue;
    const expectedType = (propSpec as { type?: string })?.type;
    const val = record[key];
    if (expectedType === 'number' && typeof val !== 'number') {
      return { valid: false, reason: `Field "${key}" expected number` };
    }
    if (expectedType === 'boolean' && typeof val !== 'boolean') {
      return { valid: false, reason: `Field "${key}" expected boolean` };
    }
    if (expectedType === 'string' && typeof val !== 'string') {
      return { valid: false, reason: `Field "${key}" expected string` };
    }
    if (expectedType === 'array' && !Array.isArray(val)) {
      return { valid: false, reason: `Field "${key}" expected array` };
    }
  }
  return { valid: true };
}

function parseJsonSafe(raw: string): { ok: boolean; value?: Record<string, unknown> } {
  const trimmed = raw.trim();
  const unwrapped = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(unwrapped);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { ok: true, value: parsed as Record<string, unknown> };
    }
    return { ok: false };
  } catch {
    return { ok: false };
  }
}

/**
 * Tiered Cognitive Load Balancer implementing System-Level Sparse Activation:
 * - Tier 0: Deterministic fast-path (0 LLM tokens, wakes nothing)
 * - Tier 1: Wake-on-Skill 1B-E4B Micro-Agent + scoped Mini-KB + GBNF JSON validation
 * - Tier 2: Compact local orchestrator escalation only when confidence < threshold or schema fails
 */
export class CognitiveLoadBalancer {
  readonly lifecycle: SectorLifecycleManager;
  private readonly tier1Provider: InferenceProvider;
  private readonly tier2Provider?: InferenceProvider;
  private readonly kb?: SqliteHybridKb;
  private readonly traceStore?: SqliteTraceStore;
  private readonly maxHops: number;

  constructor(options: CognitiveLoadBalancerOptions) {
    this.tier1Provider = options.tier1Provider;
    this.tier2Provider = options.tier2Provider;
    this.kb = options.kb;
    this.lifecycle = options.lifecycle ?? new SectorLifecycleManager();
    this.traceStore = options.traceStore;
    this.maxHops = Math.max(1, options.maxHops ?? 6);
  }

  registerSector(pack: MicroAgentPack): void {
    this.lifecycle.register(pack);
  }

  private selectSector(input: DispatchInput): { pack: MicroAgentPack; score: number } {
    if (input.forceSectorId) {
      const forced = this.lifecycle.getPack(input.forceSectorId);
      if (!forced) throw new Error(`Sector "${input.forceSectorId}" is not registered`);
      return { pack: forced, score: 100 };
    }

    const packs = this.lifecycle.listPacks();
    if (packs.length === 0) {
      throw new Error('CognitiveLoadBalancer has no registered micro-agent sectors');
    }

    const lower = input.text.toLowerCase();
    let bestPack = packs[0];
    let bestScore = -1;

    for (const pack of packs) {
      let score = 0;
      for (const trigger of pack.triggers) {
        if (typeof trigger === 'string') {
          if (lower.includes(trigger.toLowerCase())) score += 2;
        } else if (trigger.test(input.text)) {
          score += 3;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestPack = pack;
      }
    }
    return { pack: bestPack, score: bestScore };
  }

  private buildMessages(
    pack: MicroAgentPack,
    inputText: string,
    kbHits: KbSearchHit[],
  ): ChatMessage[] {
    const modeNote =
      pack.responseMode === 'markdown'
        ? '\n\n[Output Mode: Markdown] Respond clearly in Markdown. Cite verified local KB chunks as [source#chunk]. When a visual table, card, or interactive widget adds real value, you may include a single fenced ```html block (rendered safely in a sandboxed iframe).'
        : '';
    const inputHint = pack.inputFormatHint
      ? `\n[Expected Input Format: ${pack.inputFormatHint}]`
      : '';
    const exportNote =
      pack.exportFormat && pack.exportFormat !== 'none'
        ? `\n[Export Power Enabled: ${pack.exportFormat.toUpperCase()} — ensure clean, export-ready structure.]`
        : '';

    const messages: ChatMessage[] = [
      { role: 'system', content: `${pack.systemPrompt}${inputHint}${exportNote}${modeNote}` },
    ];

    for (const ex of pack.examples ?? []) {
      messages.push({ role: 'user', content: ex.user });
      messages.push({ role: 'assistant', content: JSON.stringify(ex.assistantJson) });
    }

    let userContent = inputText;
    if (kbHits.length > 0) {
      const ctx = kbHits
        .map((h) => `${h.citation} (${h.heading}): ${h.content}`)
        .join('\n\n');
      userContent = `Contexto verificado (Mini-KB local):\n${ctx}\n\nSolicitud:\n${inputText}`;
    }

    messages.push({ role: 'user', content: userContent });
    return messages;
  }

  async dispatch(input: DispatchInput, now = Date.now()): Promise<RoutingDecision> {
    const traceId = randomUUID().slice(0, 12);
    const { pack } = this.selectSector(input);

    // TIER 0: Deterministic Fast-Path (never wakes any neural model!)
    for (const rule of pack.tier0Rules ?? []) {
      const t0 = performance.now();
      const match = rule.evaluate(input);
      if (match.matched && match.output) {
        const totalMs = Math.max(0.2, performance.now() - t0);
        const promptTokensEst = estimateTokens(input.text);
        const completionTokensEst = estimateTokens(JSON.stringify(match.output));
        const telemetry = buildTelemetry({
          provider: 'tier0-deterministic',
          model: `rule:${rule.id}`,
          ttftMs: totalMs,
          totalMs,
          promptTokensEst,
          completionTokensEst,
          grammarConstrained: true,
          assumedLocalWatts: 6, // CPU-only deterministic fast-path
        });

        this.traceStore?.recordTrace({
          traceId,
          sectorId: pack.id,
          tier: 0,
          systemPrompt: pack.systemPrompt,
          userPrompt: input.text,
          outputJson: match.output,
          confidence: 1,
          approved: true,
          localWh: telemetry.greenCompute.localWh,
          savedWh: telemetry.greenCompute.savedWh,
        });

        return {
          traceId,
          tier: 0,
          sectorId: pack.id,
          reason: match.reason ?? `Resolved by Tier 0 deterministic rule "${rule.id}" (0 LLM tokens)`,
          wakeStateBefore: 'unwoken',
          wakeLatencyMs: 0,
          escalatedFromTier1: false,
          confidence: 1,
          schemaValid: true,
          output: match.output,
          citations: [],
          kbHits: [],
          telemetry,
        };
      }
    }

    // TIER 0.5: Single-Pass Pointer-Slicing Extraction (0% Digit Drift) + Graduated Symbolic Rules
    let extractedSpans: ExtractedSpan[] = [];
    const tier05Extractor =
      pack.tier05Extractor ??
      (pack.tier05Patterns && pack.tier05Patterns.length > 0
        ? new DeclarativeSpanExtractor(pack.tier05Patterns)
        : undefined);

    if (tier05Extractor) {
      const t05Start = performance.now();
      extractedSpans = await tier05Extractor.extract(input.text);
      for (const symRule of pack.symbolicRules ?? []) {
        const res = evaluateSymbolicRule(symRule, extractedSpans);
        if (res.matched) {
          const totalMs = Math.max(0.3, performance.now() - t05Start);
          const mergedOut: Record<string, unknown> = {
            ...symRule.output,
            extracted_facts: Object.fromEntries(
              extractedSpans.map((s) => [s.label, s.text]),
            ),
          };
          const telemetry = buildTelemetry({
            provider: 'tier05-single-pass',
            model: `${tier05Extractor.id}:${symRule.id}`,
            ttftMs: totalMs,
            totalMs,
            promptTokensEst: estimateTokens(input.text),
            completionTokensEst: estimateTokens(JSON.stringify(mergedOut)),
            grammarConstrained: true,
            assumedLocalWatts: 10,
          });

          this.traceStore?.recordTrace({
            traceId,
            sectorId: pack.id,
            tier: 0.5,
            systemPrompt: pack.systemPrompt,
            userPrompt: input.text,
            outputJson: mergedOut,
            confidence: 1,
            approved: true,
            localWh: telemetry.greenCompute.localWh,
            savedWh: telemetry.greenCompute.savedWh,
          });

          return {
            traceId,
            tier: 0.5,
            sectorId: pack.id,
            reason: `Resolved by Tier 0.5 graduated symbolic rule "${symRule.id}" (0% digit drift, 0 LLM tokens)`,
            wakeStateBefore: 'unwoken',
            wakeLatencyMs: 0,
            escalatedFromTier1: false,
            confidence: 1,
            schemaValid: true,
            output: mergedOut,
            extractedSpans,
            citations: [],
            kbHits: [],
            telemetry,
          };
        }
      }
    }

    // TIER 1: Selective Wake-on-Skill (ONLY the matched sector wakes; siblings stay deep-cold)
    const wakeEvt = this.lifecycle.wake(pack.id, now);

    // Optional scoped Mini-KB retrieval (enforcing least-privilege sourcePrefix)
    let kbHits: KbSearchHit[] = [];
    if (this.kb) {
      const searchRes = await this.kb.search(input.text, {
        topK: pack.kbTopK ?? 3,
        sourcePrefix: pack.kbSourcePrefix,
      });
      kbHits = searchRes.hits;
    }
    const citations = kbHits.map((h) => h.citation);

    const messages = this.buildMessages(pack, input.text, kbHits);
    const responseMode = pack.responseMode ?? 'json';
    const exportFormat = pack.exportFormat ?? 'none';

    if (responseMode === 'markdown') {
      const mdRes = await this.tier1Provider.generate({
        messages,
        temperature: 0.3,
        maxTokens: 768,
        loraPath: pack.loraPath,
      });
      const mdOutput = { markdown: mdRes.content };
      this.traceStore?.recordTrace({
        traceId,
        sectorId: pack.id,
        tier: 1,
        systemPrompt: pack.systemPrompt,
        userPrompt: input.text,
        outputJson: mdOutput,
        confidence: 0.92,
        approved: true,
        localWh: mdRes.telemetry.greenCompute.localWh,
        savedWh: mdRes.telemetry.greenCompute.savedWh,
      });
      return {
        traceId,
        tier: 1,
        sectorId: pack.id,
        reason: `Executed on Tier 1 Markdown sector "${pack.id}" (woken from ${wakeEvt.previousState})`,
        wakeStateBefore: wakeEvt.previousState,
        wakeLatencyMs: wakeEvt.wakeLatencyMs,
        escalatedFromTier1: false,
        confidence: 0.92,
        schemaValid: true,
        responseMode: 'markdown',
        exportFormat,
        rawText: mdRes.content,
        output: mdOutput,
        extractedSpans: extractedSpans.length > 0 ? extractedSpans : undefined,
        citations,
        kbHits,
        telemetry: mdRes.telemetry,
      };
    }

    const tier1Res = await this.tier1Provider.generate({
      messages,
      jsonSchema: pack.outputSchema,
      temperature: 0.1,
      maxTokens: 384,
      loraPath: pack.loraPath,
    });

    const parsed1 = parseJsonSafe(tier1Res.content);
    const validation1 = parsed1.ok
      ? validateAgainstSchema(parsed1.value, pack.outputSchema)
      : { valid: false, reason: 'Invalid JSON syntax' };

    const threshold = pack.confidenceThreshold ?? 0.85;
    const rawConf =
      parsed1.ok && typeof parsed1.value?.confidence === 'number'
        ? parsed1.value.confidence
        : validation1.valid
          ? 0.9
          : 0.0;

    const needsEscalation = (!validation1.valid || rawConf < threshold) && Boolean(this.tier2Provider);

    if (!needsEscalation) {
      const finalOut = parsed1.value ?? { raw: tier1Res.content };
      this.traceStore?.recordTrace({
        traceId,
        sectorId: pack.id,
        tier: 1,
        systemPrompt: pack.systemPrompt,
        userPrompt: input.text,
        outputJson: finalOut,
        confidence: rawConf,
        approved: validation1.valid && rawConf >= threshold,
        localWh: tier1Res.telemetry.greenCompute.localWh,
        savedWh: tier1Res.telemetry.greenCompute.savedWh,
      });

      return {
        traceId,
        tier: 1,
        sectorId: pack.id,
        reason: `Executed on Tier 1 sector "${pack.id}" (woken from ${wakeEvt.previousState})`,
        wakeStateBefore: wakeEvt.previousState,
        wakeLatencyMs: wakeEvt.wakeLatencyMs,
        escalatedFromTier1: false,
        confidence: rawConf,
        schemaValid: validation1.valid,
        responseMode: 'json',
        exportFormat,
        rawText: tier1Res.content,
        output: finalOut,
        extractedSpans: extractedSpans.length > 0 ? extractedSpans : undefined,
        citations,
        kbHits,
        telemetry: tier1Res.telemetry,
      };
    }

    // TIER 2: Compact Local Orchestrator Escalation (still 100% air-gapped)
    const escalationReason = !validation1.valid
      ? `Tier 1 schema failure (${validation1.reason})`
      : `Tier 1 confidence ${rawConf} < threshold ${threshold}`;

    const kbContextBlock =
      kbHits.length > 0
        ? `\n\nVerified local Mini-KB context:\n${kbHits.map((h) => `${h.citation} (${h.heading}): ${h.content}`).join('\n\n')}`
        : '';

    const tier2Messages: ChatMessage[] = [
      {
        role: 'system',
        content: `${pack.systemPrompt}\n\n[Tier 2 Local Orchestrator Audit] Review and resolve the Tier 1 draft with strict JSON compliance.`,
      },
      {
        role: 'user',
        content: `Original request:\n${input.text}${kbContextBlock}\n\nTier 1 draft (${escalationReason}):\n${tier1Res.content}`,
      },
    ];

    const tier2Res = await this.tier2Provider!.generate({
      messages: tier2Messages,
      jsonSchema: pack.outputSchema,
      temperature: 0.1,
      maxTokens: 512,
    });

    const parsed2 = parseJsonSafe(tier2Res.content);
    const validation2 = parsed2.ok
      ? validateAgainstSchema(parsed2.value, pack.outputSchema)
      : { valid: false, reason: 'Invalid JSON syntax from Tier 2' };
    const conf2 =
      parsed2.ok && typeof parsed2.value?.confidence === 'number'
        ? parsed2.value.confidence
        : validation2.valid
          ? 0.92
          : 0.0;
    const finalOut2 = parsed2.value ?? { raw: tier2Res.content };

    this.traceStore?.recordTrace({
      traceId,
      sectorId: pack.id,
      tier: 2,
      systemPrompt: pack.systemPrompt,
      userPrompt: input.text,
      outputJson: finalOut2,
      confidence: conf2,
      approved: validation2.valid && conf2 >= threshold,
      localWh: tier2Res.telemetry.greenCompute.localWh,
      savedWh: tier2Res.telemetry.greenCompute.savedWh,
    });

    return {
      traceId,
      tier: 2,
      sectorId: pack.id,
      reason: `Escalated to Tier 2 Local Orchestrator: ${escalationReason}`,
      wakeStateBefore: wakeEvt.previousState,
      wakeLatencyMs: wakeEvt.wakeLatencyMs,
      escalatedFromTier1: true,
      confidence: conf2,
      schemaValid: validation2.valid,
      responseMode: 'json',
      exportFormat,
      rawText: tier2Res.content,
      output: finalOut2,
      citations,
      kbHits,
      telemetry: tier2Res.telemetry,
    };
  }

  /**
   * Pure KB-grounded Markdown chat when no sectors exist yet (or user chats directly with the local SLM).
   */
  async pureChat(params: {
    text: string;
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  }): Promise<RoutingDecision> {
    const traceId = randomUUID().slice(0, 12);
    let kbHits: KbSearchHit[] = [];
    if (this.kb) {
      const sr = await this.kb.search(params.text, { topK: 4 });
      kbHits = sr.hits;
    }
    const citations = kbHits.map((h) => h.citation);
    const messages: ChatMessage[] = [
      {
        role: 'system',
        content: [
          'You are the local assistant inside slm-mesh Studio (100% offline, local-first micro-agent workbench).',
          'Never invent cloud SaaS steps like Slack or Microsoft Teams unless the user explicitly asks for them.',
          'Your real capabilities inside slm-mesh are:',
          '1. Answer questions in clean Markdown grounded in the user\'s local Knowledge Base (cite chunks as [source#chunk]).',
          '2. Render rich visual cards, dashboards, or tables inside a fenced ```html block (sandboxed preview).',
          '3. Design and create local micro-agent teams directly in the left sidebar whenever the user asks to create/build agents (they can ask naturally or click "✨ Arquitecto").',
          '4. Route tasks across sparse Wake-on-Skill agents (Hot / Warm / Deep-Cold 0 MB), govern MCP tools via the CISO Firewall, and curate traces for offline LoRA training.',
          'Always respond concisely in the same language as the user.',
        ].join('\n'),
      },
      ...(params.history ?? []).slice(-6),
    ];

    const userContent =
      kbHits.length > 0
        ? `Contexto verificado (KB local):\n${kbHits.map((h) => `${h.citation} (${h.heading}): ${h.content}`).join('\n\n')}\n\nUsuario:\n${params.text}`
        : params.text;
    messages.push({ role: 'user', content: userContent });

    const res = await this.tier1Provider.generate({
      messages,
      temperature: 0.3,
      maxTokens: 768,
    });
    const out = { markdown: res.content };
    this.traceStore?.recordTrace({
      traceId,
      sectorId: '_pure_chat',
      tier: 1,
      systemPrompt: messages[0].content,
      userPrompt: params.text,
      outputJson: out,
      confidence: 0.9,
      approved: false,
      localWh: res.telemetry.greenCompute.localWh,
      savedWh: res.telemetry.greenCompute.savedWh,
    });

    return {
      traceId,
      tier: 1,
      sectorId: '_pure_chat',
      reason: 'Pure local Markdown chat (0 sectors required)',
      wakeStateBefore: 'unwoken',
      wakeLatencyMs: 0,
      escalatedFromTier1: false,
      confidence: 0.9,
      schemaValid: true,
      responseMode: 'markdown',
      exportFormat: 'markdown',
      rawText: res.content,
      output: out,
      citations,
      kbHits,
      telemetry: res.telemetry,
    };
  }

  /**
   * Declarative multi-sector workflow orchestrator with strict `maxHops` loop protection
   * and shared SQLite state persistence.
   */
  async runPipeline(
    steps: PipelineStepSpec[],
    initialState: Record<string, unknown> = {},
  ): Promise<PipelineRunResult> {
    if (steps.length > this.maxHops) {
      throw new Error(
        `Pipeline requested ${steps.length} hops, exceeding configured maxHops budget (${this.maxHops})`,
      );
    }

    const runId = `run-${randomUUID().slice(0, 8)}`;
    const sharedState: Record<string, unknown> = { ...initialState };
    for (const [k, v] of Object.entries(sharedState)) {
      this.traceStore?.setRunState(runId, k, v);
    }

    const decisions: RoutingDecision[] = [];
    let totalLocalWh = 0;
    let totalSavedWh = 0;

    for (const step of steps) {
      const input = step.buildInput(sharedState);
      const decision = await this.dispatch({ ...input, forceSectorId: step.sectorId });
      decisions.push(decision);
      sharedState[step.saveAs] = decision.output;
      this.traceStore?.setRunState(runId, step.saveAs, decision.output);
      totalLocalWh += decision.telemetry.greenCompute.localWh;
      totalSavedWh += decision.telemetry.greenCompute.savedWh;
    }

    return {
      runId,
      hopsExecuted: decisions.length,
      decisions,
      sharedState,
      totalLocalWh: Number(totalLocalWh.toFixed(6)),
      totalSavedWh: Number(totalSavedWh.toFixed(6)),
    };
  }
}
