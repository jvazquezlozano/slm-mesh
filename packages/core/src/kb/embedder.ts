import os from 'node:os';
import path from 'node:path';
import type { EmbeddingProvider } from './types.ts';
import { foldDiacritics } from './chunker.ts';
import { l2Normalize } from './vectors.ts';

function fnv1a32(str: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Zero-download, deterministic multilingual feature-hashing embedder (384 dims, L2-normalized).
 * Combines normalized words + character 3-grams so Spanish/English morphological variants
 * (e.g. "facturación" / "factura" / "facturas") share strong cosine proximity in offline CI & demos.
 */
export class DeterministicHashEmbedder implements EmbeddingProvider {
  readonly id: string;
  readonly dimensions: number;

  constructor(options?: { id?: string; dimensions?: number }) {
    this.dimensions = options?.dimensions ?? 384;
    this.id = options?.id ?? `hash-ngram-v1-${this.dimensions}`;
  }

  private encode(text: string): Float32Array {
    const vec = new Float32Array(this.dimensions);
    const norm = foldDiacritics(text.toLowerCase())
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .trim();
    if (!norm) return vec;

    const words = norm.split(/\s+/).filter((w) => w.length >= 2);
    for (const word of words) {
      const idx = fnv1a32(`w:${word}`) % this.dimensions;
      const sign = (fnv1a32(`s:${word}`) & 1) === 0 ? 1 : -1;
      vec[idx] += sign * 2.2;

      const padded = `^${word}$`;
      for (let i = 0; i <= padded.length - 3; i++) {
        const tri = padded.slice(i, i + 3);
        const tIdx = fnv1a32(`g:${tri}`) % this.dimensions;
        const tSign = (fnv1a32(`gs:${tri}`) & 1) === 0 ? 1 : -1;
        vec[tIdx] += tSign * 0.7;
      }
    }
    return l2Normalize(vec);
  }

  async embedPassage(text: string): Promise<Float32Array> {
    return this.encode(text);
  }

  async embedQuery(text: string): Promise<Float32Array> {
    return this.encode(text);
  }
}

export interface OnnxInt8EmbedderOptions {
  modelId?: string;
  cacheDir?: string;
  localFilesOnly?: boolean;
}

/**
 * Part 2 of the Two-Part Zero-Bloat rule:
 * Single ~120 MB quantized ONNX int8 multilingual embedder (`Xenova/multilingual-e5-small`, 384d).
 * Lazily loads optional `@huggingface/transformers` only when explicitly instantiated.
 */
export class OnnxInt8Embedder implements EmbeddingProvider {
  readonly id: string;
  readonly dimensions = 384;
  private readonly modelId: string;
  private readonly cacheDir: string;
  private readonly localFilesOnly: boolean;
  private extractor: ((input: string, opts: Record<string, unknown>) => Promise<{ data: Float32Array }>) | null = null;

  constructor(options?: OnnxInt8EmbedderOptions) {
    this.modelId = options?.modelId ?? 'Xenova/multilingual-e5-small';
    this.id = `onnx-int8:${this.modelId}`;
    this.cacheDir = options?.cacheDir ?? path.join(os.homedir(), '.slm-mesh', 'models', 'embedder');
    this.localFilesOnly = options?.localFilesOnly ?? false;
  }

  private async ensureLoaded() {
    if (this.extractor) return this.extractor;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let transformers: any;
    try {
      const pkg = '@huggingface/transformers';
      transformers = await import(pkg);
    } catch {
      throw new Error(
        `OnnxInt8Embedder requires optional dependency "@huggingface/transformers".\n` +
          `Install once with: npm install @huggingface/transformers\n` +
          `Or use DeterministicHashEmbedder for zero-download air-gapped CI/demos.`,
      );
    }

    if (transformers.env) {
      transformers.env.cacheDir = this.cacheDir;
      transformers.env.allowRemoteModels = !this.localFilesOnly;
    }

    this.extractor = await transformers.pipeline('feature-extraction', this.modelId, {
      dtype: 'q8',
    });
    return this.extractor!;
  }

  private async runWithPrefix(prefix: 'passage: ' | 'query: ', text: string): Promise<Float32Array> {
    const ext = await this.ensureLoaded();
    const output = await ext(`${prefix}${text}`, { pooling: 'mean', normalize: true });
    return l2Normalize(new Float32Array(output.data));
  }

  async embedPassage(text: string): Promise<Float32Array> {
    return this.runWithPrefix('passage: ', text);
  }

  async embedQuery(text: string): Promise<Float32Array> {
    return this.runWithPrefix('query: ', text);
  }
}
