import path from 'node:path';
import type {
  FirewallErrorCode,
  McpToolDefinition,
  ToolAuditEntry,
  ToolFirewallPolicy,
} from './types.ts';

export class ToolFirewallDeniedError extends Error {
  readonly code: FirewallErrorCode;
  readonly sectorId: string;
  readonly toolName: string;

  constructor(params: {
    code: FirewallErrorCode;
    sectorId: string;
    toolName: string;
    message: string;
  }) {
    super(`[ToolFirewall:${params.code}] sector="${params.sectorId}" tool="${params.toolName}": ${params.message}`);
    this.name = 'ToolFirewallDeniedError';
    this.code = params.code;
    this.sectorId = params.sectorId;
    this.toolName = params.toolName;
  }
}

const SENSITIVE_KEY_RE = /(api[_-]?key|secret|token|password|passwd|authorization|cookie|private[_-]?key|credential)/i;
const PATH_KEY_RE = /(^|_)(path|file|filepath|filename|dir|directory|folder|target|source)$/i;
const URL_KEY_RE = /(^|_)(url|uri|endpoint|href|webhook|callback)$/i;

const SECRET_VALUE_PATTERNS: RegExp[] = [
  /\b(sk-[A-Za-z0-9_-]{12,})\b/g,
  /\b(gh[pou]_[A-Za-z0-9]{12,})\b/g,
  /\b(AKIA[0-9A-Z]{16})\b/g,
  /\b(Bearer\s+[A-Za-z0-9._~+/-]{10,}=*)/gi,
];

export function redactSecrets(value: unknown, keyHint = ''): unknown {
  if (keyHint && SENSITIVE_KEY_RE.test(keyHint)) {
    return '[REDACTED]';
  }
  if (typeof value === 'string') {
    let out = value;
    for (const pat of SECRET_VALUE_PATTERNS) {
      out = out.replace(pat, '[REDACTED]');
    }
    return out;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSecrets(item));
  }
  if (value && typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      clean[k] = redactSecrets(v, k);
    }
    return clean;
  }
  return value;
}

function isPrivateOrBlockedIpv4(host: string): boolean {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some((n) => n < 0 || n > 255)) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // Link-local & AWS/GCP IMDS 169.254.169.254
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  return false;
}

function isBlockedHostnameOrIp(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  if (host === '::1' || host === '::' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) {
    return true;
  }
  if (host.startsWith('::ffff:')) {
    const mapped = host.slice(7);
    if (isPrivateOrBlockedIpv4(mapped)) return true;
    // Handle hex-encoded IPv4-mapped IPv6 like ::ffff:7f00:1 or ::ffff:a9fe:a9fe
    const hexMatch = mapped.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
      if (isPrivateOrBlockedIpv4(ipv4)) return true;
    }
  }
  if (isPrivateOrBlockedIpv4(host)) return true;
  // Block single-integer / octal / hex obfuscated IPv4 like http://2130706433/ or http://0x7f000001/
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) return true;
  return false;
}

export function assertSafeUrl(rawUrl: string, policy: ToolFirewallPolicy, toolName: string): void {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ToolFirewallDeniedError({
      code: 'SSRF_BLOCKED',
      sectorId: policy.sectorId,
      toolName,
      message: `Malformed URL "${rawUrl}"`,
    });
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ToolFirewallDeniedError({
      code: 'SSRF_BLOCKED',
      sectorId: policy.sectorId,
      toolName,
      message: `Disallowed URL scheme "${parsed.protocol}"`,
    });
  }

  if (!policy.allowPrivateNetwork && isBlockedHostnameOrIp(parsed.hostname)) {
    throw new ToolFirewallDeniedError({
      code: 'SSRF_BLOCKED',
      sectorId: policy.sectorId,
      toolName,
      message: `Blocked private/loopback/metadata host "${parsed.hostname}"`,
    });
  }
}

export function assertSafeWorkspacePath(
  rawPath: string,
  workspaceRoot: string,
  policy: ToolFirewallPolicy,
  toolName: string,
): string {
  if (rawPath.includes('\0')) {
    throw new ToolFirewallDeniedError({
      code: 'PATH_TRAVERSAL',
      sectorId: policy.sectorId,
      toolName,
      message: 'Null byte detected in path argument',
    });
  }
  const root = path.resolve(workspaceRoot);
  const resolved = path.resolve(root, rawPath);
  const rel = path.relative(root, resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new ToolFirewallDeniedError({
      code: 'PATH_TRAVERSAL',
      sectorId: policy.sectorId,
      toolName,
      message: `Path "${rawPath}" escapes workspace sandbox "${root}"`,
    });
  }
  return resolved;
}

/**
 * Deterministic 5-layer CISO Security Firewall guarding all MCP tool invocations:
 * 1. Default-deny RBAC allowlist per micro-agent sector
 * 2. Payload size cap + strict JSON Schema validation
 * 3. Workspace path-traversal sandbox
 * 4. SSRF IPv4/IPv6/IMDS/scheme guard
 * 5. Automatic secret redaction in audit trail
 */
export class CisoToolFirewall {
  private readonly auditLog: ToolAuditEntry[] = [];

  validate(params: {
    policy: ToolFirewallPolicy;
    serverId: string;
    toolName: string;
    args: Record<string, unknown>;
    toolDef?: McpToolDefinition;
  }): void {
    const { policy, toolName, args, toolDef } = params;

    // 1. Default-deny RBAC allowlist
    if (!policy.allowedTools.includes(toolName)) {
      throw new ToolFirewallDeniedError({
        code: 'RBAC_DENIED',
        sectorId: policy.sectorId,
        toolName,
        message: `Tool not in sector allowlist [${policy.allowedTools.join(', ')}]`,
      });
    }

    // 2a. Payload size limit
    const maxBytes = policy.maxArgBytes ?? 32_768;
    const serialized = JSON.stringify(args ?? {});
    if (Buffer.byteLength(serialized, 'utf8') > maxBytes) {
      throw new ToolFirewallDeniedError({
        code: 'PAYLOAD_TOO_LARGE',
        sectorId: policy.sectorId,
        toolName,
        message: `Arguments exceed maxArgBytes (${maxBytes})`,
      });
    }

    // 2b. JSON Schema validation
    if (toolDef?.inputSchema) {
      const schema = toolDef.inputSchema;
      const props = schema.properties ?? {};
      for (const reqKey of schema.required ?? []) {
        if (!(reqKey in args) || args[reqKey] === undefined || args[reqKey] === null) {
          throw new ToolFirewallDeniedError({
            code: 'SCHEMA_INVALID',
            sectorId: policy.sectorId,
            toolName,
            message: `Missing required argument "${reqKey}"`,
          });
        }
      }
      if (schema.additionalProperties === false) {
        for (const key of Object.keys(args)) {
          if (!(key in props)) {
            throw new ToolFirewallDeniedError({
              code: 'SCHEMA_INVALID',
              sectorId: policy.sectorId,
              toolName,
              message: `Unexpected argument "${key}" (additionalProperties: false)`,
            });
          }
        }
      }
      for (const [key, val] of Object.entries(args)) {
        const expected = (props[key] as { type?: string } | undefined)?.type;
        if (!expected) continue;
        const ok =
          (expected === 'string' && typeof val === 'string') ||
          (expected === 'number' && typeof val === 'number' && Number.isFinite(val)) ||
          (expected === 'integer' && typeof val === 'number' && Number.isInteger(val)) ||
          (expected === 'boolean' && typeof val === 'boolean') ||
          (expected === 'array' && Array.isArray(val)) ||
          (expected === 'object' && val !== null && typeof val === 'object' && !Array.isArray(val));
        if (!ok) {
          throw new ToolFirewallDeniedError({
            code: 'SCHEMA_INVALID',
            sectorId: policy.sectorId,
            toolName,
            message: `Argument "${key}" failed type check (expected ${expected})`,
          });
        }
      }
    }

    // 3 & 4. Deep inspection for Path Traversal & SSRF across arguments
    const walkArgs = (node: unknown, key = '') => {
      if (typeof node === 'string') {
        if (policy.workspaceRoot && PATH_KEY_RE.test(key)) {
          assertSafeWorkspacePath(node, policy.workspaceRoot, policy, toolName);
        }
        if (URL_KEY_RE.test(key) || /^(https?|file|ftp|gopher):\/\//i.test(node.trim())) {
          assertSafeUrl(node.trim(), policy, toolName);
        }
        return;
      }
      if (Array.isArray(node)) {
        for (const item of node) walkArgs(item, key);
        return;
      }
      if (node && typeof node === 'object') {
        for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
          walkArgs(v, k);
        }
      }
    };
    walkArgs(args);
  }

  recordAudit(entry: Omit<ToolAuditEntry, 'timestamp' | 'redactedArgs'> & { rawArgs: unknown }): ToolAuditEntry {
    const full: ToolAuditEntry = {
      timestamp: new Date().toISOString(),
      sectorId: entry.sectorId,
      serverId: entry.serverId,
      toolName: entry.toolName,
      allowed: entry.allowed,
      code: entry.code,
      reason: entry.reason,
      redactedArgs: redactSecrets(entry.rawArgs),
      durationMs: Number(entry.durationMs.toFixed(2)),
    };
    this.auditLog.push(full);
    return full;
  }

  getAuditLog(): ToolAuditEntry[] {
    return this.auditLog.map((e) => ({ ...e }));
  }
}
