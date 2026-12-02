import type { ChatMessage, GreenComputeEstimate, InferenceTelemetry } from './types.ts';

/**
 * Conservative Spanish/multilingual BPE token estimator (~1.45 tokens per word + symbol overhead).
 * Used when a local engine does not return exact usage counters in streaming chunks.
 */
export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const words = trimmed.split(/\s+/).length;
  const diacritics = (trimmed.match(/[áéíóúüñÁÉÍÓÚÜÑ]/g) ?? []).length;
  const byWords = Math.ceil(words * 1.45 + diacritics * 0.35);
  const byChars = Math.ceil(trimmed.length / 3.8);
  return Math.max(1, byWords, byChars);
}

export function estimateMessagesTokens(messages: ChatMessage[]): number {
  return messages.reduce((acc, m) => acc + estimateTokens(m.content) + 4, 0);
}

/**
 * Transparent physics-based Green Compute energy comparison:
 * - Local SLM (3B-4B Q4 on 20W laptop/edge SoC): measured wall-clock seconds * localWatts / 3600.
 * - Frontier cloud baseline: conservative ~0.0028 Wh per output token (incl. GPU cluster + PUE ~1.25 + network)
 *   + ~0.00018 Wh per input token (prefill).
 */
export function estimateGreenCompute(params: {
  totalMs: number;
  promptTokens: number;
  completionTokens: number;
  assumedLocalWatts?: number;
}): GreenComputeEstimate {
  const assumedLocalWatts = params.assumedLocalWatts ?? 22;
  const hours = Math.max(params.totalMs, 1) / 3_600_000;
  const localWh = assumedLocalWatts * hours;

  const frontierCloudWh =
    params.completionTokens * 0.0028 + params.promptTokens * 0.00018;

  const savedWh = Math.max(0, frontierCloudWh - localWh);
  const energySavedPct =
    frontierCloudWh > 0 ? Math.max(0, Math.min(99.9, (savedWh / frontierCloudWh) * 100)) : 0;

  return {
    localWh: Number(localWh.toFixed(6)),
    frontierCloudWh: Number(frontierCloudWh.toFixed(6)),
    savedWh: Number(savedWh.toFixed(6)),
    energySavedPct: Number(energySavedPct.toFixed(1)),
    assumedLocalWatts,
  };
}

export function buildTelemetry(params: {
  provider: string;
  model: string;
  ttftMs: number;
  totalMs: number;
  promptTokensEst: number;
  completionTokensEst: number;
  grammarConstrained: boolean;
  assumedLocalWatts?: number;
}): InferenceTelemetry {
  const decodeSec = Math.max(params.totalMs / 1000, 0.001);
  const tokensPerSec = Number((params.completionTokensEst / decodeSec).toFixed(1));
  return {
    provider: params.provider,
    model: params.model,
    ttftMs: Math.round(params.ttftMs),
    totalMs: Math.round(params.totalMs),
    promptTokensEst: params.promptTokensEst,
    completionTokensEst: params.completionTokensEst,
    tokensPerSec,
    grammarConstrained: params.grammarConstrained,
    greenCompute: estimateGreenCompute({
      totalMs: params.totalMs,
      promptTokens: params.promptTokensEst,
      completionTokens: params.completionTokensEst,
      assumedLocalWatts: params.assumedLocalWatts,
    }),
  };
}
