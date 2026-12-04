export type MessageRole = 'system' | 'user' | 'assistant';

export interface ChatMessage {
  role: MessageRole;
  content: string;
}

export interface JsonSchemaDefinition {
  type: 'object';
  properties: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean;
}

export interface InferenceRequest {
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  stop?: string[];
  /** Optional JSON Schema enforced natively via GBNF grammar (embedded) or response_format */
  jsonSchema?: JsonSchemaDefinition;
  /** Optional Colibri / reasoning-model control */
  reasoningEffort?: 'none' | 'low' | 'medium' | 'high';
  /** Optional local LoRA adapter (.gguf) to hot-swap on llama-server via /lora-adapters */
  loraPath?: string;
  loraScale?: number;
  timeoutMs?: number;
}

export interface GreenComputeEstimate {
  /** Estimated local Watt-hours consumed by this inference call */
  localWh: number;
  /** Conservative baseline Watt-hours for an equivalent frontier cloud cluster call (incl. PUE/cooling) */
  frontierCloudWh: number;
  /** Estimated Watt-hours avoided */
  savedWh: number;
  /** Percentage of energy saved vs. frontier cloud cluster */
  energySavedPct: number;
  /** Assumed local device power draw in Watts during active decode */
  assumedLocalWatts: number;
}

export interface InferenceTelemetry {
  provider: string;
  model: string;
  ttftMs: number;
  totalMs: number;
  promptTokensEst: number;
  completionTokensEst: number;
  tokensPerSec: number;
  grammarConstrained: boolean;
  loraApplied?: string;
  greenCompute: GreenComputeEstimate;
}

export interface InferenceResult {
  content: string;
  telemetry: InferenceTelemetry;
}

export interface StreamChunk {
  delta: string;
  done: boolean;
  result?: InferenceResult;
}

export interface InferenceProvider {
  readonly name: string;
  readonly model: string;
  generate(req: InferenceRequest): Promise<InferenceResult>;
  stream(req: InferenceRequest): AsyncGenerator<StreamChunk, InferenceResult, void>;
  healthCheck(): Promise<{ ok: boolean; detail: string }>;
}
