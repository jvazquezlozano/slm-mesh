# Tesis de Arquitectura — `slm-mesh`
## *Por qué el futuro operativo de la IA corporativa no son modelos gigantes en la nube, sino mallas locales de Micro-Agentes Especializados*

**Autor:** Julio Vázquez Lozano (`github.com/jvazquezlozano`)  
**Documento:** `docs/ai-dlc/00-tesis-arquitectura.md`

---

## 1. El Problema: Sobredimensionamiento Cognitivo y Fuga de Soberanía

Hoy la industria empuja una premisa económicamente absurda: contratar membresías caras y pagar APIs de modelos frontera gigantescos (cientos de miles de millones de parámetros que "saben de todo") para resolver tareas operativas concretas dentro de una empresa.

En la práctica real, ese enfoque falla en cuatro frentes simultáneos:

1. **Costo desproporcionado para funciones simples:** Pagar un modelo gigante para clasificar un documento, extraer seis campos a un JSON, consultar un manual interno o ejecutar una herramienta (*skill*) es como alquilar un avión de carga para entregar un sobre en la esquina. Escalar eso a cientos de procesos diarios vuelve inviable la factura mensual.
2. **Ruido y deriva del generalista:** Un modelo entrenado con el conocimiento en plural de todo internet tiende a divagar, gastar tokens innecesarios y desviarse de la regla exacta de tu negocio. Para tareas operativas acotadas, saber de poesía medieval o física cuántica no ayuda: estorba.
3. **Pérdida de soberanía de datos y *know-how*:** Para empresas financieras, legales, médicas o industriales, enviar contratos, estados financieros, expedientes clínicos o secretos operativos a APIs externas es inaceptable — no solo por el riesgo de reentrenamiento externo, sino porque el conocimiento más valioso de la compañía (cómo resuelve sus propios problemas) termina viviendo fuera de casa.
4. **Deterioro ambiental, energético e hídrico innecesario:** La industria actual persigue la fuerza bruta centralizada — centros de datos del tamaño de ciudades, consumo masivo de electricidad y millones de litros de agua para enfriamiento, guerra global por tarjetas gráficas de decenas de miles de dólares e incluso propuestas de satélites orbitales de cómputo — cuando **entre el 80% y el 90% de las consultas diarias son tareas operativas rutinarias** que jamás requirieron un clúster frontera.

---

## 2. Eficiencia Cognitiva y Sostenibilidad Computacional (*Green Compute*)

El argumento no niega el valor de los modelos frontera gigantes: **esos modelos deben reservarse para el ~5%–10% de problemas donde realmente se requiere investigación científica, descubrimiento o razonamiento inédito**.

Lo técnicamente indefendible es enviar el otro **90% de la operación rutinaria del planeta** a infraestructura masiva en la nube:

- **Física pura (FLOPs = Joules = Agua):** Generar un token en un modelo gigante servido en clústeres de GPUs de ~700 W cada una (más refrigeración evaporativa y red) consume entre **10× y 50× más energía** que generar ese mismo token en un **SLM cuantizado de `3B`** corriendo sobre hardware de **15 W – 30 W** que ya existe en las oficinas.
- **Reutilización de hardware existente:** En lugar de acelerar la escasez de GPUs y la basura electrónica renovando racks enteros cada año, descomponer procesos en micro-agentes permite aprovechar laptops, estaciones de trabajo y servidores locales ya amortizados.
- **El principio biológico (20 watts):** El cerebro humano opera con ~20 W no porque sea un monolito de fuerza bruta, sino porque **especializa módulos compactos para funciones concretas** coordinados por una capa ejecutiva eficiente. **`slm-mesh`** traslada exactamente ese principio a la arquitectura de software de IA — incluyendo en su telemetría local la estimación en vivo de **energía (Wh) y costo ahorrado** frente a inferencia frontera en nube.

---

## 3. La Tesis Central: Descomposición a la Función Mínima + Jerarquía Local

La tesis detrás de **`slm-mesh`** se resume en un principio simple de ingeniería de sistemas:

> **No necesitas un modelo gigante para una operación compleja; necesitas descomponer la operación en funciones mínimas ejecutadas por Micro-Agentes pequeños, coordinados por un Orquestador ligero que viva dentro de tu propia infraestructura.**

Esto divide el trabajo en **dos niveles cognitivos locales** que corren en hardware normal de oficina o servidor interno (sin clústeres millonarios ni nube externa):

### Nivel 1 · Micro-Agentes Ejecutores de *Skills* (SLMs de `1B – 4B`)
- Cada micro-agente existe para hacer **una sola función atómica** y nada más: clasificar, extraer entidades a JSON estricto (garantizado mediante gramáticas GBNF), consultar su propia mini-base de conocimiento local, o invocar un *skill* / herramienta MCP autorizada.
- Al acotar drásticamente el alcance del problema, un modelo pequeño (`~2 GB` en RAM) con un contrato de sistema estricto, ejemplos dorados (*few-shot*) y —cuando se requiera— un adaptador **LoRA** propio, iguala o supera en confiabilidad y velocidad a un modelo gigante genérico, con latencia de milisegundos y **costo marginal cercano a \$0**.

### Nivel 2 · Orquestador Local de "Pocos B" (`7B – 14B` o MoE ligero)
- Cuando un flujo requiere decidir qué paso sigue, combinar resultados de varios micro-agentes o auditar una respuesta antes de entregarla, entra un **modelo orquestador ligeramente más capaz** que **sigue viviendo dentro de la misma computadora o servidor corporativo**.
- Su trabajo no es memorizar toda la empresa ni hacer trabajo bruto: su trabajo es **orquestar funciones y *skills*** de forma trazable, con presupuesto estricto de pasos y memoria compartida local en SQLite.

---

## 4. Qué Resuelve Esta Arquitectura (*El Para Qué*)

| Dimensión | Enfoque Tradicional (Modelos Gigantes en Nube) | Tesis `slm-mesh` (Micro-Agentes + Orquestador Local) |
| :--- | :--- | :--- |
| **Impacto Ambiental y Energía** | Clústeres de cientos de watts por GPU, millones de litros de agua de enfriamiento y carrera por hardware nuevo. | **10×–50× menos energía por token:** corre en equipos de 15 W–30 W ya existentes, sin evaporar agua en data centers masivos. |
| **Privacidad y Datos** | Datos críticos viajan a servidores de terceros bajo promesas contractuales. | **100% *in-house* / *air-gapped*:** ningún documento, prompt ni secreto sale de la red corporativa. |
| **Propiedad del Entrenamiento** | Tus ejemplos, prompts y *know-how* operan en infraestructura ajena. | **Todo el entrenamiento es propietario e *in-house*:** *skills*, ejemplos dorados, mini-KBs y datasets/LoRAs viven dentro de la empresa. |
| **Economía** | Membresías por asiento + factura creciente por cada millón de tokens. | **Cero suscripciones por token:** corre sobre hardware existente con 2 descargas locales mínimas. |
| **Predecibilidad** | Modelos que cambian de comportamiento sin aviso cuando el proveedor actualiza versiones. | **Versiones congeladas y auditables:** salida estructurada forzada por gramática GBNF + permisos RBAC por micro-agente. |
| **Continuidad Operativa** | Dependencia total de internet y disponibilidad de un proveedor externo. | **Resiliencia total:** la operación sigue corriendo incluso sin conexión externa. |

---

## 5. Los Principios de Diseño de `slm-mesh`

1. **Mínimo tamaño viable (*Small-First / Green Compute*):** Si un modelo de 3B con gramática estricta y buena mini-KB resuelve la función con >95% de precisión medida en tests, jamás desperdicies energía ni cómputo en un modelo gigante.
2. **Soberanía *in-house* por defecto:** Tanto la inferencia (`node-llama-cpp`), como la vectorización (1 micro-modelo ONNX `int8`), la base de conocimiento (`SQLite FTS5 + Int8 vectors`), los servidores **MCP** y la exportación de datasets **LoRA** corren 100% en casa.
3. **Seguridad desde el núcleo:** Cada micro-agente opera bajo **mínimo privilegio** (solo ve su mini-KB y las herramientas MCP explícitamente autorizadas por el *Tool Firewall* RBAC).
4. **Eficiencia medible y modularidad abierta:** Cada micro-agente y *skill* es un paquete portable, versionable en Git, evaluable automáticamente y con telemetría transparente de latencia, energía estimada (Wh) y precisión.

---

*Esta tesis es el punto de partida oficial (Inception) de `slm-mesh`. Cada decisión técnica, ADR y Bolt de construcción se valida contra estos cuatro principios.*
