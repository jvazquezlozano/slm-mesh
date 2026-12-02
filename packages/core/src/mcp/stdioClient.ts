import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import readline from 'node:readline';
import type { McpToolCallResponse, McpToolDefinition, McpTransportClient } from './types.ts';

export interface LazyStdioMcpClientOptions {
  serverId: string;
  command: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  timeoutMs?: number;
  /** Idle burst TTL before automatically terminating the child process (default 90_000 ms). */
  burstTtlMs?: number;
}

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * Native JSON-RPC 2.0 MCP client over `stdio` implementing Lazy Activation + Burst TTL:
 * - Spawns 0 child processes until an authorized tool call actually fires.
 * - Performs MCP `initialize` handshake once per warm window.
 * - Shuts down cleanly via `sweepIdle(now)` or `close()`.
 */
export class LazyStdioMcpClient implements McpTransportClient {
  readonly serverId: string;
  private readonly command: string;
  private readonly args: string[];
  private readonly cwd?: string;
  private readonly env?: Record<string, string>;
  private readonly timeoutMs: number;
  private readonly burstTtlMs: number;

  private proc: ChildProcessWithoutNullStreams | null = null;
  private rl: readline.Interface | null = null;
  private initialized = false;
  private lastUsedAt: number | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, PendingRpc>();

  constructor(options: LazyStdioMcpClientOptions) {
    this.serverId = options.serverId;
    this.command = options.command;
    this.args = options.args ?? [];
    this.cwd = options.cwd;
    this.env = options.env;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.burstTtlMs = options.burstTtlMs ?? 90_000;
  }

  isWarm(): boolean {
    return this.proc !== null && !this.proc.killed && this.initialized;
  }

  private async ensureStarted(): Promise<void> {
    if (this.proc && !this.proc.killed && this.initialized) {
      this.lastUsedAt = Date.now();
      return;
    }

    const child = spawn(this.command, this.args, {
      cwd: this.cwd,
      env: this.env ? { ...process.env, ...this.env } : process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.proc = child;
    this.initialized = false;

    const rl = readline.createInterface({ input: child.stdout });
    this.rl = rl;

    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let msg: { id?: number; result?: unknown; error?: { code?: number; message?: string } };
      try {
        msg = JSON.parse(trimmed);
      } catch {
        return;
      }
      if (typeof msg.id !== 'number') return;
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      this.pending.delete(msg.id);
      if (msg.error) {
        entry.reject(new Error(`MCP stdio error (${msg.error.code ?? -1}): ${msg.error.message ?? 'Unknown error'}`));
      } else {
        entry.resolve(msg.result);
      }
    });

    child.on('exit', (code) => {
      for (const [id, entry] of this.pending.entries()) {
        clearTimeout(entry.timer);
        entry.reject(new Error(`MCP stdio server "${this.serverId}" exited unexpectedly (code=${code})`));
        this.pending.delete(id);
      }
      this.proc = null;
      this.rl = null;
      this.initialized = false;
    });

    await this.rpc('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'slm-mesh', version: '0.1.0' },
    });
    this.notify('notifications/initialized', {});
    this.initialized = true;
    this.lastUsedAt = Date.now();
  }

  private notify(method: string, params: Record<string, unknown>): void {
    if (!this.proc || this.proc.killed) return;
    this.proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  }

  private rpc(method: string, params: Record<string, unknown>): Promise<unknown> {
    if (!this.proc || this.proc.killed) {
      return Promise.reject(new Error(`MCP stdio server "${this.serverId}" is not running`));
    }
    const id = this.nextId++;
    const payload = `${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP stdio timeout after ${this.timeoutMs}ms on "${this.serverId}.${method}"`));
      }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.proc!.stdin.write(payload);
    });
  }

  async listTools(): Promise<McpToolDefinition[]> {
    await this.ensureStarted();
    const result = (await this.rpc('tools/list', {})) as { tools?: McpToolDefinition[] };
    this.lastUsedAt = Date.now();
    return result?.tools ?? [];
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpToolCallResponse> {
    await this.ensureStarted();
    const result = (await this.rpc('tools/call', { name, arguments: args })) as McpToolCallResponse;
    this.lastUsedAt = Date.now();
    return result;
  }

  sweepIdle(now = Date.now()): boolean {
    if (!this.proc || this.lastUsedAt === null) return false;
    if (now - this.lastUsedAt >= this.burstTtlMs) {
      void this.close();
      return true;
    }
    return false;
  }

  async close(): Promise<void> {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(`MCP stdio client "${this.serverId}" closed`));
      this.pending.delete(id);
    }
    if (this.rl) {
      this.rl.close();
      this.rl = null;
    }
    if (this.proc && !this.proc.killed) {
      this.proc.kill('SIGTERM');
    }
    this.proc = null;
    this.initialized = false;
    this.lastUsedAt = null;
  }
}
