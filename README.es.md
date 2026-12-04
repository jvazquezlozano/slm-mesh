# slm-mesh

**Framework local-first, soberano y *Green Compute* de Micro-Agentes y Bases de Conocimiento Híbridas en TypeScript / Node.js.**

> 🌐 **Idioma:** [English (`README.md`)](./README.md) | **Español**  
> 📄 **Tesis de Arquitectura:** [English](./docs/ai-dlc/00-architecture-thesis.md) · [Español](./docs/ai-dlc/00-tesis-arquitectura.md)

> *No necesitas un súper-clúster frontera en la nube evaporando agua de enfriamiento y quemando megawatts para leer un correo, extraer un JSON o consultar un manual interno. Enruta la operación rutinaria mediante un **Balanceador Cognitivo local** que despierta Micro-Agentes especializados `1B–4B` a demanda — mientras los sectores inactivos permanecen apagados a `0 W` y `0 MB RAM`, 100% in-house.*

---

## ¿Por qué `slm-mesh`? (Ejemplo Real: Leer y Clasificar Correos)

Enviar un correo corporativo rutinario (~600 tokens de entrada → 120 tokens JSON de triage) a un clúster frontera en la nube consume **~36× más energía** y evapora agua en data centers — mientras saca correo privado fuera de tu empresa.

![Comparativa Green Compute: Leer y Clasificar Correos Corporativos](./docs/assets/energy-email-triage-chart.svg)

| Carga: Leer y Clasificar 1,000 Correos Corporativos | Perfil de Cómputo | Energía Est. | Agua de Enfriamiento | Fuga de Datos |
| :--- | :--- | ---: | ---: | :---: |
| **LLM Frontera en Nube** | Clúster GPU ~700W + PUE 1.25 + red | **`~444 Wh`** | `~0.8 – 1.2 L` | Nube externa |
| **Orquestador Local `14B` (Nivel 2)** | Solo escalamientos complejos | **`~49 Wh`** (`-89%`) | `0 mL` | **Cero** |
| **Micro-Agente `slm-mesh` `3B` (Nivel 1)** | Wake-on-Skill `3B Q4` (~2s @ 22W) | **`~12.2 Wh`** (`-97.2%`) | `0 mL` | **Cero** |
| **Ruta Determinista `slm-mesh` (Nivel 0)** | Regex / SQLite FTS5 (`0` tokens LLM) | **`<0.1 Wh`** (`-99.9%`) | `0 mL` | **Cero** |

---

## Arquitectura: Balanceador Cognitivo y Sectores Dormidos (*Scale-to-Zero*)

Piensa en **`slm-mesh`** como **NGINX + Serverless Scale-to-Zero + Mixture-of-Experts a nivel de sistema** para agentes locales de IA:

- **Sectores Dormidos (`0 W` / `0 MB RAM`):** Puedes instalar 20 micro-agentes corporativos especializados (`email-triage`, `invoice-extractor`, `legal-qa`, `ciso-audit`, `hr-onboarding`) en una sola máquina de oficina de 8–16 GB. Los sectores que no se usan permanecen completamente apagados en disco.
- **Activación *Wake-on-Skill*:** Cuando llega un evento, el **Balanceador Cognitivo** revisa primero el **Nivel 0** (reglas deterministas / SQLite FTS5). Si realmente se requiere IA, despierta **solo la capa ligera del micro-agente `1B–4B` correspondiente** (prompt + mini-KB + gramática GBNF + LoRA opcional) sobre un modelo base compartido, ejecuta el *skill* y lo vuelve a dormir al vencer el TTL de inactividad.
- **Escalamiento Local Nivel 2:** Solo si la confianza es baja (`< 0.85`) o se requiere planeación multi-paso se despierta un orquestador local compacto (`7B–14B` o MoE ligero como `JustVugg/colibri`) — siempre **100% *air-gapped***.

![Balanceador Cognitivo y Sectores Dormidos Scale-to-Zero](./docs/assets/cognitive-load-balancer.svg)

```mermaid
flowchart LR
    E["Evento Entrante<br/>(ej. Leer Correo)"] --> LB["Balanceador Cognitivo<br/>Router de Complejidad y Skill"]
    LB -->|"~30% regla determinista"| T0["Nivel 0 · Cero-LLM<br/>Regex / SQLite FTS5<br/>(&lt;0.001 Wh)"]
    LB -->|"~55–60% skill rutinario"| T1["Nivel 1 · Wake-on-Skill<br/>Micro-Agente 3B + GBNF<br/>(~0.012 Wh)"]
    LB -.->|"~10–15% baja confianza"| T2["Nivel 2 · Orquestador Local<br/>7B–14B / colibri<br/>(Estado SQLite Compartido)"]
    T1 -.->|"TTL de inactividad"| Z["Sector Dormido<br/>0 W · 0 MB RAM"]
    T1 --> FW["Tool Firewall MCP (RBAC)<br/>Allowlist · JSON Schema · Sandbox"]
```

### Resolviendo el *Cold Start*: Ciclo de Vida de 3 Estados (`<150 ms` en uso real)

*Scale-to-zero* solo funciona en producción si despertar un sector dormido se siente instantáneo. En lugar de recargar gigabytes por agente, `slm-mesh` combina **1 solo modelo base compartido (`mmap`)**, ***overlays* de kilobytes por sector**, **snapshots pre-compilados de KV-Cache (`.kv`)**, **pre-calentamiento especulativo durante Nivel 0** y **activación *lazy* de MCPs**:

| Estado del Sector | Ventana Inactiva | Huella de RAM y Energía | Tiempo de Despertar |
| :--- | :--- | :--- | ---: |
| **Hot** | `0 – 60 s` | Contexto activo + KV prefix en RAM | **`~5 – 15 ms`** |
| **Warm-Sleep (`mmap`)** | `1 – 15 min` | `0` procesos MCP · `0` contextos · `mmap` en *page cache* del SO (se libera solo si otra app pide RAM) | **`~50 – 180 ms`** |
| **Deep Cold** | `> 15 min` | **`0 W` · `0 MB RAM`** | **`~0.6 – 1.4 s`** (SSD NVMe) |

---

## Transferencia de Conocimiento *In-House* y Portabilidad *Edge*

¿Cómo le transmites el conocimiento propietario de tu empresa a un SLM compacto (`1B–E4B`) sin reentrenamiento en la nube — y corres el mismo micro-agente en laptops, NPUs Intel y equipos *edge* industriales?

- **Escalera Progresiva de 4 Niveles:** Arranca en **Nivel 1** (Mini-KB Híbrida + gramática GBNF al instante, `0 GPU`, `<10s`), escala a **Nivel 2** (*Golden Few-Shot* compilado en snapshots `.kv` en disco, `~5 min`), opcionalmente corre **Nivel 3** (**LoRA de 15–40 MB** 100% offline vía MLX/Unsloth desde `slm-mesh export-lora`) y exporta en **Nivel 4** (`GGUF Q4_K_M` / `OpenVINO INT4` / `ONNX GenAI INT4`) para hardware *edge* sin internet.
- **Más Allá de Correos — Caso Empresarial Avanzado:** **Auditoría *Air-Gapped* de Expediente de Crédito y Cumplimiento** (Nivel 0 validación XML/RFC en `2 ms` → Sector 1 Extractor Legal con LoRA de 22 MB → Sector 2 Auditor Normativo con Mini-KB y citas `[politica#chunk]` → Nivel 2 solo en hallazgos críticos) en **`~0.045 Wh` totales** (`~50×` menos energía que cadenas en nube, `0` fuga de datos).
- **Listo para el Ecosistema *Edge* Moderno:** Pensado para SLMs de *tool calling* como **NVIDIA `Nemotron-3.5-Bolt-E4B-4GB`** (~4B parámetros activos efectivos, 4 GB `Q4_K_M`, 64K contexto) y motores locales como **`node-llama-cpp`** (Metal/CUDA/Vulkan/CPU), **Intel OpenVINO (`openvino.genai` / OVMS en NPU/iGPU/CPU Intel)** y **`JustVugg/colibri`**.

![Escalera de Transferencia de Conocimiento In-House y Portabilidad Edge](./docs/assets/knowledge-transfer-edge-pipeline.svg)

### Graduación Neuro-Simbólica: Más Rápido y Más Verde Cada Mes

A diferencia de las facturas cloud que solo suben, en `slm-mesh` los patrones verificados descienden progresivamente — de **Nivel 2** (`14B` / `colibri` Teacher offline y *data augmentation*) → **Nivel 1** (`3B–E4B` + LoRA `25 MB`) → **Nivel 0.5** (`~22 ms` ONNX `INT8` con *pointer slicing* y `0%` *digit drift*) → **Nivel 0** (reglas simbólicas auditables, `<1 ms`, `0` tokens LLM, inspirado en [ANDRE, arXiv:2605.04193](https://arxiv.org/abs/2605.04193)).

![Curva de Graduación Neuro-Simbólica](./docs/assets/neuro-symbolic-graduation-curve.svg)

Guía técnica completa: [Español (`03-transferencia-conocimiento-y-edge.md`)](./docs/ai-dlc/03-transferencia-conocimiento-y-edge.md) · [English (`03-knowledge-transfer-and-edge.md`)](./docs/ai-dlc/03-knowledge-transfer-and-edge.md)

---

## Principios Clave

1. **Regla de 2 Partes (*Zero-Bloat*):** Sin Ollama, sin Python, sin Docker y sin bases vectoriales externas. Construido sobre **1 SLM GGUF cuantizado embebido** (`node-llama-cpp` con **GBNF JSON Schema**) + **1 micro-embedder ONNX `int8`** + **`node:sqlite` nativo de Node 24 (FTS5)**.
2. **Balanceo Cognitivo y *Scale-to-Zero*:** Los micro-agentes inactivos consumen `0 W` y `0 MB RAM`; el Nivel 0 evita despertar el modelo cuando una regla determinista basta.
3. **Soberanía 100% *In-House*:** Documentos, prompts, ejemplos dorados, trazas MCP y datasets exportados para LoRA viven estrictamente en tu red o máquina.
4. **Telemetría *Green Compute* de Serie:** Cada corrida reporta latencia (`ttftMs`, `tokensPerSec`) y ahorro energético transparente (`Wh`) frente a nube frontera.
5. **Seguridad desde el Núcleo (AI-DLC):** Construido con **AI-DLC** (*Inception → Bolts → Operations*), con [Threat Model](./docs/ai-dlc/02-threat-model.md), [ADRs](./docs/ai-dlc/01-adrs.md) y *Tool Firewall* RBAC para servidores MCP.

---

## Estado de Construcción (Bolts AI-DLC — `v0.2.0` Completo)

- [x] **Bolt 1 · Runtime Providers, Telemetría *Green Compute* y CLI Doctor** *(publicado)*
- [x] **Bolt 2 · Base de Conocimiento Híbrida Air-Gapped (`node:sqlite` FTS5 + Vectores `Int8` + RRF + `eval`)** *(publicado)*
- [x] **Bolt 3 · Balanceador Cognitivo, Sectores *Scale-to-Zero* de 3 Estados, Orquestador y Exportación LoRA JSONL** *(publicado)*
- [x] **Bolt 4 · Cliente MCP Nativo (`stdio` + Streamable HTTP, *Lazy* TTL) y *Tool Firewall* RBAC de 5 Capas** *(publicado)*
- [x] **Bolt 5 · Studio UI Local Dark-Mode (`127.0.0.1:4100`, Zero-Bloat Air-Gapped) y Release `v0.1.0`** *(publicado)*
- [x] **Bolt 6 · Workspace Persistente Sin Hardcode (`mesh.json`), Extractores (`.csv/.html/.pdf`), Indexación Resumible Ante Apagones (Barra 10–100% CPU + ETA) y Extracción Nivel 0.5** *(publicado)*
- [x] **Bolt 7 · API Headless de Producción (`slm-mesh serve` + Fachada OpenAI `/v1/chat/completions` + *TTL Reaper* en Background + Generador `systemd`/`launchd`)** *(publicado)*
- [x] **Bolt 8 · *In-House Training Lab* (Síntesis Teacher `colibri`, *Data Augmentation* en 4 Ejes, Cola HITL, Bundles `mlx-lm`/`Unsloth`/`OpenVINO`/`ONNX`, Compuerta A/B y Graduación Neuro-Simbólica)** *(publicado)*
- [x] **Bolt 9 · Studio UI Modular Sin Hardcode `v0.2.0` (6 Vistas: Overview · Runtime · KB e Indexador Resumible · Constructor de Sectores · Training Lab · MCP & CISO) y Release `v0.2.0`** *(publicado)*

---

## Workbench Conversacional y Sleep-Time LoRA (`v0.4.0` · 0% Hardcode)

Levanta un workspace limpio persistente (`mesh.json` + `.slm-mesh/*.sqlite`) con **0 agentes** — arrastra carpetas o archivos directo a la **Base de Conocimientos** del sidebar (con barra `10%–100%` CPU), chatea en **Markdown puro** (con **preview HTML en `<iframe>` sandboxed**), o describe lo que necesitas para que el **✨ Meta-Arquitecto** diseñe micro-agentes con contratos flexibles (`Markdown+HTML` o `JSON` estricto), exportación condicional (`none` / `.md` / `.json` / `.csv` / `.html`), **foquitos en vivo Wake-on-Skill** (`HOT` / `WARM` / `COLD · 0 MB`), **MCP lazy**, y **Sleep-Time LoRA Trainer estilo iPhone** (entrena por micro-chunks en ratos inactivos, pausa al instante si chateas en equipos de 8 GB, reanuda desde checkpoint SQLite, pasa A/B Gate y hace hot-swap nativo de adaptadores `.gguf` en `llama-server /lora-adapters`):

![slm-mesh Workbench Conversacional de Agentes Locales v0.4.0](./docs/assets/studio-ui-preview.png)

### Prueba de Fuego en Hardware Real (Apple M2 · 8 GB RAM Unificada · 0 Mocks)

Probado 100% offline en una **Mac Apple M2 de 8 GB** corriendo `llama.cpp` Metal + `Qwen2.5-3B-Instruct-Q4_K_M.gguf` (`ctx=4096`) + `slm-mesh` (`node:sqlite` FTS5/Int8):

- **Huella combinada real:** **`2.38 GB RSS`** (`2,274 MB` SLM Metal + `103 MB` Node 24/SQLite)
- **Graduación Simbólica Tier 0.5 (`CVE-2026-41209 · CVSS 9.8`):** **`8 ms`** HTTP, `0` tokens LLM, `0%` digit drift
- **Tier 1 KB Bilingüe + JSON GBNF (`Qwen2.5-3B`):** **`171 ms` TTFT en caliente**, **`29–34.1 tok/s`**, **`100%` (5/5) JSON Schema válido**, **`94.5%–95.9%` ahorro energético** frente a nube frontera (`18W` SoC local)

---

## Inicio Rápido (Node 22.6+ / Node 24)

Cero bloat de npm — **`0` dependencias externas en `package.json`**:

```bash
git clone https://github.com/jvazquezlozano/slm-mesh.git
cd slm-mesh

# 1. Opcional: levanta un motor GGUF local real (ej. llama-server en Metal/CUDA/CPU)
llama-server -m ~/.slm-mesh/models/Qwen2.5-3B-Instruct-Q4_K_M.gguf -c 4096 -ngl 99 --port 8080

# 2. Levanta el Workbench Studio + API de Producción /v1/* en http://127.0.0.1:4100
node packages/cli/src/index.ts serve --workspace ./mi-workspace

# O corre solo API Headless (expone /v1/chat/completions compatible con OpenAI + /v1/models)
node packages/cli/src/index.ts serve --workspace ./mi-workspace --headless

# Genera el servicio endurecido de sistema operativo (Linux systemd o macOS launchd)
node packages/cli/src/index.ts service-file --workspace ./mi-workspace

# Suite completa de pruebas unitarias, protocolo, entrenamiento Sleep-Time, workbench y seguridad (38/38 en verde)
npm test
```

---

## Documentación (AI-DLC)

- **Tesis de Arquitectura:** [English (`00-architecture-thesis.md`)](./docs/ai-dlc/00-architecture-thesis.md) | [Español (`00-tesis-arquitectura.md`)](./docs/ai-dlc/00-tesis-arquitectura.md)
- **Decisiones de Arquitectura (ADRs):** [`docs/ai-dlc/01-adrs.md`](./docs/ai-dlc/01-adrs.md)
- **Modelo de Amenazas (CISO):** [`docs/ai-dlc/02-threat-model.md`](./docs/ai-dlc/02-threat-model.md)
- **Especificación Bolt 1:** [`docs/ai-dlc/bolts/bolt-01-runtime-and-cli.md`](./docs/ai-dlc/bolts/bolt-01-runtime-and-cli.md)
- **Especificación Bolt 2:** [`docs/ai-dlc/bolts/bolt-02-hybrid-kb.md`](./docs/ai-dlc/bolts/bolt-02-hybrid-kb.md)
- **Especificación Bolt 3:** [`docs/ai-dlc/bolts/bolt-03-cognitive-load-balancer-and-agents.md`](./docs/ai-dlc/bolts/bolt-03-cognitive-load-balancer-and-agents.md)
- **Especificación Bolt 4:** [`docs/ai-dlc/bolts/bolt-04-mcp-and-tool-firewall.md`](./docs/ai-dlc/bolts/bolt-04-mcp-and-tool-firewall.md)
- **Especificación Bolt 5:** [`docs/ai-dlc/bolts/bolt-05-studio-ui-and-release.md`](./docs/ai-dlc/bolts/bolt-05-studio-ui-and-release.md)

---

## Licencia

MIT — [Julio Vázquez Lozano](https://github.com/jvazquezlozano)
