# Tesis de Arquitectura — `slm-mesh`
## *Por qué el futuro operativo de la IA corporativa no son modelos gigantes en la nube, sino Balanceadores Cognitivos locales que despiertan Micro-Agentes a demanda*

> 🌐 **Idioma:** [English (`00-architecture-thesis.md`)](./00-architecture-thesis.md) | **Español**

**Autor:** Julio Vázquez Lozano (`github.com/jvazquezlozano`)  
**Documento:** `docs/ai-dlc/00-tesis-arquitectura.md`

---

## 1. El Problema: Sobredimensionamiento Cognitivo, Fuga de Soberanía y Costo Ambiental Innecesario

Hoy la industria empuja una premisa económicamente y físicamente absurda: contratar membresías caras y pagar APIs de modelos frontera gigantescos (cientos de miles de millones de parámetros que "saben de todo") para resolver tareas operativas concretas dentro de una empresa.

En la práctica real, ese enfoque falla en cuatro frentes simultáneos:

1. **Costo desproporcionado para funciones simples:** Pagar un modelo gigante para leer y clasificar un correo, extraer seis campos a un JSON, consultar un manual interno o ejecutar una herramienta (*skill*) es como alquilar un avión de carga para entregar un sobre en la esquina.
2. **Ruido y deriva del generalista:** Un modelo entrenado con todo internet tiende a divagar, gastar tokens innecesarios y desviarse de la regla exacta de tu negocio. Saber poesía medieval no ayuda a clasificar una factura ni a auditar un ticket.
3. **Pérdida de soberanía de datos y *know-how*:** Para empresas financieras, legales, médicas o industriales, enviar correos, contratos, estados financieros o secretos operativos a APIs externas es inaceptable — no solo por el riesgo de reentrenamiento externo, sino porque el conocimiento más valioso de la compañía termina viviendo fuera de casa.
4. **Deterioro ambiental, energético e hídrico innecesario:** La industria persigue la fuerza bruta centralizada — centros de datos del tamaño de ciudades, consumo masivo de electricidad y millones de litros de agua para enfriamiento, guerra global por GPUs de decenas de miles de dólares e incluso propuestas de satélites orbitales de cómputo — cuando **entre el 80% y el 90% de las consultas diarias son tareas operativas rutinarias** que jamás requirieron un clúster frontera.

---

## 2. *Green Compute* en Números Reales: "Leer y Clasificar un Correo Corporativo"

Esta tesis **no** niega el valor de los modelos frontera gigantes: **esos modelos deben reservarse para el ~5%–10% de problemas donde realmente se requiere investigación científica, descubrimiento o razonamiento inédito**.

Lo técnicamente indefendible es enviar el otro **90% de la operación rutinaria** a clústeres masivos en la nube. Tomemos una tarea cotidiana concreta: **leer un correo corporativo (~600 tokens de entrada) y devolver un JSON de triage (~120 tokens de salida: intención, prioridad, responsable y acción)**.

![Comparativa de Energía y Agua: Leer y Clasificar Correos Corporativos](../assets/energy-email-triage-chart.svg)

| Ruta de Ejecución | Perfil de Cómputo | Energía Est. / Correo | Energía Est. / 1,000 Correos | Agua Evaporada en Data Center | Salida de Datos a Nube |
| :--- | :--- | ---: | ---: | ---: | :---: |
| **LLM Frontera en Nube** | Clúster GPU ~700W + PUE ~1.25 + red | `~0.444 Wh` | **`~444 Wh`** | `~0.8 – 1.2 L` evaporados | El correo completo sale |
| **Orquestador Local `14B` (Nivel 2)** | Modelo compacto local en equipo de oficina (solo escalamientos) | `~0.049 Wh` | **`~49 Wh`** (`-89%`) | `0 mL` | **Cero** |
| **Micro-Agente `slm-mesh` `3B` (Nivel 1)** | Wake-on-Skill `3B Q4` + gramática GBNF (~2s @ 22W SoC) | `~0.012 Wh` | **`~12.2 Wh`** (`-97.2%`) | `0 mL` | **Cero** |
| **Ruta Determinista `slm-mesh` (Nivel 0)** | Regex / SQLite FTS5 / filtros de encabezado (`0` tokens LLM) | `<0.0001 Wh` | **`<0.1 Wh`** (`-99.9%`) | `0 mL` | **Cero** |

- **Física pura (`FLOPs = Joules = Agua`):** Ejecutar un micro-agente cuantizado `3B` sobre una laptop o equipo de oficina de 20 W consume **entre 10× y 50× menos energía por tarea** que enrutar esa misma llamada rutinaria a un clúster GPU en nube.
- **Reutilización de hardware existente:** En lugar de acelerar la escasez de GPUs y la basura electrónica, descomponer procesos en micro-agentes aprovecha equipos de 8–16 GB ya amortizados.
- **El principio biológico (20 watts):** El cerebro humano opera con ~20 W no porque encienda toda su corteza para cada reflejo, sino porque activa **módulos compactos especializados que permanecen apagados hasta que se requieren**.

---

## 3. La Arquitectura Central: Balanceador Cognitivo + Sectores Dormidos a Demanda (*Scale-to-Zero*)

¿Puede un sistema de agentes escalar **a demanda**, manteniendo "sectores" o piezas del cerebro completamente apagadas (`0 W`, `0 MB RAM`) y encendiendo únicamente la pieza exacta cuando llega una tarea que la necesita?

**Sí.** Ese es el corazón arquitectónico de **`slm-mesh`**: unir **Balanceo de Carga** (*Cognitive Load Balancing*), **Escalamiento a Cero** (*Scale-to-Zero*) y **Activación Esparsa a Nivel de Sistema** (*Mixture-of-Experts* llevado a la malla de agentes) dentro de un runtime local sin bloat:

![Balanceador Cognitivo y Sectores Dormidos Scale-to-Zero](../assets/cognitive-load-balancer.svg)

### Cómo Funciona la Activación a Demanda (*Wake-on-Skill*)

En lugar de mantener 15 agentes pesados o prompts gigantes consumiendo RAM y energía todo el día:

1. **Nivel 0 — Ruta Determinista (*Zero-LLM Fast-Path*):**
   Antes de despertar *cualquier* modelo neuronal, el **Balanceador Cognitivo** evalúa reglas deterministas rápidas (regex, encabezados de correo, búsqueda exacta en SQLite FTS5, validación de esquema). Si el Nivel 0 resuelve el evento con certeza, **ni siquiera se despierta la IA**.
2. **Nivel 1 — Sectores de Micro-Agentes Dormidos (`1B – 4B` SLM, *Wake-on-Skill*):**
   - Cada micro-agente (`email-triage`, `invoice-extractor`, `legal-qa`, `ciso-audit`) es un paquete portable en disco: `agent.yaml` + **JSON Schema GBNF** estricto + mini-KB + ejemplos dorados (*few-shot*) + herramientas MCP autorizadas + adaptador **LoRA** opcional (`~15–50 MB`).
   - Mientras no se usa, cada sector permanece **totalmente apagado (`0 W`, `0 MB RAM`, `0` procesos MCP abiertos)**.
   - Cuando llega un evento que coincide con su *skill*, `slm-mesh` monta **únicamente la capa ligera de ese sector** sobre un solo modelo base compartido `3B–4B` GGUF, ejecuta la función atómica con JSON garantizado y vuelve a dormir el sector (y el modelo base tras un TTL configurable de inactividad).
   - Resultado: **Una sola computadora corporativa de 8–16 GB puede alojar decenas de micro-agentes especializados**, porque en cada milisegundo solo está despierto el sector necesario.
3. **Nivel 2 — Orquestador Local de "Pocos B" (`7B – 14B` o MoE ligero como `JustVugg/colibri`):**
   - Permanece dormido hasta que un micro-agente de Nivel 1 reporta baja confianza (`< 0.85`), un flujo requiere coordinar varios micro-agentes o se dispara una auditoría cruzada.
   - Sigue viviendo **100% in-house** dentro de tu propia infraestructura, con presupuesto estricto de pasos (`max_hops`), estado compartido en SQLite y cero fuga a la nube.

### Resolviendo el *Cold Start*: Ciclo de Vida de 3 Estados (`<150 ms` en uso real)

Una implementación ingenua de *scale-to-zero* que recarga 2 GB por agente sufre arranques lentos de 3–6 segundos. `slm-mesh` elimina ese cuello de botella con cinco técnicas reales de ingeniería de sistemas:

| Estado de Sueño del Sector | Ventana Inactiva | Huella de RAM y Energía | Tiempo de Despertar |
| :--- | :--- | :--- | ---: |
| **Hot** | `0 – 60 s` | Contexto activo + KV prefix en RAM | **`~5 – 15 ms`** |
| **Warm-Sleep (`mmap`)** | `1 – 15 min` | `0` procesos MCP · `0` contextos activos · GGUF base en *page cache* del SO (liberado automáticamente si otra app pide RAM) | **`~50 – 180 ms`** |
| **Deep Cold** | `> 15 min` | **`0 W` · `0 MB RAM`** | **`~0.6 – 1.4 s`** (SSD NVMe) |

1. **Modelo Base Compartido (`mmap`) + *Overlays* de Kilobytes:** Despertar un micro-agente no recarga gigabytes; solo monta su `agent.yaml`, gramática GBNF, descriptor SQLite (`<2 ms`) y un LoRA opcional de `15–40 MB` intercambiable en `~30–80 ms`.
2. **Snapshots Pre-compilados de KV-Cache (`.kv`):** El system prompt y los ejemplos dorados de cada sector se pre-calculan una sola vez en disco y se restauran en `~20–50 ms`, evitando repetir *prefill* en cada llamada.
3. **Pre-calentamiento Especulativo en Paralelo con Nivel 0:** Mientras el Nivel 0 parsea encabezados o consulta SQLite FTS5 (`~5–15 ms`), el router abre en paralelo el snapshot KV y la mini-KB del sector ganador.
4. **Activación *Lazy* de Servidores MCP + TTL de Ráfaga:** Un servidor MCP jamás se arranca si no hubo `tool_call`; si se usa, queda vivo `~90 s` para absorber ráfagas sin pagar el arranque repetidamente.

---

## 4. Qué Resuelve Esta Arquitectura (*El Para Qué*)

| Dimensión | Enfoque Tradicional (Monolito en Nube) | `slm-mesh` (Balanceador Cognitivo + Sectores Dormidos) |
| :--- | :--- | :--- |
| **Impacto Ambiental y Energía** | Clústeres GPU de ~700 W, millones de litros de agua de enfriamiento y carrera por hardware nuevo. | **10×–50× menos energía por tarea:** corre en equipos de 15 W–30 W existentes; sectores dormidos consumen `0 W`. |
| **Privacidad y Soberanía** | Correos, contratos y secretos salen a servidores de terceros bajo promesas contractuales. | **100% *in-house* / *air-gapped*:** ningún documento, prompt ni secreto sale de la red corporativa. |
| **Propiedad del Entrenamiento** | Ejemplos, trazas y *know-how* operativo terminan en infraestructura ajena. | **Todo el entrenamiento es propietario e *in-house*:** *skills*, ejemplos dorados, mini-KBs y datasets LoRA viven en tu repo/red. |
| **Economía** | Membresías por asiento + factura creciente por cada millón de tokens. | **Costo marginal cercano a \$0:** 2 descargas locales mínimas (1 GGUF + 1 ONNX `int8`), sin lock-in SaaS. |
| **Predecibilidad y Seguridad** | Modelos que cambian sin aviso y agentes con permisos excesivos. | **Pesos congelados + gramática GBNF + *Tool Firewall* RBAC** por micro-agente. |
| **Continuidad Operativa** | Se detiene si un proveedor externo cae, limita tasa o cambia precios. | **Opera 100% offline** con telemetría transparente de latencia, precisión y Wh ahorrados. |

---

## 5. Principios de Diseño (AI-DLC Inception)

1. **Regla de 2 Partes (*Zero-Bloat*):** Sin Ollama, sin Python, sin Docker ni bases vectoriales externas obligatorias. Un GGUF embebido (`node-llama-cpp`), un embedder ONNX `int8` y `node:sqlite` nativo de Node 24 (FTS5 + vectores `Int8`).
2. **Mínimo Tamaño Viable + *Scale-to-Zero*:** Jamás despiertes un `14B` si un micro-agente `3B` resuelve con >95% de precisión medida — y jamás despiertes un `3B` si una regla determinista de Nivel 0 lo resuelve en 2 ms.
3. **Seguridad desde el Núcleo (CISO by Design):** Cada micro-agente opera bajo mínimo privilegio (solo ve su mini-KB y las herramientas MCP en su allowlist, protegidas por validación JSON Schema, sandbox de rutas y guardia SSRF).
4. **Telemetría Transparente:** Cada corrida reporta TTFT, tokens/s, cumplimiento de esquema y **Watt-hora estimados ahorrados** frente a la nube frontera.

---

## 6. Graduación Neuro-Simbólica: Por qué `slm-mesh` se Vuelve Más Rápido, Más Verde y Más Auditable Cada Mes

En arquitecturas tradicionales de LLMs en la nube, entre más usa tu empresa la IA, más crece la factura por token, la latencia y la huella energética. **`slm-mesh` invierte esa curva mediante la *Graduación Neuro-Simbólica*** — descendiendo progresivamente los patrones operativos verificados desde inferencia generativa costosa hasta ejecución simbólica determinista y auditable:

![Curva de Graduación Neuro-Simbólica](../assets/neuro-symbolic-graduation-curve.svg)

1. **Día 1 — Exploración Local (`Nivel 2` / `Nivel 1`):** Los procesos nuevos corren en un micro-agente local `3B–E4B` (escalando casos ambiguos a un orquestador local `7B–14B` o MoE streameado desde NVMe vía `colibri`).
2. **Semana 2 — Síntesis Offline con Teacher Local, *Data Augmentation* Dirigido y LoRA de 25 MB (`Nivel 1`):** Cada corrección humana genera tanto una propuesta de ajuste a los principios del sector como ***data augmentation* focalizado** (faltas de ortografía, OCR sucio, casos frontera de baja confianza y *prompt injections*) sintetizado 100% *air-gapped* por el Teacher local y destilado en un LoRA de `15–40 MB` validado por compuerta A/B.
3. **Mes 1 — Extracción *Single-Pass* con `0%` Mutación (`Nivel 0.5`, `~22 ms` en CPU):** Las tareas puras de extracción (montos, RFCs, dosis clínicas, porcentajes de SLA, redacción de PII) eliminan el *"Impuesto JSON"* autoregresivo (~130 pasos) usando encoders ONNX `INT8` de un solo paso (tipo GLiNER-RelEx) que recortan índices exactos `text[start..end]` con **`0%` *digit drift***.
4. **Mes 2+ — Graduación a Reglas Simbólicas Auditables (`Nivel 0`, `<1 ms`, `0` tokens LLM):** Inspirado en *Inductive Logic Programming* neuro-simbólico (*ANDRE*, `arXiv:2605.04193`), cuando las trazas aprobadas demuestran >99.5% de consistencia lógica sobre hechos extraídos en Nivel 0.5 (ej. `SI falta(rfc) O sla_pct < 99.5 ENTONCES rechazar_y_escalar`), `slm-mesh` propone graduar ese patrón a una regla simbólica explícita, auditable ante reguladores (CNBV / COFEPRIS / ISO) y validada contra la suite dorada de regresión.

---

## 7. Referencias Científicas y de Ingeniería de Sistemas

- **Extracción Neuro-Simbólica de Reglas (ILP):** Sharifi, I., Wei, P., & Fallah, S. (2026). *ANDRE: An Attention-based Neuro-symbolic Differentiable Rule Extractor for Inductive Logic Programming.* [arXiv:2605.04193](https://arxiv.org/abs/2605.04193).
- **Extracción *Single-Pass* `INT8` sin Mutación (GLiNER-RelEx):** iunera / Knowledgator (`ypipe/gliner-neuro-symbolic-extractor`, Apache-2.0) — ~22 ms en CPU vía ONNX `INT8` con *pointer slicing* (`text[start..end]`, 0% mutación de subcadenas). [Hugging Face](https://huggingface.co/ypipe/gliner-neuro-symbolic-extractor).
- **SLMs *Edge* de *Tool Calling* Compactos:** NVIDIA Research (2026). *Nemotron-3.5-Bolt-E4B-4GB* (~4B parámetros activos efectivos sobre Gemma 4 E4B, 4 GB `Q4_K_M`, 64K contexto, *tool calling* multi-turno). [NVIDIA Research](https://research.nvidia.com/labs/nemotron/Nemotron-3.5-Bolt-E4B-4GB/).
- **Compilación `INT4` para NPU/CPU *Edge*:** Intel OpenVINO Toolkit & `openvino.genai` — ejecución local `INT4`/`INT8` en NPUs, iGPUs y CPUs Intel con Model Server OpenAI-compatible (OVMS). [GitHub](https://github.com/openvinotoolkit/openvino).
- **Motor Local MoE Jerárquico desde NVMe:** `JustVugg/colibri` — inferencia MoE local en C streameando pesos desde NVMe SSD para síntesis offline de Teacher y orquestación Nivel 2. [GitHub](https://github.com/JustVugg/colibri).

---

*Esta tesis es la línea base oficial (Inception) de `slm-mesh`. Cada ADR, Bolt y benchmark se valida contra estos principios.*
