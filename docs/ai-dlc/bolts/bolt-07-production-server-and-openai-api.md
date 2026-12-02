# Bolt 7 · Headless Production Server (`slm-mesh serve`), OpenAI `/v1/chat/completions` Facade & OS Service Generator

## Scope
Expose a real, persistent, zero-hardcode production runtime API backed by `WorkspaceManager` (`packages/core/src/server/`):
- **Headless REST API (`/v1/*`):**
  - `GET /v1/health`, `GET /v1/metrics` (with real OS `rssMb`, sector sleep counts, Wh saved)
  - Full live CRUD persisted atomically to `mesh.json`: `/v1/workspace`, `/v1/sectors`, `/v1/pipelines`, `/v1/mcp/servers`
  - Execution: `POST /v1/dispatch`, `POST /v1/sectors/:id/invoke`, `POST /v1/pipelines/:id/run`, `POST /v1/sectors/sweep`
  - **OpenAI-Compatible Facade:** `GET /v1/models` & `POST /v1/chat/completions` (`model: "slm-mesh/<sector-id>"` or `"slm-mesh/auto"`) so n8n, LangChain, OpenAI SDKs, and custom apps connect with zero code rewrites.
  - **Resumable KB Ingestion Controls:** `POST /v1/kb/ingest/directory`, `POST /v1/kb/ingest/text`, `GET /v1/kb/jobs`, `PATCH /v1/kb/jobs/:id` (`resourcePct` 10–100% slider), `POST /v1/kb/jobs/:id/pause|resume`, `POST /v1/kb/query`.
- **Security & Operations:**
  - Strict `127.0.0.1` default binding, optional `SLM_MESH_API_KEY` Bearer / `x-api-key` authentication for LAN deployments, security headers, and body size caps.
  - Background **TTL Reaper** automatically cooling idle sectors and shutting down idle MCP child processes.
  - Auto-resumes interrupted SQLite-checkpointed KB ingestion jobs on startup.
  - OS daemon generator (`slm-mesh service-file --platform systemd|launchd`).

## Verification Gate
- `npm test` passes Bolt 1–7 (`100%` green, zero external dependencies).
- Real HTTP integration tests confirm auth enforcement (`401` vs `200`), sector CRUD persistence, OpenAI `/v1/chat/completions` + `/v1/models`, pipeline execution, live ingestion slider, and `systemd`/`launchd` unit generation.
