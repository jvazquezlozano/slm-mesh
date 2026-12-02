# In-House Knowledge Transfer, Advanced Multi-Sector Case & Edge Portability

> 🌐 **Language:** **English** | [Español (`03-transferencia-conocimiento-y-edge.md`)](./03-transferencia-conocimiento-y-edge.md)

A common engineering question about local Small Language Models (`1B–4B`) is:
**"How do we actually transfer proprietary corporate knowledge into a small model quickly, cheaply, and without needing a \$40,000 GPU cluster — and how do we run the resulting micro-agents across laptops, NPUs, and edge devices?"**

---

## 1. Clarifying the Two Models: Embedding ONNX vs. Inference SLM

In `slm-mesh`, you never waste time retraining what does not need retraining:

1. **The Embedding Model (`ONNX int8`, ~120 MB — e.g., `multilingual-e5-small`):**
   - For **~95% of companies, you never train its weights.** New corporate documents enter your Hybrid KB (`node:sqlite` FTS5 + `Int8` vectors + RRF) in **milliseconds** via `slm-mesh ingest` with zero GPU usage.
   - Only for highly specialized jargon (e.g., proprietary clinical codes or niche industrial catalogs) do you optionally run a 10-minute contrastive fine-tune (Multiple Negatives Ranking loss) on `(query, passage)` pairs exported from `slm-mesh` and re-export to ONNX `int8`.
2. **The Inference SLM (`GGUF Q4` / `OpenVINO INT4` / `ONNX GenAI INT4`):**
   - Instead of expensive full pre-training, `slm-mesh` uses a **4-Stage Progressive Knowledge Transfer Ladder** — stop as soon as `slm-mesh eval` crosses your target accuracy (e.g., `>95%`).

![4-Stage In-House Knowledge Transfer Ladder and Edge Portability](../assets/knowledge-transfer-edge-pipeline.svg)

---

## 2. The 4-Stage Progressive Knowledge Transfer Ladder (100% In-House)

| Stage | Technique | Hardware & Time | What Gets Saved | When to Use |
| :--- | :--- | :--- | :--- | :--- |
| **Stage 1 · Instant** | **Mini-KB + GBNF JSON Grammar** | `0 GPU` · `<10 sec` | `kb.sqlite` + `agent.yaml` | ~70% of enterprise policy QA, extraction, and classification tasks. |
| **Stage 2 · Expert Cloning** | **Golden Few-Shot + KV-Cache Baking** | `0 GPU` · `~5 min` | `examples.jsonl` + pre-compiled `.kv` snapshot | Teaches exact corporate criteria & edge cases; restores in `~20–50 ms` with zero repeated prefill. |
| **Stage 3 · Deep Skill Specialization** | **Teacher → Student Distillation + LoRA** | Apple Silicon (`MLX`) or 1 consumer GPU (`Unsloth`) · `15–45 min` | **15–40 MB LoRA adapter** | High-volume atomic skills where you want a `3B–E4B` model to match a `70B` model's exact style & decision logic. Hot-swaps in `~30–80 ms`. |
| **Stage 4 · Portable Edge Compilation** | **LoRA Merge → `GGUF Q4_K_M` / `OpenVINO INT4` / `ONNX GenAI INT4`** | Local workstation · `~5 min` | Single `~1.5–4 GB` offline artifact | Deploying identical micro-agents to AI PCs (Intel NPU), Jetson Orin, Raspberry Pi 5, or air-gapped field devices. |

> **Sovereignty guarantee:** At Stage 3, `slm-mesh export-lora` exports your human-approved SQLite traces into clean JSONL **inside your own network**. The resulting **25 MB LoRA file** encapsulates your proprietary corporate *know-how* and never touches an external cloud API.

---

## 3. Advanced Enterprise Example (Beyond Reading Emails): Air-Gapped Credit & Compliance Dossier Audit

Email triage is a great energy micro-benchmark, but **`slm-mesh` is designed for multi-step, high-stakes corporate workflows** where cloud data leakage is illegal or unacceptable (FinTech / CNBV / Banking / Healthcare / Industrial Manufacturing).

### Scenario: Automated Audit of an Incoming Vendor / Credit Dossier
Input: **12-page supplier contract (PDF) + electronic invoice (XML/JSON) + compliance checklist.**

```mermaid
flowchart TD
    D["Incoming Dossier<br/>Contract PDF + Invoice XML + Checklist"] --> T0["Tier 0 · Deterministic Fast-Path (2 ms · 0 LLM)<br/>XML schema check · Tax ID &amp; totals math · Missing docs"]
    T0 -->|"Valid structure"| S1["Wake Sector 1: contract-extractor<br/>Nemotron-Bolt E4B / 3B + 22MB Legal LoRA<br/>Extracts penalty clauses, SLA &amp; jurisdiction (GBNF JSON)"]
    S1 -->|"Sleeps (0 W)"| S2["Wake Sector 2: compliance-auditor<br/>3B + Air-Gapped Regulatory Mini-KB (SQLite RRF)<br/>Cross-checks clauses vs internal policies + [doc#chunk] citations"]
    S2 -->|"Confidence &gt;= 0.85 &amp; No Critical Flag"| OK["Approved JSON Audit Dossier<br/>Saved to SQLite · 0 Cloud Egress"]
    S2 -.->|"Critical Discrepancy / Confidence &lt; 0.85"| T2["Wake Tier 2: Compact Local Orchestrator (14B)<br/>Drafts executive remediation memo + calls RBAC MCP ticket tool"]
```

### Real Impact on 1 Full Dossier Audit (Air-Gapped vs. Frontier Cloud)
- **Tier 0** catches math/XML errors in **`2 ms` (`0` LLM tokens)** — failing dossiers never wake an AI model.
- **Sector 1 (`contract-extractor`)** wakes in **`~75 ms`** (KV-snapshot + 22 MB LoRA), extracts strict JSON via GBNF, and goes back to sleep.
- **Sector 2 (`compliance-auditor`)** wakes in **`~65 ms`**, queries only its scoped regulatory mini-KB (`sourcePrefix: "compliance/"`), emits grounded `[policy#chunk]` citations, and goes back to sleep.
- **Tier 2 Orchestrator** wakes **only on flagged exceptions (~15% of dossiers)** and can open an internal remediation ticket strictly through the **RBAC MCP Tool Firewall**.
- **Energy & Sovereignty:** **`~0.045 Wh` total local energy (`~50×` less than multi-call frontier cloud chains), `0 mL` data-center cooling water, `0 bytes` of confidential contracts leaving the company.**

---

## 4. Next-Gen Edge Ecosystem & Hardware Portability

Because every `slm-mesh` micro-agent is a **portable Git folder** (`agent.yaml` + `examples.jsonl` + `kb.sqlite` + optional `adapter.lora`) decoupled from hardware backends, it rides the exact wave of modern edge inference engines and compact tool-calling SLMs:

- **NVIDIA `Nemotron-3.5-Bolt-E4B-4GB`** ([NVIDIA Research](https://research.nvidia.com/labs/nemotron/Nemotron-3.5-Bolt-E4B-4GB/)): Built on Gemma 4 E4B (~8B total, **~4B effective active parameters per token**, **4 GB `Q4_K_M` footprint**, **64K context**), specifically post-trained with RLVR/RLHF for **low-latency multi-turn tool calling**, concise outputs, and speculative decoding (`DFlash`) — an ideal Tier 1 micro-agent engine on laptops, entry GPUs, and Jetson Orin Nano.
- **Intel OpenVINO & `openvino.genai`** ([`openvinotoolkit/openvino`](https://github.com/openvinotoolkit/openvino)): Compiles quantized **INT4/INT8 SLMs and ONNX embedders** to run directly on **Intel NPUs, iGPUs, and CPUs** already installed inside millions of corporate AI PCs, and exposes an OpenAI-compatible server (**OVMS**) compatible out of the box with `slm-mesh`'s zero-dependency `OpenAICompatProvider`.
- **`node-llama-cpp` (GGUF) & `JustVugg/colibri` (Sparse MoE):** Embedded Apple Metal / CUDA / Vulkan / CPU inference with native GBNF grammar enforcement, plus optional local Tier 2 sparse orchestration.
- **One Pack, Every Edge Target:** The exact same micro-agent definition runs on an 8 GB office laptop, an Intel NPU AI PC, a factory-floor Jetson Orin / Raspberry Pi 5, or a branch bank on-prem server — **100% air-gapped**.
