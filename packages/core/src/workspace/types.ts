import type { JsonSchema } from '../runtime/types.ts';
import type { AgentExportFormat, AgentResponseMode, GoldenExample } from '../mesh/types.ts';
import type { PatternEntitySpec, SymbolicRuleSpec } from '../mesh/tier05Extractor.ts';

export interface ProviderEndpointConfig {
  mode: 'mock' | 'embedded-llama' | 'openai-compat';
  model: string;
  modelPath?: string;
  baseUrl?: string;
  apiKey?: string;
  temperature?: number;
  maxTokens?: number;
  contextSize?: number;
  gpuLayers?: number;
  assumedLocalWatts?: number;
}

export interface KbWorkspaceConfig {
  embedder: 'hash-ngram' | 'onnx-int8';
  onnxModelId?: string;
  maxChars: number;
  overlapChars: number;
  lexicalWeight: number;
  vectorWeight: number;
  rrfK: number;
}

export interface SerializableTier0Rule {
  id: string;
  description: string;
  pattern: string;
  flags?: string;
  output: Record<string, unknown>;
}

export interface SerializableSectorConfig {
  id: string;
  role: string;
  systemPrompt: string;
  triggers: string[];
  tier0Rules?: SerializableTier0Rule[];
  tier05Patterns?: PatternEntitySpec[];
  symbolicRules?: SymbolicRuleSpec[];
  kbSourcePrefix?: string;
  kbTopK?: number;
  examples?: GoldenExample[];
  responseMode?: AgentResponseMode;
  inputFormatHint?: string;
  exportFormat?: AgentExportFormat;
  outputSchema: JsonSchema;
  allowedTools?: string[];
  loraPath?: string;
  kvSnapshotPath?: string;
  confidenceThreshold?: number;
  warmTtlMs?: number;
  coldTtlMs?: number;
}

export interface PipelineStepConfig {
  sectorId: string;
  saveAs: string;
  inputTemplate: string;
}

export interface PipelineConfig {
  id: string;
  description: string;
  steps: PipelineStepConfig[];
}

export interface McpServerConfigEntry {
  id: string;
  transport: 'stdio' | 'http';
  command?: string;
  args?: string[];
  endpointUrl?: string;
  headers?: Record<string, string>;
  burstTtlMs?: number;
}

export interface WorkspaceSecurityConfig {
  airGapped: boolean;
  redactSecretsInLogs: boolean;
  maxHops: number;
  allowPrivateNetwork: boolean;
}

export interface WorkspaceConfig {
  version: 2;
  name: string;
  description?: string;
  runtime: {
    tier1: ProviderEndpointConfig;
    tier2?: ProviderEndpointConfig;
    teacher?: ProviderEndpointConfig;
  };
  kb: KbWorkspaceConfig;
  sectors: SerializableSectorConfig[];
  pipelines: PipelineConfig[];
  mcpServers: McpServerConfigEntry[];
  security: WorkspaceSecurityConfig;
}
