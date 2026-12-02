# Architectural Decision Records (ADRs) — `slm-mesh`

## ADR-001 · Two-Part Zero-Bloat Local Runtime (Embedded SLM + Native Fetch)
- **Status:** Accepted (Bolt 1)
- **Context:** Users should not have to install Docker, Python, Ollama, and external vector servers just to run specialized local micro-agents.
- **Decision:** Keep the default footprint strictly to **two local downloads**: (1) a single quantized Small Language Model GGUF (~2 GB, e.g., 3B–4B) via `node-llama-cpp` with native **GBNF JSON Schema grammar constraints**, and (2) a single quantized ONNX `int8` embedding model (~120 MB). Include a zero-dependency native `fetch` OpenAI-compatible adapter for optional external local servers (`JustVugg/colibri`, `llama-server`, `Ollama`).
- **Consequences:** Guaranteed valid JSON outputs even on 3B models; zero cloud SDK lock-in; optional local server interoperability with zero extra dependencies.

## ADR-002 · Air-Gapped Hybrid Knowledge Base on Native `node:sqlite`
- **Status:** Accepted (Scheduled for Bolt 2)
- **Context:** Native C++ SQLite wrappers (`better-sqlite3`) frequently fail to compile across Node versions and OSes, while external vector DBs violate the zero-bloat rule.
- **Decision:** Use Node 24's built-in `node:sqlite` (`DatabaseSync`) with **FTS5 (BM25 + Spanish accent-folding)** combined with **L2-normalized `Int8` quantized dense vectors** stored as `BLOB`s and fused via **Reciprocal Rank Fusion (RRF)**, backed by a single `kb_meta` table preventing embedding drift.

## ADR-003 · Native MCP Client Behind an RBAC Tool Firewall
- **Status:** Accepted (Scheduled for Bolt 4)
- **Context:** Connecting agents to local Model Context Protocol (MCP) servers without least-privilege controls exposes local files, credentials, and internal networks to prompt injection.
- **Decision:** Every micro-agent declares an explicit `allowed_tools` allowlist. All MCP calls pass through a deterministic **Security & Tool Firewall** enforcing RBAC allowlists, strict JSON Schema validation, workspace path-traversal sandboxing, SSRF IP blocking, and automatic secret redaction in audit logs.

## ADR-004 · Transparent Green-Compute Telemetry
- **Status:** Accepted (Bolt 1)
- **Context:** `slm-mesh` exists to prove that decomposing routine operations into specialized local micro-agents reduces energy, cooling water, hardware demand, and recurring token cost by 1–2 orders of magnitude.
- **Decision:** Every inference call emits standardized latency (`ttftMs`, `tokensPerSec`) and conservative, documented energy-delta estimates (`localWh` vs. `frontierCloudWh`) using open physics-based assumptions.

## ADR-005 · Cognitive Load Balancer & Scale-to-Zero Dormant Sectors
- **Status:** Accepted (Scheduled for Bolt 3)
- **Context:** Keeping multiple specialized agents, prompts, mini-KBs, and MCP child processes resident in memory saturates 8–16 GB corporate laptops and wastes idle power.
- **Decision:** Route incoming events through a tiered **Cognitive Load Balancer** (`Tier 0 Deterministic Fast-Path` → `Tier 1 Wake-on-Skill 1B–4B Micro-Agent Sectors` → `Tier 2 Compact Local Orchestrator`). Dormant sectors stay powered off on disk (`0 W`, `0 MB RAM`, `0` running MCP processes) until matched, share a single base GGUF weight with hot-swappable tiny overlays (prompt + mini-KB + GBNF schema + optional LoRA), and automatically evict back to idle after a configurable TTL.
- **Consequences:** Enables **System-Level Sparse Activation (Agentic MoE)** on ordinary office hardware: dozens of specialized micro-agents can be installed on a single machine while waking only the exact sector required for each request.
