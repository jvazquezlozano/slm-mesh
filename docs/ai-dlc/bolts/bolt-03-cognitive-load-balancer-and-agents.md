# Bolt 3 · Cognitive Load Balancer, 3-State Sector Lifecycle, Orchestrator & LoRA Export

## Scope
Implement the core **System-Level Sparse Activation** engine (`packages/core/src/mesh/`):
- **Cognitive Load Balancer (`CognitiveLoadBalancer`):**
  - **Tier 0 Deterministic Fast-Path:** Executes regex/header/validator rules in `<2 ms` with `0` LLM tokens — never wakes a neural model when deterministic logic suffices.
  - **Tier 1 Wake-on-Skill:** Wakes **only** the matched `1B–E4B` micro-agent sector while sibling sectors remain `deep-cold` (`0 W / 0 MB`), scopes queries to that sector's Mini-KB (`sourcePrefix`), injects golden few-shot examples, and validates GBNF JSON output.
  - **Tier 2 Local Escalation:** Automatically wakes the compact local orchestrator (`7B–14B`) if Tier 1 output fails JSON schema validation or reports `confidence < threshold` (default `0.85`).
- **3-State Sector Sleep Lifecycle (`SectorLifecycleManager`):**
  - Enforces deterministic TTL transitions: `deep-cold` → `hot` → `warm-sleep` (evicting active contexts/MCP handles) → `deep-cold` (`0 W / 0 MB`), tracking wake counts, latencies, KV-snapshot restores, and LoRA overlay loads.
- **Declarative Multi-Sector Pipeline:** Chains specialized micro-agents with shared SQLite state and strict `maxHops` loop protection.
- **In-House LoRA Dataset Export (`SqliteTraceStore` + `export-lora`):** Captures traces locally in `node:sqlite` and exports approved high-confidence runs into ChatML JSONL ready for offline **MLX / Unsloth / HuggingFace** LoRA fine-tuning.

## Verification Gate
- `npm test` passes Bolt 1 + Bolt 2 + Bolt 3 unit tests (`100%` green, zero external dependencies).
- `npm run demo:mesh` demonstrates Tier 0 fast-path, Tier 1 selective wake (with sibling sectors asleep), Tier 2 escalation, TTL sleep transitions, and JSONL LoRA export.
