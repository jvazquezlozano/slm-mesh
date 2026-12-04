import path from 'node:path';
import type { InferenceProvider, InferenceRequest, InferenceResult, StreamChunk } from './types.ts';
import { buildTelemetry, estimateMessagesTokens, estimateTokens } from './telemetry.ts';

export interface OpenAICompatOptions {
  baseUrl: string;
  model: string;
  apiKey?: string;
  providerName?: string;
  defaultTimeoutMs?: number;
  assumedLocalWatts?: number;
  /** Enables JustVugg/colibri leading stop-token guard for local MoE templates */
  colibriCompat?: boolean;
}

/**
 * Zero-dependency native fetch adapter for local OpenAI-compatible servers:
 * JustVugg/colibri (:8000), llama-server (:8080), Ollama (:11434/v1), or vLLM.
 */
export class OpenAICompatProvider implements InferenceProvider {
  readonly name: string;
  readonly model: string;
  private readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly defaultTimeoutMs: number;
  private readonly assumedLocalWatts?: number;
  private readonly colibriCompat: boolean;

  constructor(options: OpenAICompatOptions) {
    // Normalize both "http://host:port" and "http://host:port/v1" (e.g. Ollama / LM Studio)
    this.baseUrl = options.baseUrl.replace(/\/+$/, '').replace(/\/v1$/i, '');
    this.model = options.model;
    this.apiKey = options.apiKey;
    this.name = options.providerName ?? 'local-openai-compat';
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 120_000;
    this.assumedLocalWatts = options.assumedLocalWatts;
    this.colibriCompat = options.colibriCompat ?? false;
  }

  private buildBody(req: InferenceRequest, stream: boolean): Record<string, unknown> {
    const body: Record<string, unknown> = {
      model: this.model,
      messages: req.messages,
      stream,
      temperature: req.temperature ?? 0.2,
      max_tokens: req.maxTokens ?? 1024,
    };
    if (stream) body.stream_options = { include_usage: true };
    if (req.stop && req.stop.length > 0) body.stop = req.stop;
    if (req.reasoningEffort) body.reasoning_effort = req.reasoningEffort;
    if (this.colibriCompat) body.x_colibri_ignore_leading_stop = true;
    if (req.jsonSchema) {
      body.response_format = {
        type: 'json_schema',
        json_schema: {
          name: 'micro_agent_output',
          strict: true,
          schema: req.jsonSchema,
        },
      };
    }
    return body;
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.apiKey) h.Authorization = `Bearer ${this.apiKey}`;
    return h;
  }

  /**
   * Native `llama-server` LoRA hot-swap (`/lora-adapters`):
   * Activates ONLY the requested sector's LoRA (`scale > 0`) and zeroes sibling adapters (`scale = 0`).
   * Silently degrades on servers that do not expose `/lora-adapters` (e.g. Ollama / vLLM).
   */
  async syncLoraAdapter(loraPath?: string, loraScale = 1.0): Promise<string | undefined> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      const listResp = await fetch(`${this.baseUrl}/lora-adapters`, {
        headers: this.headers(),
        signal: controller.signal,
      });
      if (!listResp.ok) return undefined;
      const adapters = (await listResp.json()) as Array<{ id: number; path: string; scale?: number }>;
      if (!Array.isArray(adapters) || adapters.length === 0) return undefined;

      const wantedBase = loraPath ? path.basename(loraPath).toLowerCase() : null;
      let matchedAdapter: { id: number; path: string } | undefined;

      const updates = adapters.map((a) => {
        const isMatch =
          Boolean(loraPath) &&
          (a.path === loraPath || path.basename(a.path).toLowerCase() === wantedBase);
        if (isMatch) matchedAdapter = a;
        return { id: a.id, scale: isMatch ? loraScale : 0 };
      });

      const postResp = await fetch(`${this.baseUrl}/lora-adapters`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(updates),
        signal: controller.signal,
      });
      if (!postResp.ok) return undefined;
      return matchedAdapter ? path.basename(matchedAdapter.path) : undefined;
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }

  async *stream(req: InferenceRequest): AsyncGenerator<StreamChunk, InferenceResult, void> {
    const t0 = performance.now();
    const loraApplied =
      req.loraPath !== undefined ? await this.syncLoraAdapter(req.loraPath, req.loraScale ?? 1.0) : undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), req.timeoutMs ?? this.defaultTimeoutMs);

    try {
      const resp = await fetch(`${this.baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(this.buildBody(req, true)),
        signal: controller.signal,
      });

      if (!resp.ok || !resp.body) {
        const errText = await resp.text().catch(() => '');
        throw new Error(`Local server HTTP ${resp.status}: ${errText.slice(0, 300)}`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let content = '';
      let ttftMs = 0;
      let reportedPromptTokens: number | undefined;
      let reportedCompletionTokens: number | undefined;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;

          let parsed: {
            choices?: Array<{ delta?: { content?: string } }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number };
          };
          try {
            parsed = JSON.parse(payload);
          } catch {
            continue;
          }
          if (typeof parsed.usage?.prompt_tokens === 'number') {
            reportedPromptTokens = parsed.usage.prompt_tokens;
          }
          if (typeof parsed.usage?.completion_tokens === 'number') {
            reportedCompletionTokens = parsed.usage.completion_tokens;
          }
          const delta = parsed.choices?.[0]?.delta?.content ?? '';
          if (delta) {
            if (ttftMs === 0) ttftMs = performance.now() - t0;
            content += delta;
            yield { delta, done: false };
          }
        }
      }

      const totalMs = Math.max(1, performance.now() - t0);
      const telemetry = buildTelemetry({
        provider: this.name,
        model: this.model,
        ttftMs: ttftMs || totalMs,
        totalMs,
        promptTokensEst: reportedPromptTokens ?? estimateMessagesTokens(req.messages),
        completionTokensEst: reportedCompletionTokens ?? estimateTokens(content),
        grammarConstrained: Boolean(req.jsonSchema),
        assumedLocalWatts: this.assumedLocalWatts,
      });
      if (loraApplied) telemetry.loraApplied = loraApplied;
      const result: InferenceResult = {
        content,
        telemetry,
      };
      yield { delta: '', done: true, result };
      return result;
    } finally {
      clearTimeout(timer);
    }
  }

  async generate(req: InferenceRequest): Promise<InferenceResult> {
    let finalRes: InferenceResult | undefined;
    for await (const chunk of this.stream(req)) {
      if (chunk.done && chunk.result) finalRes = chunk.result;
    }
    if (!finalRes) throw new Error('OpenAICompatProvider stream ended without result');
    return finalRes;
  }

  async healthCheck(): Promise<{ ok: boolean; detail: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const resp = await fetch(`${this.baseUrl}/v1/models`, {
        headers: this.headers(),
        signal: controller.signal,
      });
      return {
        ok: resp.ok,
        detail: resp.ok
          ? `Connected to ${this.baseUrl} (${this.model})`
          : `Server responded HTTP ${resp.status}`,
      };
    } catch (err) {
      return { ok: false, detail: `Unreachable (${(err as Error).message})` };
    } finally {
      clearTimeout(timer);
    }
  }
}
