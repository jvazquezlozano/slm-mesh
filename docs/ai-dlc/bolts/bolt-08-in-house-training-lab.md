# Bolt 8 · In-House Training Lab (Local Teacher Synthesis, 4-Axis Data Augmentation, HITL Queue, Offline LoRA/ONNX Bundles, A/B Gate & Neuro-Symbolic Graduation)

## Scope
Close the entire 100% air-gapped knowledge transfer and continuous improvement loop (`packages/core/src/training/`):
- **HITL Trace Curation Queue (`SqliteTraceStore`):** List, filter (`onlyEscalated`, `onlyUnapproved`, `sectorId`), edit JSON outputs, attach human feedback notes, and approve/reject traces persisted in `.slm-mesh/traces.sqlite`.
- **Self-Improving Skill Proposal (Principles > Rules):** Convert a human feedback note on a trace into a reviewable principle-edit proposal (`systemPrompt` diff) + golden regression test case.
- **Offline Local Teacher Synthesis & 4-Axis Data Augmentation:** Wake a large local Teacher (e.g. `JustVugg/colibri` NVMe MoE) over scoped Mini-KB chunks + sector principles to synthesize schema-validated training pairs across 4 robustness axes (`noisy-real-world`, `boundary-low-confidence`, `adversarial-injection`, `onnx-contrastive`), discarding any invalid JSON automatically.
- **Reproducible Offline Training Bundle Generator:** Validates 100% JSON schema conformance, deduplicates by SHA-256, splits `85% train / 15% valid`, and writes self-contained bundles to `.slm-mesh/training/<sector>/<runId>/` for:
  - Apple Silicon (`mlx-lm`)
  - NVIDIA GPU (`unsloth-cuda` + `convert-lora-to-gguf`)
  - Intel NPU/CPU (`openvino-int4` via `optimum-cli`)
  - Domain ONNX Embedder (`onnx-mnr-embedder` contrastive fine-tune)
- **A/B Benchmark Gate:** Quantitative side-by-side comparison (`Base SLM` vs `Candidate / Base+LoRA`) on `schemaValidPct`, `fieldAccuracyPct`, `avgLatencyMs`, and `avgLocalWh` before promotion.
- **Neuro-Symbolic Rule Graduation Detector:** Scans approved traces + Tier 0.5 extracted spans to propose auditable `SymbolicRuleSpec` candidates when consistency meets threshold (`>= 95%`), graduating repetitive Tier 1 decisions down to `<22 ms` Tier 0.5 / `<1 ms` Tier 0.

## Verification Gate
- `npm test` passes Bolt 1–8 (`100%` green, zero external dependencies).
- Real disk bundles verified for all 4 training backends, A/B gate blocks regressions, and `/v1/training/*` HTTP routes pass integration tests.
