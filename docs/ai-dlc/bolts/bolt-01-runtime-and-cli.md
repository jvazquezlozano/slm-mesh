# Bolt 01 Spec — Foundation, SLM Runtime Abstraction, Green Telemetry & CLI Doctor

## Objective
Establish the clean TypeScript/Node 24 repository structure, AI-DLC documentation, pluggable local inference runtime (`MockSlmProvider`, `OpenAICompatProvider`, and lazy `EmbeddedLlamaProvider` for `node-llama-cpp` + GBNF JSON Schema constraints), Green-Compute energy telemetry, and the `slm-mesh` CLI (`doctor`, `init`, `demo-runtime`).

## Acceptance Criteria (Verification Gate)
1. `npm test` passes 100% with zero external network calls or downloaded weights required in CI.
2. `OpenAICompatProvider` parses SSE streaming chunks (`data: {...}\n\n` + `[DONE]`), enforces timeouts, and reports accurate `ttftMs` and `tokensPerSec` against a real local HTTP test server.
3. `GreenComputeTelemetry` computes conservative local vs. frontier-cloud Wh estimates and savings ratio transparently.
4. `slm-mesh doctor` inspects Node version, native `node:sqlite` + FTS5 availability, hardware RAM/CPU, model cache directory, and local inference ports cleanly.
5. `slm-mesh init` scaffolds a minimal, clean `mesh.yaml` and example micro-agent spec without overwriting existing files unless requested.
