export interface EmbeddingProvider {
  readonly id: string;
  readonly dimensions: number;
  embedPassage(text: string): Promise<Float32Array>;
  embedQuery(text: string): Promise<Float32Array>;
}

export interface ChunkingOptions {
  maxChars?: number;
  overlapChars?: number;
}

export interface DocumentChunk {
  index: number;
  heading: string;
  content: string;
  sha256: string;
}

export interface KbIngestResult {
  source: string;
  status: 'ingested' | 'updated' | 'skipped';
  chunksWritten: number;
  sha256: string;
}

export interface KbDirectoryIngestSummary {
  filesScanned: number;
  ingested: number;
  updated: number;
  skipped: number;
  totalChunksWritten: number;
  elapsedMs: number;
}

export interface KbSearchOptions {
  topK?: number;
  lexicalWeight?: number;
  vectorWeight?: number;
  rrfK?: number;
  sourcePrefix?: string;
}

export interface KbSearchHit {
  chunkId: number;
  source: string;
  chunkIndex: number;
  citation: string;
  heading: string;
  content: string;
  rrfScore: number;
  lexicalRank: number | null;
  vectorRank: number | null;
  vectorScore: number;
}

export interface KbSearchResponse {
  query: string;
  embedderId: string;
  latencyMs: number;
  totalChunksScanned: number;
  hits: KbSearchHit[];
}

export interface KbEvalCase {
  query: string;
  expectedSources: string[];
  note?: string;
}

export interface KbEvalCaseResult {
  query: string;
  expectedSources: string[];
  retrievedSources: string[];
  hitAt1: boolean;
  recallAtK: number;
  reciprocalRank: number;
  latencyMs: number;
}

export interface KbEvalReport {
  topK: number;
  totalCases: number;
  hitRateAt1: number;
  recallAtK: number;
  mrr: number;
  avgLatencyMs: number;
  cases: KbEvalCaseResult[];
}

export interface KbStats {
  dbPath: string;
  embedderId: string;
  dimensions: number;
  quantization: string;
  documentCount: number;
  chunkCount: number;
}
