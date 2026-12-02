import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  GuardedMcpGateway,
  LazyStdioMcpClient,
  StreamableHttpMcpClient,
  ToolFirewallDeniedError,
  redactSecrets,
} from '../packages/core/src/index.ts';

const INLINE_STDIO_MCP = `
const rl = require('node:readline').createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2024-11-05', serverInfo: { name: 'test-stdio', version: '1.0' } } }) + '\\n');
  } else if (msg.method === 'tools/list') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [
      { name: 'read_doc', description: 'Read workspace doc', inputSchema: { type: 'object', required: ['path'], additionalProperties: false, properties: { path: { type: 'string' } } } },
      { name: 'drop_all', description: 'Dangerous tool', inputSchema: { type: 'object', properties: {} } }
    ] } }) + '\\n');
  } else if (msg.method === 'tools/call') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'read:' + msg.params.arguments.path }] } }) + '\\n');
  }
});
`;

test('LazyStdioMcpClient stays dormant on denied RBAC calls, wakes lazily on allowed call, and sweeps on TTL', async () => {
  const client = new LazyStdioMcpClient({
    serverId: 'fs-mcp',
    command: process.execPath,
    args: ['-e', INLINE_STDIO_MCP],
    burstTtlMs: 5_000,
  });
  const gateway = new GuardedMcpGateway();
  gateway.registerServer(client, [
    {
      name: 'read_doc',
      inputSchema: {
        type: 'object',
        required: ['path'],
        additionalProperties: false,
        properties: { path: { type: 'string' } },
      },
    },
  ]);

  const policy = {
    sectorId: 'legal-qa',
    allowedTools: ['read_doc'],
    workspaceRoot: '/tmp/slm-mesh-sandbox',
  };

  try {
    assert.equal(client.isWarm(), false);

    // 1. Denied RBAC call must NOT wake the lazy stdio child process
    await assert.rejects(
      () => gateway.invoke({ serverId: 'fs-mcp', toolName: 'drop_all', args: {}, policy }),
      (err: unknown) => err instanceof ToolFirewallDeniedError && err.code === 'RBAC_DENIED',
    );
    assert.equal(client.isWarm(), false);

    // 2. Allowed call wakes stdio MCP and returns result
    const res = await gateway.invoke({
      serverId: 'fs-mcp',
      toolName: 'read_doc',
      args: { path: 'contracts/nda.md' },
      policy,
    });
    assert.equal(client.isWarm(), true);
    assert.equal(res.content[0]?.text, 'read:contracts/nda.md');

    // 3. Burst TTL sweep tears down child process cleanly
    const swept = gateway.sweepIdleServers(Date.now() + 10_000);
    assert.deepEqual(swept, ['fs-mcp']);
    assert.equal(client.isWarm(), false);
  } finally {
    await gateway.closeAll();
  }
});

test('StreamableHttpMcpClient handles JSON and SSE text/event-stream responses with Mcp-Session-Id', async () => {
  let receivedSession: string | undefined;
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const body = JSON.parse(raw) as { id: number; method: string; params?: { name?: string; arguments?: Record<string, unknown> } };
      if (body.method === 'initialize') {
        res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'sess-local-42' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2024-11-05' } }));
        return;
      }
      receivedSession = req.headers['mcp-session-id'] as string | undefined;
      if (body.method === 'tools/list') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { tools: [{ name: 'ping_ticket' }] } }));
        return;
      }
      if (body.method === 'tools/call') {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write(`data: ${JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: 'sse-ok:' + body.params?.name }] } })}\n\n`);
        res.end();
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');

  const client = new StreamableHttpMcpClient({
    serverId: 'http-ops',
    endpointUrl: `http://127.0.0.1:${addr.port}/mcp`,
  });
  try {
    const tools = await client.listTools();
    assert.equal(tools.length, 1);
    assert.equal(client.getSessionId(), 'sess-local-42');
    assert.equal(receivedSession, 'sess-local-42');

    const callRes = await client.callTool('ping_ticket', { id: 101 });
    assert.equal(callRes.content[0]?.text, 'sse-ok:ping_ticket');
  } finally {
    await client.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('CisoToolFirewall blocks SCHEMA_INVALID, PATH_TRAVERSAL, and all SSRF vectors', async () => {
  const dummyClient = {
    serverId: 'mock-mcp',
    isWarm: () => false,
    listTools: async () => [],
    callTool: async () => ({ content: [{ type: 'text', text: 'ok' }] }),
    sweepIdle: () => false,
    close: async () => {},
  };

  const gateway = new GuardedMcpGateway();
  gateway.registerServer(dummyClient, [
    {
      name: 'read_file',
      inputSchema: {
        type: 'object',
        required: ['path'],
        additionalProperties: false,
        properties: { path: { type: 'string' } },
      },
    },
    {
      name: 'fetch_url',
      inputSchema: {
        type: 'object',
        required: ['url'],
        properties: { url: { type: 'string' } },
      },
    },
  ]);

  const policy = {
    sectorId: 'ciso-test',
    allowedTools: ['read_file', 'fetch_url'],
    workspaceRoot: '/var/slm-workspace',
  };

  // Schema checks
  await assert.rejects(
    () => gateway.invoke({ serverId: 'mock-mcp', toolName: 'read_file', args: {}, policy }),
    (e: unknown) => e instanceof ToolFirewallDeniedError && e.code === 'SCHEMA_INVALID',
  );
  await assert.rejects(
    () => gateway.invoke({ serverId: 'mock-mcp', toolName: 'read_file', args: { path: 'a.md', extra: 1 }, policy }),
    (e: unknown) => e instanceof ToolFirewallDeniedError && e.code === 'SCHEMA_INVALID',
  );

  // Path traversal checks
  for (const badPath of ['../../etc/passwd', '/etc/shadow', 'docs/ok.md\0.txt']) {
    await assert.rejects(
      () => gateway.invoke({ serverId: 'mock-mcp', toolName: 'read_file', args: { path: badPath }, policy }),
      (e: unknown) => e instanceof ToolFirewallDeniedError && e.code === 'PATH_TRAVERSAL',
    );
  }

  // SSRF checks (AWS/GCP IMDS, loopback, RFC1918, IPv6, IPv4-mapped IPv6, integer IP, file://)
  const ssrfUrls = [
    'http://169.254.169.254/latest/meta-data/',
    'http://127.0.0.1:8080/admin',
    'http://localhost:3000/secrets',
    'http://10.0.0.5/internal',
    'http://192.168.1.1/router',
    'http://[::1]:8000/',
    'http://[::ffff:127.0.0.1]/',
    'http://2130706433/',
    'file:///etc/passwd',
  ];
  for (const url of ssrfUrls) {
    await assert.rejects(
      () => gateway.invoke({ serverId: 'mock-mcp', toolName: 'fetch_url', args: { url }, policy }),
      (e: unknown) => e instanceof ToolFirewallDeniedError && e.code === 'SSRF_BLOCKED',
    );
  }

  // Legitimate public HTTPS URL passes firewall cleanly
  const ok = await gateway.invoke({
    serverId: 'mock-mcp',
    toolName: 'fetch_url',
    args: { url: 'https://api.example.com/status' },
    policy,
  });
  assert.equal(ok.content[0]?.text, 'ok');
});

test('redactSecrets scrubs API keys, AWS keys, GitHub tokens, Bearer headers, and sensitive keys', () => {
  const dirty = {
    apiKey: 'my-secret-value',
    password: 'super-secret-password',
    header: 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload',
    nested: {
      note: 'Leak sk-proj1234567890abcdef and AKIAIOSFODNN7EXAMPLE and ghp_1234567890abcdef1234',
    },
    safe: 'public-ticket-42',
  };

  const clean = redactSecrets(dirty) as {
    apiKey: string;
    password: string;
    header: string;
    nested: { note: string };
    safe: string;
  };

  assert.equal(clean.apiKey, '[REDACTED]');
  assert.equal(clean.password, '[REDACTED]');
  assert.equal(clean.header, '[REDACTED]');
  assert.equal(clean.nested.note.includes('sk-proj'), false);
  assert.equal(clean.nested.note.includes('AKIAIOSFODNN7EXAMPLE'), false);
  assert.equal(clean.nested.note.includes('ghp_123456'), false);
  assert.equal(clean.safe, 'public-ticket-42');
});
