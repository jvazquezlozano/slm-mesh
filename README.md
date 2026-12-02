# slm-mesh

**Local-first, sovereign, energy-efficient Micro-Agent & Hybrid Knowledge Base framework in TypeScript / Node.js.**

> *You do not need a frontier cloud super-cluster evaporating water and burning megawatts to execute 90% of routine enterprise tasks. Decompose workflows into atomic skills run by specialized local Small Language Models (`1B–4B`), coordinated by a compact local orchestrator — 100% in-house, zero cloud data leakage.*

Read the full architectural manifesto: [`docs/ai-dlc/00-tesis-arquitectura.md`](docs/ai-dlc/00-tesis-arquitectura.md)

---

## Core Design Principles

1. **Two-Part Zero-Bloat Footprint:** No Ollama, no Python, no Docker, no external vector DB required. Built around **1 local quantized SLM GGUF** (`node-llama-cpp` with native **GBNF JSON Schema** enforcement) + **1 tiny embedded ONNX `int8` embedder** + **Node 24 native `node:sqlite` (FTS5)**.
2. **Small-First Cognitive Hierarchy:** Atomic skills run on specialized `1B–4B` micro-agents; routing and verification run on a compact `7B–14B` local orchestrator (with optional native `fetch` support for local OpenAI-compatible engines such as `JustVugg/colibri` or `llama-server`).
3. **100% In-House Sovereignty:** All documents, prompts, golden few-shot examples, MCP tool traces, and exported LoRA fine-tuning datasets stay strictly inside your machine or corporate network.
4. **Green Compute by Design:** Built-in telemetry compares local Watt-hours (`Wh`) against frontier cloud cluster baselines on every run.
5. **Security-First (AI-DLC):** Built following **AI-DLC** (*Inception → Bolts → Operations*) with a documented threat model and RBAC Tool Firewall for MCP servers.

---

## Build Status (AI-DLC Bolts)

- [x] **Bolt 1 · Runtime, Green-Compute Telemetry & CLI Doctor** *(shipped)*
- [ ] **Bolt 2 · Air-Gapped Hybrid KB (`node:sqlite` FTS5 + ONNX `int8` Vectors + RRF)**
- [ ] **Bolt 3 · Declarative Micro-Agents, Orchestrators & LoRA JSONL Export**
- [ ] **Bolt 4 · Native MCP Client (`stdio` + HTTP) & RBAC Tool Firewall**
- [ ] **Bolt 5 · Local Dark-Mode Studio UI (`:4100`) & v0.1.0 Release**

---

## Quick Start (Node 22.6+ / Node 24)

```bash
git clone https://github.com/jvazquezlozano/slm-mesh.git
cd slm-mesh

# Check local hardware, SQLite FTS5, GGUF cache, and local servers
npm run doctor

# Run streaming + JSON Schema + Green Compute telemetry smoke test
npm run demo:runtime

# Run test suite
npm test
```

---

## License

MIT — [Julio Vázquez Lozano](https://github.com/jvazquezlozano)
