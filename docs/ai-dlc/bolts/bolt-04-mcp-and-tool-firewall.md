# Bolt 4 · Native MCP Client (`stdio` + Streamable HTTP) & CISO RBAC Tool Firewall

## Scope
Build a zero-dependency Model Context Protocol (MCP) client layer behind a deterministic **CISO RBAC Tool Firewall** (`packages/core/src/mcp/`):
- **Lazy `stdio` MCP Client (`LazyStdioMcpClient`):** JSON-RPC 2.0 over `child_process.spawn` with MCP `initialize` handshake, strict per-call timeout, and **Lazy Activation + Burst TTL** (`0` child processes spawned until an authorized `tool_call` is actually invoked; auto-terminates after idle TTL).
- **Streamable HTTP MCP Client (`StreamableHttpMcpClient`):** Zero-dependency native `fetch` JSON-RPC 2.0 supporting both `application/json` and `text/event-stream` (SSE) responses plus `Mcp-Session-Id` propagation.
- **CISO RBAC Tool Firewall (`CisoToolFirewall`):** Deterministic 5-layer defense evaluated BEFORE waking or calling any MCP transport:
  1. **Default-Deny RBAC Allowlist** (`allowedTools` per micro-agent sector).
  2. **Payload Limit & JSON Schema Validation** (required keys, types, `additionalProperties: false`).
  3. **Workspace Path-Traversal Sandbox** (blocks `../`, null bytes, and absolute escapes outside `workspaceRoot`).
  4. **SSRF Guard** (blocks non-HTTP schemes, `localhost`, `.local`/`.internal`, RFC1918 private IPv4, link-local / cloud metadata `169.254.169.254`, and IPv6 loopback/ULA/mapped private addresses).
  5. **Automatic Secret Redaction** in audit logs (`sk-*`, `AKIA*`, `ghp_*`, `gho_*`, `Bearer *`, `password`/`token`/`secret` keys).

## Verification Gate
- `npm test` passes Bolt 1 + Bolt 2 + Bolt 3 + Bolt 4 tests (including live `stdio` child process MCP, live HTTP/SSE MCP, and all 5 negative security tests).
- `npm run demo:mcp` runs live authorized & blocked MCP calls and prints redacted audit trail.
