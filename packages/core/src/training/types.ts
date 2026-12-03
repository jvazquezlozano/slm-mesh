import type { SymbolicRuleSpec } from '../mesh/tier05Extractor.ts';

export type TraceOrigin = 'runtime' | 'teacher-synth' | 'augmented' | 'human-golden';

export type AugmentationAxis =
  | 'noisy-real-world'
  | 'boundary-low-confidence'
  | 'adversarial-injection'
  | 'onnx-contrastive';

export type TrainingTargetBackend =
  | 'mlx-lm'
  | 'unsloth-cuda'
  | 'openvino-int4'
  | 'onnx-mnr-embedder';

export interface HitlTraceRecord {
  traceId: string;
  sectorId: string;
  tier: number;
  origin: TraceOrigin;
  systemPrompt: string;
  userPrompt: string;
  outputJson: Record<string, unknown>;
  confidence: number;
  approved: boolean;
  feedbackNote: string;
  localWh: number;
  savedWh: number;
  createdAt: string;
}

export interface OnnxContrastivePair {
  query: string;
  positivePassage: string;
  hardNegativePassage: string;
  source: string;
}

export interface TeacherSynthesisResult {
  sectorId: string;
  teacherModel: string;
  attempted: number;
  accepted: number;
  rejectedInvalidSchema: number;
  createdTraceIds: string[];
  onnxContrastivePairs: OnnxContrastivePair[];
}

export interface SkillFeedbackProposal {
  sectorId: string;
  traceId: string;
  humanFeedback: string;
  suggestedPrincipleAddition: string;
  proposedSystemPrompt: string;
  goldenCase: {
    user: string;
    expectedJson: Record<string, unknown>;
  };
}

export interface TrainingBundleOptions {
  targetBackend: TrainingTargetBackend;
  baseModel: string;
  rank?: number;
  alpha?: number;
  epochs?: number;
  learningRate?: number;
  minConfidence?: number;
  onlyApproved?: boolean;
  validRatio?: number;
  onnxPairs?: OnnxContrastivePair[];
}

export interface TrainingBundleResult {
  runId: string;
  sectorId: string;
  targetBackend: TrainingTargetBackend;
  bundleDir: string;
  trainFile: string;
  validFile: string;
  scriptFile: string;
  configFile: string;
  onnxPairsFile?: string;
  totalCandidates: number;
  deduplicatedCount: number;
  schemaRejectedCount: number;
  trainCount: number;
  validCount: number;
  warnings: string[];
}

export interface AbEvalCase {
  input: string;
  expectedFields: Record<string, unknown>;
}

export interface AbEvalMetrics {
  model: string;
  totalCases: number;
  schemaValidPct: number;
  fieldAccuracyPct: number;
  avgLatencyMs: number;
  avgLocalWh: number;
}

export interface AbBenchmarkGateResult {
  sectorId: string;
  base: AbEvalMetrics;
  candidate: AbEvalMetrics;
  deltaSchemaValidPct: number;
  deltaFieldAccuracyPct: number;
  recommendedPromote: boolean;
  verdictReason: string;
}

export interface SymbolicGraduationCandidate {
  sectorId: string;
  supportCount: number;
  consistencyPct: number;
  proposedRule: SymbolicRuleSpec;
  rationale: string;
}
