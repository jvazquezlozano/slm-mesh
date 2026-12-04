import type { InferenceProvider, JsonSchema } from '../runtime/types.ts';
import type { AgentExportFormat, AgentResponseMode } from './types.ts';
import type { SerializableSectorConfig } from '../workspace/types.ts';

export interface KbInventorySnapshot {
  namespaces: string[];
  documents: Array<{ source: string; chunkCount: number; headings: string[]; updatedAt: string }>;
}

export interface McpServerSnapshot {
  serverId: string;
  warm: boolean;
  knownTools: string[];
}

export interface ArchitectProposal {
  rationale: string;
  usedFallbackHeuristic: boolean;
  kbNamespacesUsed: string[];
  mcpToolsConsidered: string[];
  sectors: SerializableSectorConfig[];
}

const ARCHITECT_OUTPUT_SCHEMA: JsonSchema = {
  type: 'object',
  required: ['rationale', 'sectors'],
  properties: {
    rationale: { type: 'string' },
    sectors: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'role', 'systemPrompt', 'triggers', 'responseMode', 'exportFormat'],
        properties: {
          id: { type: 'string' },
          role: { type: 'string' },
          systemPrompt: { type: 'string' },
          triggers: { type: 'array', items: { type: 'string' } },
          responseMode: { type: 'string' },
          inputFormatHint: { type: 'string' },
          exportFormat: { type: 'string' },
          kbSourcePrefix: { type: 'string' },
          allowedTools: { type: 'array', items: { type: 'string' } },
          jsonFields: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
};

function sanitizeSectorId(raw: string, fallbackIdx: number): string {
  const slug = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return slug && /^[a-z0-9]/.test(slug) ? slug : `agent-${fallbackIdx + 1}`;
}

function normalizeMode(raw: unknown): AgentResponseMode {
  return raw === 'json' ? 'json' : 'markdown';
}

function normalizeExport(raw: unknown, mode: AgentResponseMode): AgentExportFormat {
  if (raw === 'markdown' || raw === 'json' || raw === 'csv' || raw === 'html' || raw === 'none') {
    return raw;
  }
  return mode === 'json' ? 'json' : 'none';
}

const STOP_WORDS = new Set([
  'para', 'como', 'esto', 'esta', 'unos', 'unas', 'quiero', 'necesito', 'pueda', 'puedan',
  'hacer', 'crear', 'crea', 'agente', 'agentes', 'grupo', 'equipo', 'sobre', 'desde', 'donde',
  'with', 'that', 'this', 'from', 'into', 'agent', 'agents', 'team', 'create', 'build', 'read',
]);

function extractDomainKeywords(text: string): string[] {
  const tokens = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9_-]+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return Array.from(new Set(tokens)).slice(0, 6);
}

/**
 * Small 3B models often emit 3-5 word stub prompts (e.g. "Read logs from Guarduty") inside GBNF JSON.
 * This deterministic Prompt Compiler upgrades weak prompts into structured, auditable production prompts
 * in the user's language, grounded in the agent's exact I/O contract, KB prefix, and MCP RBAC allowlist.
 */
function compileRichSystemPrompt(params: {
  id: string;
  role: string;
  rawPrompt: string;
  goal: string;
  responseMode: AgentResponseMode;
  inputFormatHint: string;
  exportFormat: AgentExportFormat;
  kbSourcePrefix?: string;
  allowedTools: string[];
}): string {
  const cleanRaw = params.rawPrompt.trim();
  if (cleanRaw.length >= 160 && cleanRaw.split(/\s+/).length >= 26) {
    return cleanRaw;
  }

  const isSpanish = /\b(el|la|los|las|un|una|que|para|con|revis|leer|crear|quiero|necesito|equipo|grupo|ciber|soporte|campan|marketing)\b/i.test(
    params.goal,
  );

  if (isSpanish) {
    const outRule =
      params.responseMode === 'json'
        ? '- Formato de salida: responde ÚNICAMENTE con un objeto JSON válido conforme al esquema configurado (sin texto extra fuera del JSON).'
        : '- Formato de salida: responde en Markdown claro con secciones (Resumen, Hallazgos clave, Acciones recomendadas). Cuando una tarjeta visual o tabla interactiva aporte valor, puedes incluir un bloque ```html.';
    const kbRule = params.kbSourcePrefix
      ? `- Conocimiento local: consulta y cita únicamente chunks de la carpeta "${params.kbSourcePrefix}" usando [archivo#chunk].`
      : '- Conocimiento local: si recibes contexto de la Base de Conocimientos local, cítalo explícitamente como [archivo#chunk].';
    const mcpRule =
      params.allowedTools.length > 0
        ? `- Herramientas MCP autorizadas (mínimo privilegio): ${params.allowedTools.join(', ')}.`
        : '- Herramientas MCP: modo solo lectura/análisis (sin ejecución de herramientas externas).';
    const expRule =
      params.exportFormat !== 'none'
        ? `- Exportación habilitada: estructura el resultado limpio para descarga directa en formato .${params.exportFormat}.`
        : '- Exportación: no se requiere generar archivo descargable.';

    return [
      `Eres el micro-agente especializado "${params.id}".`,
      `Objetivo principal: ${params.role}.`,
      `Contexto de solicitud original: ${params.goal.trim()}`,
      '',
      'Reglas operativas estrictas:',
      `- Entrada esperada: ${params.inputFormatHint}.`,
      '- Fidelidad y cero alucinaciones: nunca inventes IPs, cifras, IDs, CVE, fechas ni citas que no aparezcan en la entrada o en la KB local. Si falta información, dilo explícitamente.',
      outRule,
      kbRule,
      mcpRule,
      expRule,
    ].join('\n');
  }

  return [
    `You are the specialized local micro-agent "${params.id}".`,
    `Primary role: ${params.role}.`,
    `Original workspace goal: ${params.goal.trim()}`,
    '',
    'Strict operating rules:',
    `- Expected input format: ${params.inputFormatHint}.`,
    '- Zero hallucination policy: never fabricate IPs, numbers, IDs, dates, or citations absent from the input or local KB. State clearly if data is missing.',
    params.responseMode === 'json'
      ? '- Output format: respond ONLY with strict schema-compliant JSON.'
      : '- Output format: respond in structured Markdown (Summary, Key Findings, Next Actions). Optionally include a fenced ```html block for visual summary cards.',
    params.kbSourcePrefix
      ? `- Local KB scope: cite verified chunks from "${params.kbSourcePrefix}" as [source#chunk].`
      : '- Local KB scope: cite any provided KB context as [source#chunk].',
    params.allowedTools.length > 0
      ? `- Authorized MCP tools (least privilege): ${params.allowedTools.join(', ')}.`
      : '- MCP tools: read/analysis only (no external tool execution).',
  ].join('\n');
}

function buildJsonSchemaFromFields(fields?: string[]): JsonSchema {
  const clean = (fields ?? []).map((f) => f.trim()).filter((f) => /^[a-z0-9_]+$/i.test(f));
  const finalFields = clean.length > 0 ? clean : ['summary', 'result', 'confidence'];
  if (!finalFields.includes('confidence')) finalFields.push('confidence');
  const properties: Record<string, unknown> = {};
  for (const f of finalFields) {
    properties[f] = f === 'confidence' ? { type: 'number' } : { type: 'string' };
  }
  return {
    type: 'object',
    required: finalFields,
    properties,
  };
}

/**
 * Deterministic zero-network architect fallback used when the workspace runs on `MockSlmProvider`
 * or if a tiny model fails schema generation. Inspects the user's prompt, KB namespaces, and MCP tools.
 */
function buildHeuristicProposal(params: {
  goal: string;
  kbInventory: KbInventorySnapshot;
  mcpServers: McpServerSnapshot[];
}): ArchitectProposal {
  const lower = params.goal.toLowerCase();
  const allMcpTools = params.mcpServers.flatMap((s) => s.knownTools);
  const firstNs = params.kbInventory.namespaces[0];
  const wantsJson = /\b(json|api|schema|estructurad|exporta.*json|payload)\b/i.test(lower);
  const wantsCsv = /\b(csv|excel|tabla|hoja|sheet)\b/i.test(lower);
  const wantsHtml = /\b(html|tarjeta|dashboard|visual|reporte visual)\b/i.test(lower);

  const sectors: SerializableSectorConfig[] = [];

  if (/ciber|cyber|secops|soc|log|logs|siem|cve|amenaz|vulnerab|incident/i.test(lower)) {
    sectors.push({
      id: 'log-parser',
      role: 'Extrae IPs, eventos críticos, códigos de error y severidad de logs crudos en JSON exportable',
      systemPrompt:
        'Eres un micro-agente parser de logs de ciberseguridad. Recibes líneas de syslog/nginx/firewall y extraes en JSON estricto la IP sospechosa, tipo de evento, severidad y confianza.',
      triggers: ['log', 'logs', 'syslog', 'nginx', 'firewall', 'sshd', 'error', 'ip'],
      responseMode: 'json',
      inputFormatHint: 'raw-logs',
      exportFormat: wantsCsv ? 'csv' : 'json',
      kbSourcePrefix: firstNs,
      outputSchema: buildJsonSchemaFromFields(['source_ip', 'event_type', 'severity', 'summary', 'confidence']),
      allowedTools: allMcpTools.slice(0, 1),
      confidenceThreshold: 0.85,
    });
    sectors.push({
      id: 'threat-analyst',
      role: 'Analiza patrones de ataque en Markdown y genera reportes visuales HTML de incidentes',
      systemPrompt:
        'Eres un analista SOC local. Explicas hallazgos de ciberseguridad en Markdown claro citando la KB local e incluyes una tarjeta resumen en ```html cuando ayude a visualizar riesgo y remediación.',
      triggers: ['ataque', 'amenaza', 'cve', 'phishing', 'ransomware', 'incidente', 'analiza', 'reporte'],
      responseMode: 'markdown',
      inputFormatHint: 'security-incident',
      exportFormat: 'html',
      kbSourcePrefix: firstNs,
      outputSchema: { type: 'object', properties: { markdown: { type: 'string' } } },
      allowedTools: [],
      confidenceThreshold: 0.85,
    });
    sectors.push({
      id: 'remediation-reviewer',
      role: 'Sugiere comandos de contención y hardening sin exportar archivos',
      systemPrompt:
        'Eres un especialista en contención y hardening. Revisas hallazgos y das pasos concretos de mitigación y verificación en Markdown sin exportar archivos.',
      triggers: ['mitigar', 'bloquear', 'hardening', 'remediar', 'parche', 'contencion'],
      responseMode: 'markdown',
      inputFormatHint: 'finding-summary',
      exportFormat: 'none',
      kbSourcePrefix: firstNs,
      outputSchema: { type: 'object', properties: { markdown: { type: 'string' } } },
      allowedTools: [],
      confidenceThreshold: 0.85,
    });
  } else if (/marketing|campa|copy|contenido|redes|brand|anuncio|seo/i.test(lower)) {
    sectors.push({
      id: 'campaign-strategist',
      role: 'Recibe briefs de campaña y redacta propuestas en Markdown con tarjetas HTML opcionales',
      systemPrompt:
        'Eres el estratega de marketing local. Recibes briefs o notas libres, consultas la guía de marca en la KB local y entregas propuestas claras en Markdown (con preview HTML cuando aporte valor visual).',
      triggers: ['campaña', 'campaign', 'brief', 'copy', 'post', 'marketing', 'anuncio'],
      responseMode: 'markdown',
      inputFormatHint: 'brief-markdown',
      exportFormat: wantsHtml ? 'html' : 'markdown',
      kbSourcePrefix: firstNs,
      outputSchema: { type: 'object', properties: { markdown: { type: 'string' } } },
      allowedTools: allMcpTools.slice(0, 1),
      confidenceThreshold: 0.85,
    });
    sectors.push({
      id: 'metrics-exporter',
      role: 'Convierte resultados o planes de campaña a salida estructurada JSON/CSV lista para exportar',
      systemPrompt:
        'Eres un extractor estructurado de marketing. Transforma información de campañas, presupuestos y KPIs en un JSON limpio y auditable listo para exportar.',
      triggers: ['json', 'csv', 'exportar', 'kpi', 'metricas', 'presupuesto', 'reporte'],
      responseMode: 'json',
      inputFormatHint: 'campaign-notes-or-table',
      exportFormat: wantsCsv ? 'csv' : 'json',
      kbSourcePrefix: firstNs,
      outputSchema: buildJsonSchemaFromFields(['campaign_name', 'channel', 'budget', 'kpi_target', 'confidence']),
      allowedTools: [],
      confidenceThreshold: 0.85,
    });
    sectors.push({
      id: 'brand-reviewer',
      role: 'Audita tono de voz y cumplimiento de marca sin exportar archivos',
      systemPrompt:
        'Eres el revisor de tono de marca. Evalúa borradores contra la KB local, señala desviaciones y sugiere mejoras concretas en Markdown sin generar exportaciones.',
      triggers: ['revisar', 'tono', 'marca', 'brand', 'corregir', 'auditar'],
      responseMode: 'markdown',
      inputFormatHint: 'draft-copy',
      exportFormat: 'none',
      kbSourcePrefix: firstNs,
      outputSchema: { type: 'object', properties: { markdown: { type: 'string' } } },
      allowedTools: [],
      confidenceThreshold: 0.85,
    });
  } else if (/soporte|ticket|cliente|reembolso|ventas|tienda|cotiz/i.test(lower)) {
    sectors.push({
      id: 'customer-advisor',
      role: 'Atiende consultas y cotizaciones en Markdown citando la KB local',
      systemPrompt:
        'Eres el asesor local de clientes. Responde preguntas con precisión en Markdown citando únicamente la KB verificada.',
      triggers: ['hola', 'precio', 'cotizar', 'catalogo', 'ayuda', 'duda', 'informacion'],
      responseMode: 'markdown',
      inputFormatHint: 'free-text',
      exportFormat: 'none',
      kbSourcePrefix: firstNs,
      outputSchema: { type: 'object', properties: { markdown: { type: 'string' } } },
      allowedTools: allMcpTools.slice(0, 1),
      confidenceThreshold: 0.85,
    });
    sectors.push({
      id: 'ticket-classifier',
      role: 'Clasifica tickets, urgencia y elegibilidad en JSON estricto exportable',
      systemPrompt:
        'Eres un micro-agente clasificador de tickets. Devuelve JSON estricto con cola, prioridad, elegibilidad y confianza.',
      triggers: ['ticket', 'reembolso', 'refund', 'queja', 'garantia', 'cancelar', 'urgente'],
      responseMode: 'json',
      inputFormatHint: 'customer-ticket',
      exportFormat: 'json',
      kbSourcePrefix: firstNs,
      outputSchema: buildJsonSchemaFromFields(['queue', 'priority', 'action', 'confidence']),
      allowedTools: [],
      confidenceThreshold: 0.85,
    });
  } else {
    sectors.push({
      id: 'kb-assistant',
      role: 'Asistente conversacional en Markdown grounded en tu Base de Conocimientos local',
      systemPrompt:
        'Eres un asistente especializado local. Responde en Markdown limpio usando exclusivamente la KB local y cita tus fuentes como [archivo#chunk].',
      triggers: ['explica', 'resume', 'ayuda', 'consulta', 'como', 'que', 'plan'],
      responseMode: 'markdown',
      inputFormatHint: 'free-text',
      exportFormat: wantsHtml ? 'html' : 'markdown',
      kbSourcePrefix: firstNs,
      outputSchema: { type: 'object', properties: { markdown: { type: 'string' } } },
      allowedTools: allMcpTools.slice(0, 1),
      confidenceThreshold: 0.85,
    });
    sectors.push({
      id: 'structured-extractor',
      role: 'Extrae y normaliza entidades y decisiones en JSON estricto',
      systemPrompt:
        'Eres un micro-agente extractor. Convierte entradas no estructuradas en JSON estricto validado contra esquema.',
      triggers: ['extrae', 'json', 'csv', 'exportar', 'clasifica', 'estructura'],
      responseMode: wantsJson || wantsCsv ? 'json' : 'json',
      inputFormatHint: 'raw-document-or-note',
      exportFormat: wantsCsv ? 'csv' : 'json',
      kbSourcePrefix: firstNs,
      outputSchema: buildJsonSchemaFromFields(['category', 'summary', 'next_action', 'confidence']),
      allowedTools: [],
      confidenceThreshold: 0.85,
    });
  }

  return {
    rationale:
      `Diseñé ${sectors.length} micro-agentes especializados a partir de tu objetivo` +
      (params.kbInventory.documents.length > 0
        ? ` y tus ${params.kbInventory.documents.length} documentos indexados en la KB local.`
        : ' (puedes arrastrar documentos a la KB en cualquier momento y quedarán conectados).') +
      ' Cada agente tiene su propio formato de entrada, modo de salida (Markdown o JSON estricto), poder de exportación opcional y RBAC mínimo de herramientas MCP.',
    usedFallbackHeuristic: true,
    kbNamespacesUsed: params.kbInventory.namespaces,
    mcpToolsConsidered: allMcpTools,
    sectors,
  };
}

/**
 * Local Meta-Architect: reads the user's goal, the real KB inventory, and connected MCP servers,
 * and designs specialized sparse micro-agents with per-agent I/O contracts & least-privilege RBAC.
 */
export async function proposeMeshArchitecture(params: {
  goal: string;
  provider: InferenceProvider;
  kbInventory: KbInventorySnapshot;
  mcpServers: McpServerSnapshot[];
}): Promise<ArchitectProposal> {
  if (params.provider.name.includes('mock')) {
    return buildHeuristicProposal(params);
  }

  const validNamespaces = new Set(params.kbInventory.namespaces);
  const validTools = new Set(params.mcpServers.flatMap((s) => s.knownTools));

  const kbSummary =
    params.kbInventory.documents.length > 0
      ? params.kbInventory.documents
          .slice(0, 20)
          .map((d) => `- ${d.source} (${d.chunkCount} chunks · headings: ${d.headings.slice(0, 3).join(', ') || 'none'})`)
          .join('\n')
      : '(KB is currently empty — user can drag-and-drop folders/files at any time)';

  const mcpSummary =
    params.mcpServers.length > 0
      ? params.mcpServers
          .map((s) => `- server "${s.serverId}": tools=[${s.knownTools.join(', ') || 'none discovered yet'}]`)
          .join('\n')
      : '(No MCP servers connected yet)';

  const systemPrompt = [
    'You are the local slm-mesh Meta-Architect designing a team of 2 to 4 sparse micro-agents.',
    'STRICT RULES:',
    '1. Language: Write rationale, role, systemPrompt, and triggers in the EXACT SAME LANGUAGE as the user goal (if Spanish -> 100% Spanish).',
    '2. Distinct Specialists: Every agent MUST have a UNIQUE role, unique kebab-case id (e.g. "log-parser", "threat-analyst", "remediation-guide"), and DISTINCT triggers — NEVER repeat the same agent twice!',
    '3. Short Triggers: Each agent MUST have 4 to 6 SHORT 1-2 word routing keywords (e.g. ["log", "syslog", "nginx", "error", "ip"]), NEVER full sentences!',
    '4. Heterogeneous Powers: Choose responseMode ("markdown" or "json") and exportFormat ("none", "markdown", "json", "csv", "html") per agent based on its job — e.g. parsers/classifiers -> responseMode "json" + exportFormat "json", human analysts/reporters -> responseMode "markdown" + exportFormat "html" or "markdown", quick reviewers -> exportFormat "none".',
    '5. Set inputFormatHint briefly (e.g. "raw-logs", "brief-markdown", "csv-table", "free-text").',
    '6. Only set kbSourcePrefix if it matches one of the real KB namespaces listed below (otherwise omit).',
    '7. CISO Least Privilege: Only include allowedTools that exist in the connected MCP tools list below (otherwise []).',
    '8. Reply ONLY with valid JSON matching the schema.',
  ].join('\n');

  const userPrompt = [
    `User goal:\n${params.goal}`,
    `\nAvailable KB namespaces: [${params.kbInventory.namespaces.join(', ')}]`,
    `Indexed KB documents:\n${kbSummary}`,
    `\nConnected MCP servers & tools:\n${mcpSummary}`,
  ].join('\n');

  try {
    const res = await params.provider.generate({
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      jsonSchema: ARCHITECT_OUTPUT_SCHEMA,
      temperature: 0.45,
      maxTokens: 1024,
    });

    const parsed = JSON.parse(res.content.replace(/^```(?:json)?\s*|\s*```$/g, '').trim()) as {
      rationale?: string;
      sectors?: Array<Record<string, unknown>>;
    };

    if (!Array.isArray(parsed.sectors) || parsed.sectors.length === 0) {
      return buildHeuristicProposal(params);
    }

    const usedIds = new Set<string>();
    const seenRoleFingerprints = new Set<string>();
    const cleanSectors: SerializableSectorConfig[] = [];
    for (let idx = 0; idx < Math.min(parsed.sectors.length, 6); idx++) {
      const raw = parsed.sectors[idx];
      const roleText = String(raw.role ?? '').trim();
      const fp = roleText.toLowerCase().replace(/[^a-z0-9]+/g, '');
      if (fp && seenRoleFingerprints.has(fp)) continue;
      if (fp) seenRoleFingerprints.add(fp);

      let id = sanitizeSectorId(String(raw.id ?? ''), idx);
      while (usedIds.has(id)) id = `${id}-${idx + 1}`;
      usedIds.add(id);

      const responseMode = normalizeMode(raw.responseMode);
      const exportFormat = normalizeExport(raw.exportFormat, responseMode);
      const rawPrefix = typeof raw.kbSourcePrefix === 'string' ? raw.kbSourcePrefix.trim() : '';
      const kbSourcePrefix = rawPrefix && validNamespaces.has(rawPrefix) ? rawPrefix : undefined;

      const rawTools = Array.isArray(raw.allowedTools) ? raw.allowedTools.map(String) : [];
      const allowedTools = rawTools.filter((t) => validTools.has(t));

      const rawTriggers = Array.isArray(raw.triggers)
        ? raw.triggers.map((t) => String(t).trim()).filter((t) => t && t.length <= 32).slice(0, 8)
        : [];
      const fallbackKw = extractDomainKeywords(`${params.goal} ${roleText}`);
      const triggers =
        rawTriggers.length >= 2 && !(rawTriggers.length === 1 && rawTriggers[0] === id)
          ? rawTriggers
          : Array.from(new Set([...rawTriggers, ...fallbackKw, id])).slice(0, 6);

      const jsonFields = Array.isArray(raw.jsonFields) ? raw.jsonFields.map(String) : undefined;
      const inputFormatHint =
        typeof raw.inputFormatHint === 'string' && raw.inputFormatHint.trim()
          ? raw.inputFormatHint.trim().slice(0, 60)
          : 'free-text';
      const cleanRole =
        roleText && roleText.toLowerCase() !== id.toLowerCase()
          ? roleText.slice(0, 180)
          : `Agente especializado para: ${params.goal.trim().slice(0, 140)}`;
      const richPrompt = compileRichSystemPrompt({
        id,
        role: cleanRole,
        rawPrompt: String(raw.systemPrompt ?? ''),
        goal: params.goal,
        responseMode,
        inputFormatHint,
        exportFormat,
        kbSourcePrefix,
        allowedTools,
      });

      cleanSectors.push({
        id,
        role: cleanRole,
        systemPrompt: richPrompt,
        triggers: triggers.length > 0 ? triggers : [id],
        responseMode,
        inputFormatHint,
        exportFormat,
        kbSourcePrefix,
        outputSchema:
          responseMode === 'json'
            ? buildJsonSchemaFromFields(jsonFields)
            : { type: 'object', properties: { markdown: { type: 'string' } } },
        allowedTools,
        confidenceThreshold: 0.85,
      });
    }

    const askedSingle = /\b(un\s+agente|solo\s+un|single\s+agent|one\s+agent)\b/i.test(params.goal);
    // If a tiny 3B model collapsed into duplicate clones (<2 distinct agents when user asked for a team), use clean blueprint
    if (cleanSectors.length === 0 || (!askedSingle && cleanSectors.length < 2)) {
      return buildHeuristicProposal(params);
    }

    return {
      rationale:
        typeof parsed.rationale === 'string' && parsed.rationale.trim()
          ? parsed.rationale.trim()
          : `Proposed ${cleanSectors.length} specialized micro-agents grounded in your local workspace.`,
      usedFallbackHeuristic: false,
      kbNamespacesUsed: Array.from(validNamespaces),
      mcpToolsConsidered: Array.from(validTools),
      sectors: cleanSectors,
    };
  } catch {
    return buildHeuristicProposal(params);
  }
}
