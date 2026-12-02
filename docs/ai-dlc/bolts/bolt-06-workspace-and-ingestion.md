# Bolt 6 · Zero-Hardcode Persistent Workspace (`mesh.json`), Pluggable Extractors, Async KB Queue & Tier 0.5 Single-Pass Extraction

## Scope
Transition `slm-mesh` from an in-memory demo into a persistent, 100% domain-agnostic local workspace engine (`v0.2.0` foundation):
- **Pluggable Document Extractors (`packages/core/src/kb/extractors.ts`):** Clean zero-dependency extraction for `.md`, `.txt`, `.json`, `.csv`, `.tsv`, `.html`, and `.pdf` (cascading `pdftotext` when present + lightweight native TS PDF text stream extractor that safely rejects scanned/binary garbage).
- **Async KB Ingestion Queue (`packages/core/src/kb/ingestionQueue.ts`):** Non-blocking background ingestion for directories and uploaded text buffers with live job progress (`queued → running → completed | failed`) and namespace (`sourcePrefix`) tagging.
- **Tier 0.5 Single-Pass Extractor (`packages/core/src/mesh/tier05Extractor.ts`):** Exact pointer-slicing extraction (`input.slice(start, end) === span.text` → `0%` digit drift) with declarative entity extractors + pluggable `OnnxGlinerExtractor` slot and auditable symbolic rules evaluated BEFORE waking Tier 1 generative SLMs.
- **Persistent `WorkspaceManager` (`packages/core/src/workspace/`):** Atomic disk persistence (`mesh.json` + `.slm-mesh/kb.sqlite` + `.slm-mesh/traces.sqlite`), zero hardcoded sectors, full CRUD for sectors/pipelines/MCPs/runtime/KB config, and optional external blueprints in `templates/` (`blank`, `marketing`, `support`, `devops`).

## Verification Gate
- `npm test` passes Bolt 1–6 tests (`100%` green, zero external dependencies).
- Reopening a workspace from disk restores all created sectors, KB chunks, and configuration intact.
- Default `blank` workspace boots with `0` sectors and `0` docs (zero hardcode invariant).
- Tier 0.5 spans strictly satisfy `input.slice(span.start, span.end) === span.text` (`0%` substring mutation).
