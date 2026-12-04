import { CisoToolFirewall, ToolFirewallDeniedError } from './toolFirewall.ts';
import type {
  McpToolCallResponse,
  McpToolDefinition,
  McpTransportClient,
  ToolAuditEntry,
  ToolFirewallPolicy,
} from './types.ts';

/**
 * Central MCP Gateway enforcing the CISO RBAC Tool Firewall BEFORE any MCP transport wakes.
 * - A denied call never spawns a lazy stdio child process.
 * - Every allowed and denied invocation is recorded with automatic secret redaction.
 */
export class GuardedMcpGateway {
  readonly firewall: CisoToolFirewall;
  private readonly servers = new Map<string, McpTransportClient>();
  private readonly toolSchemas = new Map<string, McpToolDefinition>();

  constructor(firewall?: CisoToolFirewall) {
    this.firewall = firewall ?? new CisoToolFirewall();
  }

  registerServer(client: McpTransportClient, knownTools?: McpToolDefinition[]): void {
    this.servers.set(client.serverId, client);
    for (const def of knownTools ?? []) {
      this.toolSchemas.set(`${client.serverId}:${def.name}`, def);
    }
  }

  async discoverTools(serverId: string): Promise<McpToolDefinition[]> {
    const client = this.servers.get(serverId);
    if (!client) throw new Error(`Unknown MCP server "${serverId}"`);
    const tools = await client.listTools();
    for (const def of tools) {
      this.toolSchemas.set(`${serverId}:${def.name}`, def);
    }
    return tools;
  }

  async invoke(params: {
    serverId: string;
    toolName: string;
    args: Record<string, unknown>;
    policy: ToolFirewallPolicy;
  }): Promise<McpToolCallResponse> {
    const t0 = performance.now();
    const client = this.servers.get(params.serverId);
    if (!client) {
      throw new Error(`Unknown MCP server "${params.serverId}"`);
    }

    const toolDef = this.toolSchemas.get(`${params.serverId}:${params.toolName}`);

    try {
      this.firewall.validate({
        policy: params.policy,
        serverId: params.serverId,
        toolName: params.toolName,
        args: params.args,
        toolDef,
      });
    } catch (err) {
      if (err instanceof ToolFirewallDeniedError) {
        this.firewall.recordAudit({
          sectorId: params.policy.sectorId,
          serverId: params.serverId,
          toolName: params.toolName,
          allowed: false,
          code: err.code,
          reason: err.message,
          rawArgs: params.args,
          durationMs: performance.now() - t0,
        });
      }
      throw err;
    }

    const response = await client.callTool(params.toolName, params.args);
    this.firewall.recordAudit({
      sectorId: params.policy.sectorId,
      serverId: params.serverId,
      toolName: params.toolName,
      allowed: true,
      rawArgs: params.args,
      durationMs: performance.now() - t0,
    });
    return response;
  }

  sweepIdleServers(now = Date.now()): string[] {
    const cooled: string[] = [];
    for (const [id, client] of this.servers.entries()) {
      if (client.sweepIdle(now)) cooled.push(id);
    }
    return cooled;
  }

  listServerStatuses(): Array<{ serverId: string; warm: boolean; knownTools: string[] }> {
    const out: Array<{ serverId: string; warm: boolean; knownTools: string[] }> = [];
    for (const [serverId, client] of this.servers.entries()) {
      const knownTools: string[] = [];
      for (const [k, def] of this.toolSchemas.entries()) {
        if (k.startsWith(`${serverId}:`)) knownTools.push(def.name);
      }
      out.push({ serverId, warm: client.isWarm(), knownTools: knownTools.sort() });
    }
    return out;
  }

  getAuditLog(): ToolAuditEntry[] {
    return this.firewall.getAuditLog();
  }

  async closeAll(): Promise<void> {
    for (const client of this.servers.values()) {
      await client.close();
    }
  }
}
