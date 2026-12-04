import type { InferenceProvider, InferenceRequest, InferenceResult, StreamChunk } from './types.ts';
import { buildTelemetry, estimateMessagesTokens, estimateTokens } from './telemetry.ts';

export interface MockProviderOptions {
  model?: string;
  chunkDelayMs?: number;
  responder?: (req: InferenceRequest) => string;
}

/**
 * Deterministic zero-weight provider for CI, golden tests, and instant offline dry-runs.
 * Honors jsonSchema requests by returning strictly valid JSON matching requested required keys.
 */
export class MockSlmProvider implements InferenceProvider {
  readonly name = 'mock-slm';
  readonly model: string;
  private readonly chunkDelayMs: number;
  private readonly responder?: (req: InferenceRequest) => string;

  constructor(options?: MockProviderOptions) {
    this.model = options?.model ?? 'mock-slm-3b-q4';
    this.chunkDelayMs = options?.chunkDelayMs ?? 4;
    this.responder = options?.responder;
  }

  private buildResponseText(req: InferenceRequest): string {
    if (this.responder) return this.responder(req);
    const lastUser = [...req.messages].reverse().find((m) => m.role === 'user')?.content ?? '';
    if (req.jsonSchema) {
      const obj: Record<string, unknown> = {};
      for (const [key, spec] of Object.entries(req.jsonSchema.properties)) {
        const t = (spec as { type?: string })?.type;
        if (t === 'number' || t === 'integer') obj[key] = 1;
        else if (t === 'boolean') obj[key] = true;
        else if (t === 'array') obj[key] = ['item-1'];
        else obj[key] = `ok:${key}`;
      }
      return JSON.stringify(obj);
    }
    return (
      `### ⚠️ Modo Mock activo (sin modelo local conectado)\n\n` +
      `Recibí tu mensaje: *"${lastUser.slice(0, 140)}"*\n\n` +
      `Para recibir respuestas reales en Markdown, haz clic en **🔌 Autodetectar servidor local** (o abre **Runtime** y elige \`openai-compat\` en \`http://127.0.0.1:8080\`).`
    );
  }

  async *stream(req: InferenceRequest): AsyncGenerator<StreamChunk, InferenceResult, void> {
    const t0 = performance.now();
    const fullText = this.buildResponseText(req);
    const pieces = fullText.match(/.{1,14}/gs) ?? [fullText];

    let ttftMs = 0;
    for (let i = 0; i < pieces.length; i++) {
      if (this.chunkDelayMs > 0) {
        await new Promise((r) => setTimeout(r, this.chunkDelayMs));
      }
      if (i === 0) ttftMs = performance.now() - t0;
      yield { delta: pieces[i], done: false };
    }

    const totalMs = Math.max(1, performance.now() - t0);
    const result: InferenceResult = {
      content: fullText,
      telemetry: buildTelemetry({
        provider: this.name,
        model: this.model,
        ttftMs,
        totalMs,
        promptTokensEst: estimateMessagesTokens(req.messages),
        completionTokensEst: estimateTokens(fullText),
        grammarConstrained: Boolean(req.jsonSchema),
      }),
    };
    yield { delta: '', done: true, result };
    return result;
  }

  async generate(req: InferenceRequest): Promise<InferenceResult> {
    let finalRes: InferenceResult | undefined;
    for await (const chunk of this.stream(req)) {
      if (chunk.done && chunk.result) finalRes = chunk.result;
    }
    if (!finalRes) throw new Error('MockSlmProvider stream ended without result');
    return finalRes;
  }

  async healthCheck(): Promise<{ ok: boolean; detail: string }> {
    return { ok: true, detail: `Mock provider ready (${this.model})` };
  }
}
