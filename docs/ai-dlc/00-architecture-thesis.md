# Architecture Thesis — `slm-mesh`
## *Why the operational future of enterprise AI is not giant cloud monoliths, but local Cognitive Load Balancers orchestrating dormant Micro-Agents on demand*

> 🌐 **Language:** **English** | [Español (`00-tesis-arquitectura.md`)](./00-tesis-arquitectura.md)

**Author:** Julio Vázquez Lozano (`github.com/jvazquezlozano`)  
**Document:** `docs/ai-dlc/00-architecture-thesis.md`

---

## 1. The Problem: Cognitive Oversizing, Data Leakage, and Unnecessary Environmental Cost

Today's AI industry pushes an economically and physically upside-down premise: paying recurring cloud subscriptions and per-token APIs to send routine corporate tasks to massive frontier models (hundreds of billions of parameters trained to "know everything").

In real production operations, that approach breaks down across four fronts simultaneously:

1. **Disproportionate cost for simple functions:** Calling a frontier cloud cluster to read and triage an email, extract six fields into JSON, check an internal policy manual, or trigger an MCP tool (*skill*) is like chartering a cargo plane to deliver an envelope across the street.
2. **Generalist drift and prompt bloat:** A model carrying the sum of the internet tends to ramble, burn unnecessary output tokens, and drift from strict business rules. Knowing medieval poetry does not help classify an invoice or audit a compliance ticket.
3. **Loss of corporate sovereignty and *know-how*:** For finance, legal, healthcare, and industrial teams, sending emails, contracts, financial statements, or operational secrets to external APIs is unacceptable — not just because of third-party retraining concerns, but because your organization's proprietary operational knowledge ends up living outside your walls.
4. **Avoidable energy, water, and hardware exhaustion:** The race toward centralized brute-force compute — city-sized data centers, massive electricity draw, millions of liters of evaporative cooling water, global GPU wars, and even proposals for orbital AI compute satellites — is absurd when **80% to 90% of daily enterprise AI traffic consists of narrow, repetitive operational tasks** that never required a frontier cluster.

---

## 2. Green Compute & Real-World Math: "Read & Triage a Corporate Email"

This thesis does **not** reject frontier models: **frontier clusters should be reserved for the ~5%–10% of problems that genuinely demand scientific discovery, deep synthesis, or novel reasoning**.

What is engineering malpractice is burning hyperscale infrastructure on the remaining **90% of everyday operations**. Consider a single routine task: **reading a corporate email (~600 input tokens) and returning a structured JSON triage (~120 output tokens: intent, priority, owner, action)**.

![Energy and Water Comparison: Reading & Triaging Corporate Emails](../assets/energy-email-triage-chart.svg)

| Execution Path | Compute Profile | Est. Energy / Email | Est. Energy / 1,000 Emails | Est. Data-Center Cooling Water | Cloud Data Egress |
| :--- | :--- | ---: | ---: | ---: | :---: |
| **Frontier Cloud LLM** | ~700W GPU cluster + PUE ~1.25 + network | `~0.444 Wh` | **`~444 Wh`** | `~0.8 – 1.2 L` evaporated | Full email leaves company |
| **Local `14B` Orchestrator (Tier 2)** | Compact local model on office hardware (escalations only) | `~0.049 Wh` | **`~49 Wh`** (`-89%`) | `0 mL` | **Zero** |
| **`slm-mesh` `3B` Micro-Agent (Tier 1)** | Wake-on-Skill `3B Q4` + GBNF grammar (~2s @ 22W SoC) | `~0.012 Wh` | **`~12.2 Wh`** (`-97.2%`) | `0 mL` | **Zero** |
| **`slm-mesh` Deterministic Path (Tier 0)** | Regex / SQLite FTS5 / header filter (`0` LLM tokens) | `<0.0001 Wh` | **`<0.1 Wh`** (`-99.9%`) | `0 mL` | **Zero** |

- **Pure physics (`FLOPs = Joules = Water`):** Running a quantized `3B` micro-agent on an existing 20W laptop or edge box consumes **~10×–50× less energy per task** than routing the same routine call through a cloud GPU cluster.
- **Hardware reuse over e-waste:** Instead of fueling GPU scarcity and constant rack replacement, decomposing tasks into tiny micro-agents extends the useful life of existing 8–16 GB corporate machines.
- **The 20-Watt biological principle:** The human brain operates on ~20W not by running a brute-force monolith for every reflex, but by routing tasks to **specialized compact modules that stay dormant until needed**.

---

## 3. Core Architecture: The Cognitive Load Balancer & Scale-to-Zero Dormant Sectors

Can an AI agent system scale **on demand** by keeping unused "brain sectors" powered off (`0 W`, `0 MB RAM`) and waking only the exact skill needed for the current event?

**Yes.** That is the core systems innovation of **`slm-mesh`**: combining **Network Load Balancing**, **Serverless Scale-to-Zero**, and **System-Level Sparse Activation (Agentic Mixture-of-Experts)** inside a single local-first runtime:

![Cognitive Load Balancer & Scale-to-Zero Dormant Sectors](../assets/cognitive-load-balancer.svg)

### How On-Demand Sparse Activation Works

Instead of keeping 15 heavy agents or giant system prompts hot in memory:

1. **Tier 0 — Deterministic Fast-Path (`0` LLM tokens):**
   Before waking *any* neural network, the **Cognitive Load Balancer** checks cheap deterministic rules (regex, email headers, SQLite FTS5 exact matches, schema validators). If Tier 0 resolves the event with certainty, **no model wakes up at all**.
2. **Tier 1 — Dormant Micro-Agent Sectors (`1B – 4B` SLM, Wake-on-Skill):**
   - Each micro-agent (`email-triage`, `invoice-extractor`, `legal-qa`, `ciso-audit`) is a portable, versionable disk pack: `agent.yaml` + strict **GBNF JSON Schema** + mini-KB + golden few-shot examples + allowed MCP tools + optional tiny **LoRA adapter** (`~15–50 MB`).
   - While idle, every sector stays **completely dormant (`0 W`, `0 MB RAM`, `0` running MCP child processes)**.
   - When an event matches a skill, `slm-mesh` loads **only that sector's tiny overlay** onto a single shared base `3B–4B` GGUF model, executes the atomic skill with guaranteed JSON output, and automatically puts the sector (and idle model, after configurable TTL) back to sleep.
   - Result: **A single 8–16 GB office computer can host dozens of specialized corporate micro-agents** because only the active sector is awake at any given millisecond.
3. **Tier 2 — Compact Local Orchestrator (`7B – 14B` or Sparse MoE like `JustVugg/colibri`):**
   - Stays cold until a Tier 1 micro-agent reports low confidence (`< 0.85`), a workflow requires multi-step coordination across several micro-agents, or an audit verification step is triggered.
   - Still lives **100% in-house** on existing corporate hardware, enforcing strict `max_hops`, shared SQLite state, and zero cloud exfiltration.

### Solving the Cold-Start Problem: 3-State Sleep Lifecycle (`<150 ms` Practical Wake)

A naive scale-to-zero implementation that reloads a 2 GB model per agent suffers 3–6 second cold starts. `slm-mesh` eliminates that penalty through five systems-level mechanisms:

| Sector Sleep State | Idle Window | Memory & Power Footprint | Wake Latency |
| :--- | :--- | :--- | ---: |
| **Hot** | `0 – 60 s` | Active context + KV prefix in RAM | **`~5 – 15 ms`** |
| **Warm-Sleep (`mmap`)** | `1 – 15 min` | `0` MCP processes · `0` active contexts · shared base GGUF in OS page cache (auto-reclaimed if other apps need RAM) | **`~50 – 180 ms`** |
| **Deep Cold** | `> 15 min` | **`0 W` · `0 MB RAM`** | **`~0.6 – 1.4 s`** (NVMe SSD) |

1. **Shared `mmap` Base Model + Kilobyte Sector Overlays:** Waking a micro-agent does not reload gigabytes of weights; it mounts only its `agent.yaml`, GBNF grammar, SQLite mini-KB descriptor (`<2 ms`), and optional hot-swapped `15–40 MB` LoRA (`~30–80 ms`).
2. **Pre-Compiled KV-Cache Prefix Snapshots (`.kv`):** Each sector's static system prompt and golden few-shot examples are pre-prefilled once and stored on disk, restoring in `~20–50 ms` so the model only processes newly arrived input tokens.
3. **Speculative Pre-Warming During Tier 0:** While Tier 0 parses headers or runs SQLite FTS5 (`~5–15 ms`), the router opens the predicted sector's KV-snapshot and mini-KB in parallel.
4. **Lazy MCP Process Activation + Burst TTL:** MCP servers never boot unless an actual `tool_call` is emitted, then stay warm for a short burst window (`~90 s`) to absorb traffic spikes cleanly.

---

## 4. What This Architecture Solves

| Dimension | Traditional Cloud Monolith | `slm-mesh` (Cognitive Load Balancer + Dormant Micro-Agents) |
| :--- | :--- | :--- |
| **Energy & Water** | Hyperscale GPU clusters + evaporative cooling + constant GPU demand. | **10×–50× lower energy per task:** runs on existing 15W–30W hardware; dormant sectors burn `0 W`. |
| **Data Sovereignty** | Sensitive emails, contracts, and secrets leave the network via third-party APIs. | **100% air-gapped / in-house:** zero documents, prompts, or secrets leave your infrastructure. |
| **In-House Training IP** | Prompts, traces, and operational know-how live on external vendor stacks. | **All training stays proprietary:** golden examples, mini-KBs, and LoRA JSONL datasets live inside your repo/network. |
| **Cost Structure** | Per-seat memberships + compounding per-token cloud bills. | **Near-\$0 marginal cost:** 2 minimal local artifacts (1 GGUF + 1 ONNX `int8`), zero SaaS lock-in. |
| **Determinism & Security** | Silent upstream model drift and overly broad agent permissions. | **Pinned local weights + GBNF JSON grammar + RBAC MCP Tool Firewall** per micro-agent. |
| **Operational Resilience** | Breaks whenever external APIs throttle, change pricing, or lose connectivity. | **Works fully offline** with measurable local latency, accuracy, and Wh telemetry. |

---

## 5. Design Principles (AI-DLC Inception)

1. **Zero-Bloat Two-Part Footprint:** No Ollama, no Python, no Docker, and no external vector DB required. One embedded GGUF (`node-llama-cpp`), one embedded ONNX `int8` embedder, and Node 24 native `node:sqlite` (FTS5 + `Int8` vectors).
2. **Small-First / Scale-to-Zero:** Never wake a `14B` model when a `3B` micro-agent passes >95% eval accuracy — and never wake a `3B` model when a Tier 0 deterministic rule solves it in 2 ms.
3. **Least-Privilege Security (CISO by Design):** Every micro-agent only sees its own mini-KB and explicitly allowlisted MCP tools protected by JSON Schema validation, path sandboxing, and SSRF guards.
4. **Transparent Telemetry:** Every run reports TTFT, tokens/sec, grammar compliance, and estimated **Watt-hours saved** vs. frontier cloud baselines.

---

## 6. Neuro-Symbolic Graduation: Why `slm-mesh` Gets Faster, Greener, and More Auditable Every Month

In traditional cloud LLM architectures, the more your organization uses AI, the higher your latency exposure, token bills, and energy footprint climb. **`slm-mesh` inverts that curve through *Neuro-Symbolic Graduation*** — progressively moving verified operational patterns downward from expensive generative inference toward deterministic, auditable symbolic execution:

![Neuro-Symbolic Graduation Curve](../assets/neuro-symbolic-graduation-curve.svg)

1. **Day 1 — Local Exploration (`Tier 2` / `Tier 1`):** New corporate workflows run on a local `3B–E4B` micro-agent (escalating ambiguous cases to a compact `7B–14B` local orchestrator or NVMe-streamed MoE via `colibri`).
2. **Week 2 — Offline Teacher Synthesis, Targeted Data Augmentation & 25 MB LoRA (`Tier 1`):** Every human correction generates both a proposed edit to the sector's guiding principles and targeted **data augmentation** (typos, noisy OCR, low-confidence boundary cases, and adversarial prompts) synthesized 100% air-gapped by the offline local teacher, distilled into a hot-swappable `15–40 MB` LoRA adapter gated by an A/B golden benchmark.
3. **Month 1 — Zero-Mutation Pointer Slicing (`Tier 0.5`, `~22 ms` CPU):** Pure extraction tasks (amounts, tax IDs/RFCs, clinical dosages, SLA percentages, PII redaction) drop the ~130-step autoregressive *"JSON Tax"* entirely by running single-pass ONNX `INT8` encoders (e.g., GLiNER-RelEx) that slice exact `text[start..end]` character offsets with **`0%` digit drift**.
4. **Month 2+ — Auditable Symbolic Rule Graduation (`Tier 0`, `<1 ms`, `0` LLM tokens):** Inspired by neuro-symbolic Inductive Logic Programming (*ANDRE*, `arXiv:2605.04193`), when approved traces show >99.5% logical consistency over Tier 0.5 extracted facts (e.g., `IF missing(rfc) OR sla_pct < 99.5 THEN reject_and_escalate`), `slm-mesh` proposes graduating that pattern into an explicit, regulator-auditable symbolic rule verified against the golden regression suite.

---

## 7. Scientific & Systems Engineering References

- **Neuro-Symbolic Rule Extraction (ILP):** Sharifi, I., Wei, P., & Fallah, S. (2026). *ANDRE: An Attention-based Neuro-symbolic Differentiable Rule Extractor for Inductive Logic Programming.* [arXiv:2605.04193](https://arxiv.org/abs/2605.04193).
- **Single-Pass `INT8` Zero-Mutation Extraction (GLiNER-RelEx):** iunera / Knowledgator (`ypipe/gliner-neuro-symbolic-extractor`, Apache-2.0) — ~22 ms single-pass CPU `INT8` ONNX pointer slicing (`text[start..end]`, 0% substring mutation). [Hugging Face](https://huggingface.co/ypipe/gliner-neuro-symbolic-extractor).
- **Compact Tool-Calling Edge SLMs:** NVIDIA Research (2026). *Nemotron-3.5-Bolt-E4B-4GB* (~4B effective active parameters on Gemma 4 E4B, 4 GB `Q4_K_M`, 64K context, multi-turn tool calling). [NVIDIA Research](https://research.nvidia.com/labs/nemotron/Nemotron-3.5-Bolt-E4B-4GB/).
- **Edge NPU/CPU `INT4` Compilation:** Intel OpenVINO Toolkit & `openvino.genai` — local `INT4`/`INT8` execution on Intel NPUs, iGPUs, and CPUs with OpenAI-compatible Model Server (OVMS). [GitHub](https://github.com/openvinotoolkit/openvino).
- **Hierarchical NVMe Sparse MoE Local Engine:** `JustVugg/colibri` — local C hierarchical MoE inference streaming weights from NVMe SSD for offline Teacher synthesis & Tier 2 orchestration. [GitHub](https://github.com/JustVugg/colibri).

---

*This thesis is the official Inception baseline of `slm-mesh`. Every ADR, Bolt, and benchmark is verified against these principles.*
