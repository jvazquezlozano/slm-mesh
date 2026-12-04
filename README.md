# slm-mesh

**Local-first, sovereign, Green-Compute Micro-Agent & Hybrid Knowledge Base framework in TypeScript / Node.js.**

> 🌐 **Language:** **English** | [Español (`README.es.md`)](./README.es.md)  
> 📄 **Architecture Thesis:** [English](./docs/ai-dlc/00-architecture-thesis.md) · [Español](./docs/ai-dlc/00-tesis-arquitectura.md)

> *You do not need a frontier cloud super-cluster evaporating cooling water and burning megawatts to read an email, extract a JSON payload, or answer a policy question. Route routine operations through a local **Cognitive Load Balancer** that wakes specialized `1B–4B` Micro-Agents on demand — while unused sectors stay completely asleep at `0 W` and `0 MB RAM`, 100% in-house.*

---

## Why `slm-mesh`? (Real-World Example: Reading & Triaging Emails)

Sending a routine corporate email (~600 input tokens → 120 JSON triage tokens) to a giant frontier cloud cluster burns **~36× more energy** and evaporates data-center cooling water — while sending private company mail outside your network.

![Real-World Green Compute Benchmark: Read & Triage Corporate Email](./docs/assets/energy-email-triage-chart.svg)

| Workload: Read & Triage 1,000 Corporate Emails | Compute Footprint | Est. Energy | Est. Cooling Water | Data Egress |
| :--- | :--- | ---: | ---: | :---: |
| **Frontier Cloud LLM** | ~700W GPU cluster + PUE 1.25 + net | **`~444 Wh`** | `~0.8 – 1.2 L` | External cloud |
| **Local `14B` Orchestrator (Tier 2)** | On-demand escalation only | **`~49 Wh`** (`-89%`) | `0 mL` | **Zero** |
| **`slm-mesh` `3B` Micro-Agent (Tier 1)** | Wake-on-Skill `3B Q4` (~2s @ 22W) | **`~12.2 Wh`** (`-97.2%`) | `0 mL` | **Zero** |
| **`slm-mesh` Deterministic Path (Tier 0)** | Regex / SQLite FTS5 (`0` LLM tokens) | **`<0.1 Wh`** (`-99.9%`) | `0 mL` | **Zero** |

---

## Architecture: Cognitive Load Balancer & Scale-to-Zero Dormant Sectors

Think of **`slm-mesh`** as **NGINX + Serverless Scale-to-Zero + System-Level Mixture-of-Experts** for local AI agents:

- **Dormant Sectors (`0 W` / `0 MB RAM`):** You can install 20 specialized corporate micro-agents (`email-triage`, `invoice-extractor`, `legal-qa`, `ciso-audit`, `hr-onboarding`) on a single 8–16 GB office machine. Unused sectors stay completely powered off on disk.
- **Wake-on-Skill:** When an event arrives, the **Cognitive Load Balancer** first checks **Tier 0** (deterministic rules / SQLite FTS5). If an LLM is actually needed, it wakes **only the matched `1B–4B` micro-agent overlay** (prompt + mini-KB + GBNF JSON grammar + optional tiny LoRA) on a shared base model, runs the skill, and puts it back to sleep after an idle TTL.
- **Tier 2 Local Escalation:** Only when confidence is low (`< 0.85`) or multi-step planning is required does a compact local orchestrator (`7B–14B` or sparse MoE like `JustVugg/colibri`) wake up — still **100% air-gapped**.

![Cognitive Load Balancer and Scale-to-Zero Dormant Sectors](./docs/assets/cognitive-load-balancer.svg)

```mermaid
flowchart LR
    E["Incoming Event<br/>(e.g. Read Email)"] --> LB["Cognitive Load Balancer<br/>Complexity & Skill Router"]
    LB -->|"~30% deterministic match"| T0["Tier 0 · Zero-LLM<br/>Regex / SQLite FTS5<br/>(&lt;0.001 Wh)"]
    LB -->|"~55–60% routine skill"| T1["Tier 1 · Wake-on-Skill<br/>3B Micro-Agent + GBNF<br/>(~0.012 Wh)"]
    LB -.->|"~10–15% low confidence"| T2["Tier 2 · Local Orchestrator<br/>7B–14B / colibri<br/>(Shared SQLite State)"]
    T1 -.->|"Idle TTL expired"| Z["Dormant Sector<br/>0 W · 0 MB RAM"]
    T1 --> FW["RBAC MCP Tool Firewall<br/>Allowlist · JSON Schema · Sandbox"]
```

### Solving Cold Start: 3-State Sleep Lifecycle (`<150 ms` Practical Wake)

Scale-to-zero only works in production if waking a dormant sector feels instantaneous. Instead of reloading gigabytes per agent, `slm-mesh` pairs a **single shared `mmap` base SLM** with **kilobyte sector overlays**, **pre-compiled KV-Cache prefix snapshots (`.kv`)**, **Tier-0 speculative pre-warming**, and **lazy MCP activation**:

| Sector State | Idle Window | Memory & Power Footprint | Wake Latency |
| :--- | :--- | :--- | ---: |
| **Hot** | `0 – 60 s` | Active context + KV prefix in RAM | **`~5 – 15 ms`** |
| **Warm-Sleep (`mmap`)** | `1 – 15 min` | `0` MCP processes · `0` contexts · OS page-cache `mmap` (auto-reclaimed on RAM pressure) | **`~50 – 180 ms`** |
| **Deep Cold** | `> 15 min` | **`0 W` · `0 MB RAM`** | **`~0.6 – 1.4 s`** (NVMe SSD) |

---

## In-House Knowledge Transfer & Edge Portability

How do you teach proprietary company knowledge to a compact `1B–E4B` SLM without cloud retraining — and ship the same micro-agent pack across laptops, Intel NPUs, and industrial edge boxes?

- **Progressive 4-Stage Ladder:** Start with **Stage 1** (instant Hybrid Mini-KB + GBNF grammar, `0 GPU`, `<10s`), climb to **Stage 2** (Golden Few-Shot baked into disk `.kv` snapshots, `~5 min`), optionally run **Stage 3** (100% offline **15–40 MB LoRA** via MLX/Unsloth from `slm-mesh export-lora`), and export **Stage 4** (`GGUF Q4_K_M` / `OpenVINO INT4` / `ONNX GenAI INT4`) for air-gapped edge hardware.
- **Beyond Emails — Advanced Enterprise Case:** Multi-sector **Air-Gapped Credit & Compliance Dossier Audit** (Tier 0 XML/tax validation in `2 ms` → Sector 1 Legal Clause Extractor with 22 MB LoRA → Sector 2 Regulatory Mini-KB Auditor with `[policy#chunk]` citations → Tier 2 escalation only on critical flags) in **`~0.045 Wh` total** (`~50×` leaner than cloud chains, `0` cloud egress).
- **Modern Edge Ecosystem Ready:** Designed for compact tool-calling SLMs such as **NVIDIA `Nemotron-3.5-Bolt-E4B-4GB`** (~4B effective active params, 4 GB `Q4_K_M`, 64K context) and hardware runtimes including **`node-llama-cpp`** (Metal/CUDA/Vulkan/CPU), **Intel OpenVINO (`openvino.genai` / OVMS on Intel NPU/iGPU/CPU)**, and **`JustVugg/colibri`**.

![In-House Knowledge Transfer Ladder and Edge Portability](./docs/assets/knowledge-transfer-edge-pipeline.svg)

### Neuro-Symbolic Graduation: Faster & Greener Every Month

Unlike cloud LLM bills that climb forever, verified corporate patterns graduate downward inside `slm-mesh` — from **Tier 2** (`14B` / `colibri` offline Teacher & data augmentation) → **Tier 1** (`3B–E4B` + `25 MB` LoRA) → **Tier 0.5** (`~22 ms` single-pass ONNX `INT8` pointer slicing with `0%` digit drift) → **Tier 0** (auditable symbolic rules, `<1 ms`, `0` LLM tokens, inspired by [ANDRE, arXiv:2605.04193](https://arxiv.org/abs/2605.04193)).

![Neuro-Symbolic Graduation Curve](./docs/assets/neuro-symbolic-graduation-curve.svg)

Full deep-dive: [Knowledge Transfer, Advanced Case & Edge Guide (`en`)](./docs/ai-dlc/03-knowledge-transfer-and-edge.md) · [Guía en Español (`es`)](./docs/ai-dlc/03-transferencia-conocimiento-y-edge.md)

---

## Core Design Principles

1. **Two-Part Zero-Bloat Footprint:** No Ollama, no Python, no Docker, no external vector DB required. Built around **1 local quantized SLM GGUF** (`node-llama-cpp` with native **GBNF JSON Schema** enforcement) + **1 tiny embedded ONNX `int8` embedder** + **Node 24 native `node:sqlite` (FTS5)**.
2. **Cognitive Load Balancing & Scale-to-Zero:** Dormant micro-agents consume `0 W` and `0 MB RAM` until needed; Tier 0 rules avoid waking an LLM altogether whenever deterministic logic suffices.
3. **100% In-House Sovereignty:** All documents, prompts, golden few-shot examples, MCP tool traces, and exported LoRA fine-tuning datasets stay strictly inside your machine or corporate network.
4. **Green Compute Telemetry by Default:** Every inference run measures latency (`ttftMs`, `tokensPerSec`) and transparent energy saved (`Wh`) vs. frontier cloud baselines.
5. **Security-First (AI-DLC):** Built following **AI-DLC** (*Inception → Bolts → Operations*) with a documented [Threat Model](./docs/ai-dlc/02-threat-model.md), [ADRs](./docs/ai-dlc/01-adrs.md), and an RBAC Tool Firewall for MCP servers.

---

## Build Status (AI-DLC Bolts — `v0.2.0` Complete)

- [x] **Bolt 1 · Runtime Providers, Green-Compute Telemetry & CLI Doctor** *(shipped)*
- [x] **Bolt 2 · Air-Gapped Hybrid KB (`node:sqlite` FTS5 + `Int8` Vectors + RRF + `eval`)** *(shipped)*
- [x] **Bolt 3 · Cognitive Load Balancer, 3-State Scale-to-Zero Sectors, Pipeline Orchestrator & LoRA JSONL Export** *(shipped)*
- [x] **Bolt 4 · Native MCP Client (`stdio` + Streamable HTTP, Lazy Burst TTL) & CISO 5-Layer RBAC Tool Firewall** *(shipped)*
- [x] **Bolt 5 · Local Dark-Mode Studio UI (`127.0.0.1:4100`, Zero-Bloat Air-Gapped) & `v0.1.0` Release** *(shipped)*
- [x] **Bolt 6 · Zero-Hardcode Persistent Workspace (`mesh.json`), Pluggable Extractors (`.csv/.html/.pdf`), Crash-Safe Resumable Indexing (10–100% CPU Slider + ETA) & Tier 0.5 Single-Pass Extraction** *(shipped)*
- [x] **Bolt 7 · Headless Production API (`slm-mesh serve` + OpenAI `/v1/chat/completions` Facade + Background TTL Reaper + `systemd`/`launchd` Generator)** *(shipped)*
- [x] **Bolt 8 · In-House Training Lab (Offline `colibri` Teacher Synthesis, 4-Axis Data Augmentation, HITL Queue, `mlx-lm`/`Unsloth`/`OpenVINO`/`ONNX` Bundles, A/B Gate & Neuro-Symbolic Graduation)** *(shipped)*
- [x] **Bolt 9 · Zero-Hardcode Modular Studio UI `v0.2.0` (6 Views: Overview · Runtime · KB & Resumable Indexer · Sector Builder · Training Lab · MCP & CISO) & `v0.2.0` Release** *(shipped)*

---

## Chat-First Local Agent Workbench & Sleep-Time LoRA (`v0.4.0` · Zero Hardcode)

Boot a clean persistent workspace (`mesh.json` + `.slm-mesh/*.sqlite`) with **0 agents** — drop folders/files directly into the sidebar **Knowledge Base** (with a live `10%–100%` CPU slider), chat in **pure Markdown** (with **sandboxed `<iframe>` HTML Artifact previews**), or describe what you need so the **✨ Meta-Architect** designs specialized micro-agents with per-agent I/O modes (`Markdown+HTML` or strict `JSON`), conditional export buttons (`none` / `.md` / `.json` / `.csv` / `.html`), live **Wake-on-Skill LEDs** (`HOT` / `WARM` / `COLD · 0 MB`), **MCP lazy status**, and **iPhone-style Sleep-Time Resumable LoRA Training** (auto-preempts on chat on 8 GB laptops, resumes from SQLite checkpoints when idle/plugged in, runs A/B gate, and hot-swaps promoted `.gguf` LoRA adapters natively on `llama-server /lora-adapters`):

![slm-mesh Chat-First Local Agent Workbench v0.4.0](./docs/assets/studio-ui-preview.png)

### Verified Real-Hardware Proof of Fire (Apple M2 · 8 GB Unified Memory · 0 Mocks)

Tested completely offline on an **8 GB Apple M2** running `llama.cpp` Metal + `Qwen2.5-3B-Instruct-Q4_K_M.gguf` (`ctx=4096`) + `slm-mesh` (`node:sqlite` FTS5/Int8):

- **Total combined footprint:** **`2.38 GB RSS`** (`2,274 MB` Metal SLM + `103 MB` Node 24/SQLite)
- **Tier 0.5 Symbolic Graduation (`CVE-2026-41209 · CVSS 9.8`):** **`8 ms`** HTTP round-trip, `0` LLM tokens, `0%` digit drift
- **Tier 1 Bilingual KB + GBNF JSON (`Qwen2.5-3B`):** **`171 ms` warm TTFT**, **`29–34.1 tok/s`**, **`100%` (5/5) valid JSON Schema**, **`94.5%–95.9%` energy savings** vs frontier cloud (`18W` local SoC)

---

## Quick Start (Node 22.6+ / Node 24)

Zero external npm bloat required — **`0` third-party dependencies in `package.json`**:

```bash
git clone https://github.com/jvazquezlozano/slm-mesh.git
cd slm-mesh

# 1. Optional: start a real local GGUF engine (e.g. llama-server on Metal/CUDA/CPU)
llama-server -m ~/.slm-mesh/models/Qwen2.5-3B-Instruct-Q4_K_M.gguf -c 4096 -ngl 99 --port 8080

# 2. Launch the Chat-First Workbench Studio + /v1/* Production API at http://127.0.0.1:4100
node packages/cli/src/index.ts serve --workspace ./my-workspace

# Or run headless API only (exposes OpenAI-compatible /v1/chat/completions + /v1/models)
node packages/cli/src/index.ts serve --workspace ./my-workspace --headless

# Generate a hardened Linux systemd or macOS launchd daemon file
node packages/cli/src/index.ts service-file --workspace ./my-workspace

# Run full unit, protocol, training, sleep-time LoRA, workbench, and security test suite (38/38 passing)
npm test
```

---

## Documentation (AI-DLC)

- **Architecture Thesis:** [English (`00-architecture-thesis.md`)](./docs/ai-dlc/00-architecture-thesis.md) | [Español (`00-tesis-arquitectura.md`)](./docs/ai-dlc/00-tesis-arquitectura.md)
- **Architectural Decision Records:** [`docs/ai-dlc/01-adrs.md`](./docs/ai-dlc/01-adrs.md)
- **Threat Model (CISO):** [`docs/ai-dlc/02-threat-model.md`](./docs/ai-dlc/02-threat-model.md)
- **Bolt 1 Spec:** [`docs/ai-dlc/bolts/bolt-01-runtime-and-cli.md`](./docs/ai-dlc/bolts/bolt-01-runtime-and-cli.md)
- **Bolt 2 Spec:** [`docs/ai-dlc/bolts/bolt-02-hybrid-kb.md`](./docs/ai-dlc/bolts/bolt-02-hybrid-kb.md)
- **Bolt 3 Spec:** [`docs/ai-dlc/bolts/bolt-03-cognitive-load-balancer-and-agents.md`](./docs/ai-dlc/bolts/bolt-03-cognitive-load-balancer-and-agents.md)
- **Bolt 4 Spec:** [`docs/ai-dlc/bolts/bolt-04-mcp-and-tool-firewall.md`](./docs/ai-dlc/bolts/bolt-04-mcp-and-tool-firewall.md)
- **Bolt 5 Spec:** [`docs/ai-dlc/bolts/bolt-05-studio-ui-and-release.md`](./docs/ai-dlc/bolts/bolt-05-studio-ui-and-release.md)

---

## License

MIT — [Julio Vázquez Lozano](https://github.com/jvazquezlozano)
