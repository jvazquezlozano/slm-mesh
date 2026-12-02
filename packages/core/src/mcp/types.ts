import type { JsonSchema } from '../runtime/types.ts';

export interface McpToolDefinition {
  name: string;
  description?: string;
  inputSchema?: JsonSchema & { additionalProperties?: boolean };
}

export interface McpToolCallResponse {
  content: Array<{ type: string; text?: string; [k: string]: unknown }>;
  isError?: boolean;
}

export interface McpTransportClient {
  readonly serverId: string;
  isWarm(): boolean;
  listTools(): Promise<McpToolDefinition[]>;
  callTool(name: string, args: Record<string, unknown>): Promise<McpToolCallResponse>;
  sweepIdle(now?: number): boolean;
  close(): Promise<void>;
}

export type FirewallErrorCode =
  | 'RBAC_DENIED'
  | 'SCHEMA_INVALID'
  | 'PATH_TRAVERSAL'
  | 'SSRF_BLOCKED'
  | 'PAYLOAD_TOO_LARGE';

export interface ToolFirewallPolicy {
  sectorId: string;
  allowedTools: string[];
  workspaceRoot?: string;
  allowPrivateNetwork?: boolean;
  maxArgBytes?: number;
}

export interface ToolAuditEntry {
  timestamp: string;
  sectorId: string;
  serverId: string;
  toolName: string;
  allowed: boolean;
  code?: FirewallErrorCode;
  reason?: string;
  redactedArgs: unknown;
  durationMs: number;
}
