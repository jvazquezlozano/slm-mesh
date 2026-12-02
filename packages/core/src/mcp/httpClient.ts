import type { McpToolCallResponse, McpToolDefinition, McpTransportClient } from './types.ts';

export interface StreamableHttpMcpClientOptions {
  serverId: string;
  endpointUrl: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  burstTtlMs?: number;
}

/**
 * Zero-dependency native `fetch` MCP Streamable HTTP client (JSON-RPC 2.0):
 * - Supports both `application/json` and `text/event-stream` (SSE) MCP server responses.
 * - Propagates `Mcp-Session-Id` headers across calls and enforces request timeouts.
 */
export class StreamableHttpMcpClient implements McpTransportClient {
  readonly serverId: string;
  private readonly endpointUrl: string;
  private readonly headers: Record<string, string>;
  private readonly timeoutMs: number;
  private readonly burstTtlMs: number;

  private sessionId: string | null = null;
  private initialized = false;
  private lastUsedAt: number | null = null;
  private nextId = 1;

  constructor(options: StreamableHttpMcpClientOptions) {
    this.serverId = options.serverId;
    this.endpointUrl = options.endpointUrl;
    this.headers = options.headers ?? {};
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.burstTtlMs = options.burstTtlMs ?? 90_000;
  }

  isWarm(): boolean {
    return this.initialized;
  }

  getSessionId(): string | null {
    return this.sessionId;
  }

  private async rpc(method: string, params: Record<string, unknown>): Promise<unknown> {
    const id = this.nextId++;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const reqHeaders: Record<string, string> = {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...this.headers,
      };
      if (this.sessionId) {
        reqHeaders['mcp-session-id'] = this.sessionId;
      }

      const res = await fetch(this.endpointUrl, {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
        signal: controller.signal,
      });

      const returnedSession = res.headers.get('mcp-session-id');
      if (returnedSession) this.sessionId = returnedSession;

      if (!res.ok) {
        const errBody = await res.text();
        throw new Error(`MCP HTTP ${res.status} on "${this.serverId}.${method}": ${errBody.slice(0, 200)}`);
      }

      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
      let payload: { result?: unknown; error?: { code?: number; message?: string } } | undefined;

      if (contentType.includes('text/event-stream')) {
        const text = await res.text();
        for (const line of text.split(/\r?\n/)) {
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (!data || data === '[DONE]') continue;
          try {
            const parsed = JSON.parse(data) as { id?: number; result?: unknown; error?: { code?: number; message?: string } };
            if (parsed.id === id || parsed.result !== undefined || parsed.error !== undefined) {
              payload = parsed;
            }
          } catch {
            // Skip non-JSON SSE heartbeat lines
          }
        }
      } else {
        payload = (await res.json()) as { result?: unknown; error?: { code?: number; message?: string } };
      }

      if (!payload) {
        throw new Error(`MCP HTTP server "${this.serverId}" returned empty JSON-RPC payload`);
      }
      if (payload.error) {
        throw new Error(`MCP HTTP error (${payload.error.code ?? -1}): ${payload.error.message ?? 'Unknown error'}`);
      }
      return payload.result;
    } finally {
      clearTimeout(timer);
    }
  }

  private async ensureInitialized(): Promise<void> {
    if (this.initialized) {
      this.lastUsedAt = Date.now();
      return;
    }
    await this.rpc('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'slm-mesh', version: '0.1.0' },
    });
    this.initialized = true;
    this.lastUsedAt = Date.now();
  }

  async listTools(): Promise<McpToolDefinition[]> {
    await this.ensureInitialized();
    const res = (await this.rpc('tools/list', {})) as { tools?: McpToolDefinition[] };
    this.lastUsedAt = Date.now();
    return res?.tools ?? [];
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpToolCallResponse> {
    await this.ensureInitialized();
    const res = (await this.rpc('tools/call', { name, arguments: args })) as McpToolCallResponse;
    this.lastUsedAt = Date.now();
    return res;
  }

  sweepIdle(now = Date.now()): boolean {
    if (!this.initialized || this.lastUsedAt === null) return false;
    if (now - this.lastUsedAt >= this.burstTtlMs) {
      this.initialized = false;
      this.sessionId = null;
      this.lastUsedAt = null;
      return true;
    }
    return false;
  }

  async close(): Promise<void> {
    this.initialized = false;
    this.sessionId = null;
    this.lastUsedAt = null;
  }
}
