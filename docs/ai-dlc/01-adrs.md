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

## ADR-005 · Cognitive Load Balancer, Scale-to-Zero & Sub-150ms Cold-Start Lifecycle
- **Status:** Accepted (Scheduled for Bolt 3)
- **Context:** Keeping multiple specialized agents, prompts, mini-KBs, and MCP child processes resident in memory saturates 8–16 GB corporate laptops and wastes idle power — yet naive cold-starting a 2 GB model per agent takes 3–6 seconds and ruins UX.
- **Decision:** Route incoming events through a tiered **Cognitive Load Balancer** (`Tier 0 Deterministic Fast-Path` → `Tier 1 Wake-on-Skill 1B–4B Micro-Agent Sectors` → `Tier 2 Compact Local Orchestrator`) backed by a **3-State Sleep Lifecycle** and five cold-start optimizations:
  1. **Single Shared `mmap` Base SLM + KB Overlays:** All dormant micro-agents share one quantized `3B–4B` GGUF mapped via OS `mmap`; waking a sector only loads kilobytes (`agent.yaml` + GBNF grammar + SQLite fd + optional 15–40 MB hot-swapped LoRA in `~30–80 ms`).
  2. **Pre-Compiled KV-Cache Prefix Snapshots:** Each micro-agent's static system prompt + golden few-shot examples are pre-prefilled once and persisted to disk (`.kv`), restoring in `~20–50 ms` with zero repeated prefill.
  3. **3-State Lifecycle:** `Hot` (`0–60s` idle, `~5–15 ms` wake) → `Warm-Sleep` (`1–15m` idle, `0` MCP processes / `0` active contexts, OS page-cache `mmap`, `~50–180 ms` wake) → `Deep Cold` (`>15m` idle, `0 W` / `0 MB RAM`, `~0.6–1.4 s` NVMe wake).
  4. **Speculative Parallel Pre-Warming:** While Tier 0 parses headers/SQLite FTS5 (`~5–15 ms`), the router opens the winning sector's KV-snapshot and mini-KB in parallel.
  5. **Lazy MCP Activation with Burst TTL:** MCP child servers never spawn unless a `tool_call` is actually emitted, then remain warm for a short burst TTL (`~90 s`).
- **Consequences:** Enables **System-Level Sparse Activation (Agentic MoE)** on ordinary 8–16 GB office hardware with sub-150ms practical wake latency and genuine `0 W / 0 MB` deep-idle footprint.

## ADR-006 · Tier 0.5 Single-Pass Extraction (0% Digit Drift) & Zero-Hardcode Persistent Workspaces
- **Status:** Accepted (Bolt 6 / `v0.2.0`)
- **Context:** Generative autoregressive SLMs pay a "JSON Tax" (~130 serial token passes) and risk "Digit Drift" (mutating dosages, account numbers, RFCs, or currency figures) when re-typing fields from text. Meanwhile, hardcoded demo workspaces limit adoption across industries (Marketing, Support, DevOps, Healthcare, Finance).
- **Decision:**
  1. Introduce **Tier 0.5 Single-Pass Extraction** (`text[start..end]` exact pointer slicing via pluggable ONNX `INT8` GLiNER-style encoders or declarative pattern extractors) paired with auditable symbolic rules — guaranteeing `0%` substring mutation in milliseconds before waking a generative Tier 1 SLM.
  2. Persist all runtime, KB, sector, pipeline, and MCP definitions in an atomic, disk-backed `mesh.json` + `.slm-mesh/*.sqlite` workspace managed by `WorkspaceManager`, keeping starter templates strictly optional and external (`templates/`).
- **Consequences:** Enables domain-agnostic "PocketBase-style" local deployment across any industry while laying the foundation for **Neuro-Symbolic Graduation** (promoting verified repetitive Tier 1 decisions into auditable Tier 0.5 + Tier 0 symbolic rules).
