# Bolt 9 · Zero-Hardcode Modular Studio UI (`v0.2.0`) Mounted on `slm-mesh serve`

## Scope
Eliminate 100% of hardcoded demo data from `packages/studio/` and mount a modular 6-view dark-mode control plane directly on `startProductionServer` (`slm-mesh serve`):
1. **Overview & Playground:** Live KPIs (Active/Dormant sectors, real OS RSS MB, Green Compute Wh saved, Hybrid KB chunks, CISO Firewall blocks), interactive Tier 0/0.5/1/2 dispatch, 3-state Sector Sleep Monitor, and optional external template loader (`templates/*.json`) when starting clean.
2. **Runtime & Models:** Persistent `mesh.json` editor for Tier 1 SLM & Tier 2 Local Orchestrator (`embedded-llama`, `openai-compat` for OpenVINO/colibri/llama-server, or `mock`).
3. **Knowledge Base & Resumable Indexer:** Embedder & chunking/RRF settings, crash-safe local folder indexer with live **10%–100% CPU resource slider, ETA, Pause/Resume**, direct text ingestion, and Hybrid RRF search with citations.
4. **Sector Builder (CRUD):** Create, edit, and delete any micro-agent sector (principles, triggers, KB namespace, Tier 0.5 pointer-slicing patterns, GBNF JSON Schema, TTLs, LoRA path) persisted atomically to `mesh.json`.
5. **In-House Training Lab:** HITL Trace Curation Queue (filter & approve/reject), offline bundle generator (`mlx-lm`, `unsloth-cuda`, `openvino-int4`, `onnx-mnr-embedder`), Neuro-Symbolic Graduation candidate detector, and LoRA JSONL download.
6. **MCP Servers & CISO Audit:** Register/delete real `stdio` / `Streamable HTTP` MCP servers, run `tools/list` discovery, and view redacted CISO audit trail.

## Verification Gate
- `npm test` passes all Bolts 1–9 (`100%` green, 0 external dependencies).
- Fresh Studio workspace boots with `0` sectors (zero-hardcode invariant verified).
- Live screenshot of `v0.2.0` Studio captured and visually verified.
- Package bumped to `v0.2.0`, tagged, and published as GitHub Release `v0.2.0`.
