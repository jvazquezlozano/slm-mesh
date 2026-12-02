# Threat Model — `slm-mesh` (Local Agents, Hybrid KB & MCPs)

Even in 100% air-gapped local deployments, autonomous agents executing tools introduce real security risks. `slm-mesh` enforces security by design across five threat surfaces:

| Threat ID | Surface | Attack / Failure Scenario | Control in `slm-mesh` |
| :--- | :--- | :--- | :--- |
| **TM-01** | **Prompt Injection → Tool Escalation** | Malicious text inside an ingested PDF instructs a read-only researcher micro-agent to invoke a write/shell MCP tool. | Deterministic **RBAC Tool Firewall**: micro-agents only see and execute tools explicitly listed in their `allowed_tools` allowlist. |
| **TM-02** | **Path Traversal in Local File Tools** | Crafted tool argument (`../../.ssh/id_rsa` or `/etc/passwd`) attempts to read outside the workspace. | Canonical path resolution (`path.resolve` + `realpath`) enforcing strict containment inside configured workspace roots. |
| **TM-03** | **SSRF via Local/Optional HTTP Tools** | Agent tool fetches cloud metadata (`169.254.169.254`) or internal RFC1918 endpoints. | Default-deny private IPv4/IPv6 CIDR and loopback guard on any outbound HTTP skill (disabled completely in strict air-gapped mode). |
| **TM-04** | **Secret Leakage in Logs & LoRA Exports** | Tokens, API keys, or PII appear in SQLite execution traces or exported JSONL fine-tuning datasets. | Automatic regex/entropy secret redactor applied before writing audit logs or exporting LoRA training datasets. |
| **TM-05** | **Runaway Loops / Resource Exhaustion** | Cyclic handoffs between micro-agents burn CPU/RAM indefinitely. | Hard `max_hops`, per-agent token budgets, and per-call wall-clock timeouts enforced deterministically by the orchestrator. |
