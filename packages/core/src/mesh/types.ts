import type { InferenceTelemetry, JsonSchema } from '../runtime/types.ts';
import type { KbSearchHit } from '../kb/types.ts';
import type {
  ExtractedSpan,
  PatternEntitySpec,
  SinglePassExtractor,
  SymbolicRuleSpec,
} from './tier05Extractor.ts';

export type SectorSleepState = 'hot' | 'warm-sleep' | 'deep-cold';
export type AgentResponseMode = 'json' | 'markdown';
export type AgentExportFormat = 'none' | 'markdown' | 'json' | 'csv' | 'html';

export interface Tier0MatchResult {
  matched: boolean;
  output?: Record<string, unknown>;
  reason?: string;
}

export interface Tier0Rule {
  id: string;
  description: string;
  evaluate: (input: DispatchInput) => Tier0MatchResult;
}

export interface GoldenExample {
  user: string;
  assistantJson: Record<string, unknown>;
}

export interface MicroAgentPack {
  id: string;
  role: string;
  systemPrompt: string;
  /** Keywords or regex patterns used by the Cognitive Load Balancer to route events to this sector. */
  triggers: Array<string | RegExp>;
  /** Optional Tier 0 deterministic rules checked BEFORE waking the SLM. */
  tier0Rules?: Tier0Rule[];
  /** Optional Tier 0.5 single-pass pointer-slicing extractors (0% digit drift). */
  tier05Extractor?: SinglePassExtractor;
  tier05Patterns?: PatternEntitySpec[];
  /** Graduated auditable symbolic rules evaluated over Tier 0.5 spans BEFORE waking Tier 1. */
  symbolicRules?: SymbolicRuleSpec[];
  /** Optional sourcePrefix scoping this micro-agent's Mini-KB (least-privilege isolation). */
  kbSourcePrefix?: string;
  kbTopK?: number;
  /** Golden few-shot examples baked into the sector's KV-cache prefix snapshot. */
  examples?: GoldenExample[];
  /** Output contract mode: strict GBNF 'json' (default) or conversational 'markdown' (supports sandboxed HTML blocks). */
  responseMode?: AgentResponseMode;
  /** Optional description of expected input format (e.g. 'brief-markdown', 'csv-table', 'free-text', 'json-payload'). */
  inputFormatHint?: string;
  /** Optional export power exposed in the Workbench UI only when the agent produces exportable artifacts. */
  exportFormat?: AgentExportFormat;
  /** Strict JSON schema enforced via GBNF grammar on local SLMs (used when responseMode is 'json'). */
  outputSchema: JsonSchema;
  /** Explicit allowlist of MCP tools (enforced by Bolt 4 RBAC Tool Firewall). */
  allowedTools?: string[];
  /** Optional local LoRA adapter path (15-40 MB overlay hot-swapped in ~30-80 ms). */
  loraPath?: string;
  /** Optional pre-compiled disk KV-cache prefix snapshot (.kv) path. */
  kvSnapshotPath?: string;
  /** Minimum confidence score before escalating to Tier 2 Local Orchestrator (default 0.85). */
  confidenceThreshold?: number;
  /** Idle duration (ms) before cooling from hot -> warm-sleep (default 60_000). */
  warmTtlMs?: number;
  /** Idle duration (ms) before cooling from warm-sleep -> deep-cold (default 900_000). */
  coldTtlMs?: number;
}

export interface SectorRuntimeState {
  id: string;
  state: SectorSleepState;
  lastUsedAt: number | null;
  wakeCount: number;
  lastWakeMs: number;
  kvSnapshotRestored: boolean;
  loraLoaded: boolean;
  estimatedRamMb: number;
}

export interface DispatchInput {
  text: string;
  metadata?: Record<string, unknown>;
  forceSectorId?: string;
}

export interface RoutingDecision {
  traceId: string;
  tier: 0 | 0.5 | 1 | 2;
  sectorId: string;
  reason: string;
  wakeStateBefore: SectorSleepState | 'unwoken';
  wakeLatencyMs: number;
  escalatedFromTier1: boolean;
  confidence: number;
  schemaValid: boolean;
  responseMode?: AgentResponseMode;
  exportFormat?: AgentExportFormat;
  rawText?: string;
  output: Record<string, unknown>;
  extractedSpans?: ExtractedSpan[];
  citations: string[];
  kbHits: KbSearchHit[];
  telemetry: InferenceTelemetry;
}

export interface PipelineStepSpec {
  sectorId: string;
  buildInput: (state: Record<string, unknown>) => DispatchInput;
  saveAs: string;
}

export interface PipelineRunResult {
  runId: string;
  hopsExecuted: number;
  decisions: RoutingDecision[];
  sharedState: Record<string, unknown>;
  totalLocalWh: number;
  totalSavedWh: number;
}

export interface LoraExportRecord {
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  metadata: {
    traceId: string;
    sectorId: string;
    tier: number;
    confidence: number;
  };
}
