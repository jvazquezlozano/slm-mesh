# Bolt 5 · Local Dark-Mode Studio UI (`127.0.0.1:4100`) & `v0.1.0` Release

## Scope
Build a zero-dependency, 100% air-gapped local web Studio served natively by Node 24 (`packages/studio/`):
- **Loopback-Only Security:** Binds strictly to `127.0.0.1` by default, applies `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, strict offline `Content-Security-Policy` (`default-src 'self'`), and a 64 KB JSON payload cap.
- **Interactive Modules:**
  1. **Cognitive Load Balancer Playground** (Tier 0 / Tier 1 / Tier 2 live dispatch + Green Compute Wh saved).
  2. **3-State Sector Sleep Monitor** (`Hot` / `Warm-Sleep` / `Deep Cold`, active RAM MB, LoRA badges, manual TTL sweep).
  3. **Air-Gapped Hybrid KB Explorer** (`node:sqlite` FTS5 Spanish accent-folding + `Int8` vectors + RRF citations).
  4. **CISO 5-Layer Tool Firewall Probe & Redacted Audit Log** + **1-Click In-House LoRA JSONL Export**.
- **CLI Integration:** `slm-mesh studio [--port 4100]` / `npm run studio`.
- **Release Gate:** All 5 AI-DLC Bolts verified (`100%` passing tests), visual screenshot verified, git tag `v0.1.0` and GitHub Release published.
