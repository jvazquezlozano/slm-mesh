import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { InferenceProvider, InferenceRequest, InferenceResult, StreamChunk } from './types.ts';
import { buildTelemetry, estimateMessagesTokens, estimateTokens } from './telemetry.ts';

export interface EmbeddedLlamaOptions {
  /** Absolute path to a local GGUF file (default directory: ~/.slm-mesh/models) */
  modelPath: string;
  contextSize?: number;
  gpuLayers?: number;
  assumedLocalWatts?: number;
}

export function getDefaultModelCacheDir(): string {
  return path.join(os.homedir(), '.slm-mesh', 'models');
}

/**
 * Embedded local SLM provider powered by `node-llama-cpp` (Metal / CUDA / Vulkan / CPU).
 * Loaded lazily so unit tests, CI, and CLI diagnostics work even before downloading a GGUF.
 * Compiles any requested `jsonSchema` into a native GBNF grammar for guaranteed valid JSON on 3B-4B models.
 */
export class EmbeddedLlamaProvider implements InferenceProvider {
  readonly name = 'embedded-node-llama-cpp';
  readonly model: string;
  private readonly modelPath: string;
  private readonly contextSize: number;
  private readonly gpuLayers?: number;
  private readonly assumedLocalWatts?: number;
  private llamaInstance: any = null;
  private loadedModel: any = null;

  constructor(options: EmbeddedLlamaOptions) {
    this.modelPath = options.modelPath;
    this.model = path.basename(options.modelPath);
    this.contextSize = options.contextSize ?? 4096;
    this.gpuLayers = options.gpuLayers;
    this.assumedLocalWatts = options.assumedLocalWatts;
  }

  private async ensureLoaded(): Promise<{ llama: any; model: any; LlamaChatSession: any }> {
    if (!fs.existsSync(this.modelPath)) {
      throw new Error(
        `GGUF model not found at "${this.modelPath}". Place a quantized 3B-4B GGUF inside "${getDefaultModelCacheDir()}" or run "slm-mesh doctor".`,
      );
    }

    let mod: any;
    try {
      mod = await import('node-llama-cpp');
    } catch {
      throw new Error(
        'Optional peer dependency "node-llama-cpp" is not installed yet. Install it with: npm install node-llama-cpp',
      );
    }

    if (!this.llamaInstance) {
      this.llamaInstance = await mod.getLlama();
      this.loadedModel = await this.llamaInstance.loadModel({
        modelPath: this.modelPath,
        ...(typeof this.gpuLayers === 'number' ? { gpuLayers: this.gpuLayers } : {}),
      });
    }
    return { llama: this.llamaInstance, model: this.loadedModel, LlamaChatSession: mod.LlamaChatSession };
  }

  async *stream(req: InferenceRequest): AsyncGenerator<StreamChunk, InferenceResult, void> {
    const t0 = performance.now();
    const { llama, model, LlamaChatSession } = await this.ensureLoaded();

    const context = await model.createContext({ contextSize: this.contextSize });
    try {
      const systemPrompt = req.messages.find((m) => m.role === 'system')?.content;
      const userPrompt = req.messages
        .filter((m) => m.role !== 'system')
        .map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${m.content}`)
        .join('\n\n');

      const session = new LlamaChatSession({
        contextSequence: context.getSequence(),
        systemPrompt,
      });

      const grammar = req.jsonSchema
        ? await llama.createGrammarForJsonSchema(req.jsonSchema)
        : undefined;

      const queue: string[] = [];
      let doneFlag = false;
      let errObj: unknown = null;
      let wake: (() => void) | null = null;
      let ttftMs = 0;

      const promptPromise = session
        .prompt(userPrompt, {
          temperature: req.temperature ?? 0.2,
          maxTokens: req.maxTokens ?? 1024,
          grammar,
          onTextChunk: (text: string) => {
            if (ttftMs === 0) ttftMs = performance.now() - t0;
            queue.push(text);
            wake?.();
          },
        })
        .then((full: string) => {
          doneFlag = true;
          wake?.();
          return full;
        })
        .catch((err: unknown) => {
          errObj = err;
          doneFlag = true;
          wake?.();
        });

      let content = '';
      while (!doneFlag || queue.length > 0) {
        if (queue.length === 0) {
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
          wake = null;
        }
        while (queue.length > 0) {
          const delta = queue.shift()!;
          content += delta;
          yield { delta, done: false };
        }
      }

      await promptPromise;
      if (errObj) throw errObj;

      const totalMs = Math.max(1, performance.now() - t0);
      const result: InferenceResult = {
        content,
        telemetry: buildTelemetry({
          provider: this.name,
          model: this.model,
          ttftMs: ttftMs || totalMs,
          totalMs,
          promptTokensEst: estimateMessagesTokens(req.messages),
          completionTokensEst: estimateTokens(content),
          grammarConstrained: Boolean(grammar),
          assumedLocalWatts: this.assumedLocalWatts,
        }),
      };
      yield { delta: '', done: true, result };
      return result;
    } finally {
      await context.dispose();
    }
  }

  async generate(req: InferenceRequest): Promise<InferenceResult> {
    let finalRes: InferenceResult | undefined;
    for await (const chunk of this.stream(req)) {
      if (chunk.done && chunk.result) finalRes = chunk.result;
    }
    if (!finalRes) throw new Error('EmbeddedLlamaProvider stream ended without result');
    return finalRes;
  }

  async healthCheck(): Promise<{ ok: boolean; detail: string }> {
    if (!fs.existsSync(this.modelPath)) {
      return { ok: false, detail: `GGUF not found at ${this.modelPath}` };
    }
    try {
      await import('node-llama-cpp');
      return { ok: true, detail: `Embedded GGUF ready (${this.model})` };
    } catch {
      return { ok: false, detail: 'GGUF present, but "node-llama-cpp" is not installed yet' };
    }
  }
}
