# Transferencia de Conocimiento *In-House*, Caso Empresarial Avanzado y Portabilidad *Edge*

> 🌐 **Idioma:** [English (`03-knowledge-transfer-and-edge.md`)](./03-knowledge-transfer-and-edge.md) | **Español**

Una pregunta clave al construir con modelos pequeños locales (`1B–4B`) es:
**"¿Cómo le transmitimos el conocimiento propietario de nuestra empresa a un modelo pequeño de forma rápida, fácil y sin clústeres GPU de \$40,000 — y cómo portamos esos micro-agentes a laptops, NPUs y dispositivos *edge*?"**

---

## 1. Separando los Dos Modelos: ONNX de Embeddings vs. SLM de Inferencia

En `slm-mesh` jamás pierdes tiempo entrenando lo que no necesita entrenamiento:

1. **El modelo ONNX `int8` de embeddings (~120 MB — ej. `multilingual-e5-small`):**
   - Para el **~95% de las empresas, jamás necesitas reentrenar sus pesos.** El conocimiento nuevo de tu organización entra a la Base de Conocimiento Híbrida (`node:sqlite` FTS5 + vectores `Int8` + RRF) en **milisegundos** con `slm-mesh ingest`, sin usar GPU.
   - Solo para vocabularios hiper-técnicos (códigos clínicos propietarios o catálogos industriales únicos) puedes correr un *fine-tuning* contrastivo de 10 minutos sobre pares `(pregunta, pasaje)` exportados de `slm-mesh` y re-exportar a ONNX `int8`.
2. **El SLM de Inferencia (`GGUF Q4` / `OpenVINO INT4` / `ONNX GenAI INT4`):**
   - En lugar de pre-entrenamientos millonarios, `slm-mesh` aplica una **Escalera Progresiva de 4 Niveles de Transferencia de Conocimiento** — te detienes en cuanto `slm-mesh eval` supera tu precisión objetivo (ej. `>95%`).

![Escalera de Transferencia de Conocimiento In-House y Portabilidad Edge](../assets/knowledge-transfer-edge-pipeline.svg)

---

## 2. Escalera Progresiva de 4 Niveles (100% *In-House*)

| Nivel | Técnica | Hardware y Tiempo | Qué se Guarda | Cuándo Usarlo |
| :--- | :--- | :--- | :--- | :--- |
| **Nivel 1 · Instantáneo** | **Mini-KB + Gramática GBNF** | `0 GPU` · `<10 seg` | `kb.sqlite` + `agent.yaml` | Resuelve ~70% de consultas de políticas, extracción a JSON y clasificación. |
| **Nivel 2 · Clonación de Criterio** | ***Golden Few-Shot* + *KV-Cache Baking*** | `0 GPU` · `~5 min` | `examples.jsonl` + snapshot `.kv` en disco | Enseña el criterio exacto de tu experto humano; restaura en `~20–50 ms` sin repetir *prefill*. |
| **Nivel 3 · Especialización Profunda** | **Destilación *Teacher → Student* + LoRA** | Apple Silicon (`MLX`) o 1 GPU de consumo (`Unsloth`) · `15–45 min` | **Adaptador LoRA de `15–40 MB`** | *Skills* de alto volumen donde un `3B–E4B` iguala el criterio de un `70B`. Intercambio en RAM en `~30–80 ms`. |
| **Nivel 4 · Compilación a *Edge*** | **Merge LoRA → `GGUF Q4_K_M` / `OpenVINO INT4` / `ONNX GenAI INT4`** | Estación local · `~5 min` | 1 solo paquete offline de `~1.5–4 GB` | Desplegar el mismo micro-agente en AI PCs (Intel NPU), Jetson Orin, Raspberry Pi 5 o equipos sin internet. |

> **Garantía de soberanía:** En el Nivel 3, `slm-mesh export-lora` exporta tus trazas aprobadas en SQLite a JSONL limpio **dentro de tu propia red**. El archivo **LoRA de 25 MB** encapsula tu *know-how* corporativo secreto y jamás sale a una API externa.

---

## 3. Caso Empresarial Avanzado (Más Allá de Leer Correos): Auditoría *Air-Gapped* de Expediente de Crédito y Cumplimiento

Leer correos es excelente para visualizar energía en 5 segundos, pero **`slm-mesh` está diseñado para flujos corporativos críticos multi-etapa** donde filtrar datos a la nube es ilegal o inaceptable (FinTech / CNBV / Banca / Salud / Manufactura).

### Escenario: Auditoría Automatizada de Expediente de Proveedor / Crédito
Entrada: **Contrato PDF de 12 páginas + factura electrónica CFDI (XML/JSON) + checklist normativo.**

```mermaid
flowchart TD
    D["Expediente Entrante<br/>Contrato PDF + CFDI XML + Checklist"] --> T0["Nivel 0 · Ruta Determinista (2 ms · 0 LLM)<br/>Esquema XML · RFC y sumas matemáticas · Faltantes"]
    T0 -->|"Estructura válida"| S1["Despierta Sector 1: contract-extractor<br/>Nemotron-Bolt E4B / 3B + LoRA Legal 22MB<br/>Extrae penalizaciones, SLA y jurisdicción (JSON GBNF)"]
    S1 -->|"Vuelve a dormir (0 W)"| S2["Despierta Sector 2: compliance-auditor<br/>3B + Mini-KB Normativa Air-Gapped (SQLite RRF)<br/>Cruza cláusulas vs políticas internas + citas [doc#chunk]"]
    S2 -->|"Confianza &gt;= 0.85 y sin hallazgo crítico"| OK["Dictamen JSON Aprobado<br/>Guardado en SQLite · 0 Fuga a Nube"]
    S2 -.->|"Discrepancia Crítica / Confianza &lt; 0.85"| T2["Despierta Nivel 2: Orquestador Local (14B)<br/>Redacta remediación ejecutiva + abre ticket vía Tool Firewall MCP"]
```

### Impacto Real en 1 Expediente Completo (*Air-Gapped* vs. Nube Frontera)
- **Nivel 0** detecta errores de RFC/sumas/XML en **`2 ms` (`0` tokens LLM)** — expedientes incompletos ni siquiera despiertan IA.
- **Sector 1 (`contract-extractor`)** despierta en **`~75 ms`** (snapshot KV + LoRA de 22 MB), extrae JSON estricto por GBNF y vuelve a dormir.
- **Sector 2 (`compliance-auditor`)** despierta en **`~65 ms`**, consulta solo su mini-KB normativa (`sourcePrefix: "compliance/"`), entrega citas exactas `[politica#chunk]` y vuelve a dormir.
- **Nivel 2 (Orquestador Local)** solo despierta en excepciones críticas (~15% de expedientes) y abre tickets internos exclusivamente mediante el ***Tool Firewall* RBAC de MCP**.
- **Energía y Soberanía:** **`~0.045 Wh` totales en local (`~50×` menos que cadenas multi-llamada en nube frontera), `0 mL` de agua evaporada, `0 bytes` de contratos confidenciales saliendo de la empresa.**

---

## 4. Ecosistema *Edge* de Nueva Generación y Portabilidad Real

Porque cada micro-agente de `slm-mesh` es **una carpeta portable en Git** (`agent.yaml` + `examples.jsonl` + `kb.sqlite` + `adapter.lora` opcional) desacoplada del motor de inferencia, aprovecha directamente lo más avanzado del ecosistema *edge* abierto:

- **NVIDIA `Nemotron-3.5-Bolt-E4B-4GB`** ([NVIDIA Research](https://research.nvidia.com/labs/nemotron/Nemotron-3.5-Bolt-E4B-4GB/)): Construido sobre Gemma 4 E4B (~8B totales, **~4B parámetros efectivos activos por token**, huella de **4 GB en `Q4_K_M`**, **64K de contexto**), post-entrenado con RLVR/RLHF específicamente para **tool calling multi-turno de baja latencia**, respuestas concisas y decodificación especulativa (`DFlash`) — motor ideal para micro-agentes Nivel 1 en laptops, GPUs de entrada y Jetson Orin Nano.
- **Intel OpenVINO y `openvino.genai`** ([`openvinotoolkit/openvino`](https://github.com/openvinotoolkit/openvino)): Compila y ejecuta **SLMs INT4/INT8 y modelos ONNX** directo sobre **NPUs, iGPUs y CPUs Intel** que ya viven en millones de PCs corporativas, y expone un servidor OpenAI-compatible (**OVMS**) listo para conectarse hoy mismo con el `OpenAICompatProvider` sin dependencias de `slm-mesh`.
- **`node-llama-cpp` (GGUF) y `JustVugg/colibri` (MoE Esparso):** Inferencia embebida sobre Apple Metal / CUDA / Vulkan / CPU con gramáticas GBNF nativas, más orquestación esparsa local opcional en Nivel 2.
- **Un Paquete, Cualquier Dispositivo *Edge*:** Exactamente la misma definición de micro-agente corre en una laptop de oficina de 8 GB, una AI PC con NPU Intel, un Jetson Orin / Raspberry Pi 5 en planta industrial o un servidor *on-prem* de sucursal bancaria — **100% *air-gapped***.
