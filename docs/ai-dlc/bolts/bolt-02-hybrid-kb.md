# Bolt 2 · Air-Gapped Hybrid Knowledge Base (`node:sqlite` FTS5 + `Int8` Vectors + RRF)

## Scope
Build a 100% air-gapped, zero-external-database Hybrid Knowledge Base stored in a single local SQLite file using Node 24's built-in `node:sqlite`:
- **Lexical Retrieval:** SQLite `FTS5` with `unicode61 remove_diacritics 2` (native Spanish accent-folding: `"política"` ↔ `"politica"`).
- **Dense Vector Retrieval:** L2-normalized vectors symmetrically quantized from `Float32` → `Int8` (`4×` smaller BLOBs, `>0.99` cosine fidelity).
- **Hybrid Fusion:** Reciprocal Rank Fusion (`RRF`, `k = 60`) merging lexical BM25 + dense vector rankings with traceable `[source#chunk]` citations.
- **Embedder Abstraction:** Single ~120 MB embedded ONNX `int8` provider (`multilingual-e5-small` via optional `@huggingface/transformers`) + zero-download `DeterministicHashEmbedder` for offline CI & dry-runs.
- **Safety Invariants:**
  - `kb_meta` embedding-drift guard (refuses to silently mix vectors from mismatched embedder IDs or dimensions).
  - SHA-256 incremental deduplication (unchanged files skipped; updated files atomically replaced).
  - Safe FTS5 query sanitization (punctuation/operators cannot crash SQLite FTS5).
- **Built-in Evaluation (`slm-mesh eval`):** Measures `Recall@K`, `MRR`, `HitRate@1`, and latency against golden datasets.

## Verification Gate
- `npm test` passes Bolt 1 + Bolt 2 unit tests (`100%` green, zero external DBs).
- `npm run demo:kb` demonstrates ingestion, SHA-256 dedupe, Spanish accent-folded FTS5 + `Int8` vector RRF retrieval with citations, and golden evaluation metrics.
