/**
 * Pure-TypeScript vector utilities for air-gapped SQLite storage:
 * - L2 normalization
 * - Symmetric Float32 -> Int8 quantization (4x smaller BLOBs, >0.99 cosine fidelity)
 * - Fast Int8 dot-product cosine similarity
 * - Reciprocal Rank Fusion (RRF) for hybrid BM25 + dense retrieval
 */

export function l2Normalize(vec: Float32Array): Float32Array {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq);
  const out = new Float32Array(vec.length);
  if (norm === 0) return out;
  const inv = 1 / norm;
  for (let i = 0; i < vec.length; i++) {
    out[i] = vec[i] * inv;
  }
  return out;
}

export interface QuantizedInt8Vector {
  quantized: Int8Array;
  scale: number;
}

export function quantizeToInt8(vec: Float32Array): QuantizedInt8Vector {
  const unit = l2Normalize(vec);
  let maxAbs = 0;
  for (let i = 0; i < unit.length; i++) {
    const a = Math.abs(unit[i]);
    if (a > maxAbs) maxAbs = a;
  }
  const quantized = new Int8Array(unit.length);
  if (maxAbs === 0) {
    return { quantized, scale: 1 };
  }
  const scale = maxAbs / 127;
  const invScale = 127 / maxAbs;
  for (let i = 0; i < unit.length; i++) {
    const q = Math.round(unit[i] * invScale);
    quantized[i] = q > 127 ? 127 : q < -127 ? -127 : q;
  }
  return { quantized, scale };
}

export function cosineSimilarityInt8(
  a: Int8Array,
  scaleA: number,
  b: Int8Array,
  scaleB: number,
): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
  }
  return dot * scaleA * scaleB;
}

export function cosineSimilarityFloat32(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export function fuseReciprocalRank(params: {
  lexicalRanks: Map<number, number>;
  vectorRanks: Map<number, number>;
  k?: number;
  lexicalWeight?: number;
  vectorWeight?: number;
}): Map<number, number> {
  const k = params.k ?? 60;
  const wLex = params.lexicalWeight ?? 1.0;
  const wVec = params.vectorWeight ?? 1.0;
  const scores = new Map<number, number>();

  for (const [id, rank] of params.lexicalRanks.entries()) {
    scores.set(id, (scores.get(id) ?? 0) + wLex / (k + rank));
  }
  for (const [id, rank] of params.vectorRanks.entries()) {
    scores.set(id, (scores.get(id) ?? 0) + wVec / (k + rank));
  }
  return scores;
}
