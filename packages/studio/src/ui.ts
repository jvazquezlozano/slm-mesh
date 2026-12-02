export function renderStudioHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>slm-mesh Studio · Local Air-Gapped Control Plane</title>
  <style>
    :root {
      --bg: #080c14;
      --surface: #0f1623;
      --surface-2: #141d2e;
      --border: #1e293b;
      --text: #f1f5f9;
      --muted: #94a3b8;
      --dim: #64748b;
      --green: #10b981;
      --green-soft: rgba(16, 185, 129, 0.14);
      --cyan: #38bdf8;
      --cyan-soft: rgba(56, 189, 248, 0.14);
      --indigo: #818cf8;
      --indigo-soft: rgba(129, 140, 248, 0.14);
      --amber: #f59e0b;
      --amber-soft: rgba(245, 158, 11, 0.14);
      --red: #f87171;
      --red-soft: rgba(248, 113, 113, 0.14);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: radial-gradient(circle at top right, #111b30 0%, var(--bg) 52%);
      color: var(--text);
      font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 13.5px;
      line-height: 1.45;
      min-height: 100vh;
    }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, monospace; }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 16px 24px;
      border-bottom: 1px solid var(--border);
      background: rgba(8, 12, 20, 0.85);
      backdrop-filter: blur(8px);
      position: sticky;
      top: 0;
      z-index: 10;
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .dot {
      width: 10px; height: 10px; border-radius: 999px;
      background: var(--green); box-shadow: 0 0 12px var(--green);
    }
    .brand h1 { margin: 0; font-size: 16px; font-weight: 700; letter-spacing: -0.01em; }
    .brand span { color: var(--muted); font-size: 12px; }
    .badges { display: flex; gap: 8px; flex-wrap: wrap; }
    .pill {
      padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 600;
      border: 1px solid var(--border); background: var(--surface); color: var(--muted);
    }
    .pill.green { color: #6ee7b7; border-color: rgba(16,185,129,0.4); background: var(--green-soft); }
    .pill.cyan { color: #7dd3fc; border-color: rgba(56,189,248,0.4); background: var(--cyan-soft); }
    .pill.indigo { color: #c7d2fe; border-color: rgba(129,140,248,0.4); background: var(--indigo-soft); }
    .pill.amber { color: #fde68a; border-color: rgba(245,158,11,0.4); background: var(--amber-soft); }
    .pill.red { color: #fca5a5; border-color: rgba(248,113,113,0.4); background: var(--red-soft); }

    main { max-width: 1320px; margin: 0 auto; padding: 20px 24px 36px; }
    .kpis {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 14px;
      margin-bottom: 18px;
    }
    .kpi {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 14px 16px;
    }
    .kpi-label { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; }
    .kpi-val { font-size: 24px; font-weight: 700; margin-top: 6px; letter-spacing: -0.02em; }
    .kpi-sub { font-size: 11.5px; color: var(--dim); margin-top: 2px; }

    .grid {
      display: grid;
      grid-template-columns: 1.15fr 0.85fr;
      gap: 16px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 16px 18px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .card-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .card h2 { margin: 0; font-size: 14.5px; font-weight: 700; }
    .btn-row { display: flex; gap: 8px; flex-wrap: wrap; }
    button {
      cursor: pointer;
      border-radius: 8px;
      border: 1px solid #334155;
      background: var(--surface-2);
      color: var(--text);
      padding: 6px 11px;
      font-size: 12px;
      font-weight: 600;
      transition: border-color 0.15s, background 0.15s;
    }
    button:hover { border-color: var(--cyan); background: #1a263b; }
    button.primary { background: #0d3b2e; border-color: var(--green); color: #a7f3d0; }
    button.primary:hover { background: #114c3c; }
    button.danger { background: #2c1317; border-color: rgba(248,113,113,0.45); color: #fca5a5; }
    button.danger:hover { border-color: var(--red); }

    .input-row { display: flex; gap: 8px; }
    input[type="text"] {
      flex: 1;
      background: #0a0f1a;
      border: 1px solid #273549;
      border-radius: 8px;
      color: var(--text);
      padding: 8px 11px;
      font-size: 13px;
      outline: none;
    }
    input[type="text"]:focus { border-color: var(--cyan); }

    pre {
      margin: 0;
      background: #090d16;
      border: 1px solid #1b2538;
      border-radius: 10px;
      padding: 12px;
      font-size: 11.5px;
      overflow-x: auto;
      max-height: 220px;
      color: #cbd5e1;
    }
    .sector-list { display: flex; flex-direction: column; gap: 8px; }
    .sector-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 10px 12px;
      border-radius: 10px;
      background: #0b111d;
      border: 1px solid #1b263b;
    }
    .sector-row.hot { border-color: rgba(16, 185, 129, 0.5); background: #0c1f1a; }
    .sector-row.warm { border-color: rgba(245, 158, 11, 0.4); }
    .sector-meta { font-size: 11px; color: var(--dim); margin-top: 2px; }
    .hit-item {
      padding: 10px 12px;
      border-radius: 10px;
      background: #0b111d;
      border: 1px solid #1b263b;
      margin-bottom: 8px;
    }
    .audit-item {
      padding: 8px 10px;
      border-radius: 8px;
      background: #0b111d;
      border: 1px solid #1b263b;
      font-size: 11.5px;
      margin-bottom: 6px;
    }
    @media (max-width: 960px) {
      .kpis { grid-template-columns: repeat(2, 1fr); }
      .grid { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <div class="dot"></div>
      <div>
        <h1>slm-mesh Studio <span class="mono">v0.1.0</span></h1>
        <span>Cognitive Load Balancer · Scale-to-Zero Micro-Agents · Air-Gapped Hybrid KB · CISO Tool Firewall</span>
      </div>
    </div>
    <div class="badges">
      <span class="pill green mono">100% AIR-GAPPED</span>
      <span class="pill cyan mono" id="node-badge">Node 24 · SQLite FTS5</span>
      <span class="pill mono">127.0.0.1 loopback</span>
    </div>
  </header>

  <main>
    <section class="kpis">
      <div class="kpi">
        <div class="kpi-label">Active / Dormant Sectors</div>
        <div class="kpi-val" id="kpi-sectors">0 / 5</div>
        <div class="kpi-sub" id="kpi-ram">0 MB active overlay RAM</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Green Compute Saved</div>
        <div class="kpi-val" style="color: var(--green);" id="kpi-saved">0.0000 Wh</div>
        <div class="kpi-sub" id="kpi-local">0.0000 Wh local · 0 traces</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Air-Gapped Hybrid KB</div>
        <div class="kpi-val" style="color: var(--cyan);" id="kpi-kb">0 chunks</div>
        <div class="kpi-sub" id="kpi-embed">FTS5 + Int8 vectors + RRF</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">CISO Tool Firewall</div>
        <div class="kpi-val" style="color: var(--indigo);" id="kpi-fw">0 blocked</div>
        <div class="kpi-sub" id="kpi-fw-sub">5-layer RBAC · SSRF · Sandbox</div>
      </div>
    </section>

    <section class="grid">
      <!-- Panel 1: Cognitive Load Balancer Playground -->
      <div class="card">
        <div class="card-head">
          <h2>Cognitive Load Balancer (Tier 0 / Tier 1 / Tier 2)</h2>
          <span class="pill cyan mono" id="last-tier-pill">READY</span>
        </div>
        <div class="btn-row">
          <button onclick="runPreset('Factura XML CFDI recibida sin RFC del emisor.')">Tier 0 · Invalid CFDI</button>
          <button class="primary" onclick="runPreset('Correo de cliente solicitando factura CFDI y estatus de pago.')">Tier 1 · Email Triage</button>
          <button onclick="runPreset('Auditar contrato proveedor con cláusula ambigua de SLA.')">Tier 2 · Ambiguous SLA</button>
        </div>
        <div class="input-row">
          <input id="dispatch-input" type="text" placeholder="Send any corporate event (email, CFDI XML, contract clause)..." />
          <button class="primary" onclick="dispatchInput()">Dispatch</button>
        </div>
        <pre class="mono" id="dispatch-out">Click any preset above to see Tier 0 fast-path, Tier 1 Wake-on-Skill, or Tier 2 Orchestrator escalation.</pre>
      </div>

      <!-- Panel 2: 3-State Sector Sleep Monitor -->
      <div class="card">
        <div class="card-head">
          <h2>Scale-to-Zero Sector Monitor</h2>
          <div class="btn-row">
            <button onclick="sweepSectors('warm')">Cool → Warm-Sleep</button>
            <button onclick="sweepSectors('cold')">Deep Cold (0 W)</button>
          </div>
        </div>
        <div class="sector-list" id="sector-list"></div>
      </div>

      <!-- Panel 3: Air-Gapped Hybrid KB -->
      <div class="card">
        <div class="card-head">
          <h2>Air-Gapped Hybrid KB (SQLite FTS5 + Int8 + RRF)</h2>
          <button onclick="runKbPreset('politica de reembolso y facturacion con CFDI')">Spanish Accent-Fold Demo</button>
        </div>
        <div class="input-row">
          <input id="kb-input" type="text" placeholder="Search local corporate policies (accents optional)..." />
          <button class="primary" onclick="searchKb()">Search KB</button>
        </div>
        <div id="kb-hits" style="min-height: 120px;"></div>
      </div>

      <!-- Panel 4: CISO Tool Firewall & LoRA Export -->
      <div class="card">
        <div class="card-head">
          <h2>CISO 5-Layer Tool Firewall &amp; In-House LoRA Export</h2>
          <button class="primary" onclick="downloadLora()">Export LoRA JSONL</button>
        </div>
        <div class="btn-row">
          <button class="danger" onclick="probeFirewall('rbac')">Probe RBAC Attack</button>
          <button class="danger" onclick="probeFirewall('traversal')">Probe Path Traversal</button>
          <button class="danger" onclick="probeFirewall('ssrf')">Probe SSRF IMDS</button>
          <button class="primary" onclick="probeFirewall('allow')">Allowed + Redact Secret</button>
        </div>
        <div id="audit-list" style="max-height: 210px; overflow-y: auto;"></div>
      </div>
    </section>
  </main>

  <script>
    async function refreshState() {
      const res = await fetch('/api/state');
      const data = await res.json();
      document.getElementById('node-badge').textContent = data.nodeVersion + ' · SQLite FTS5 ' + (data.fts5Ok ? 'OK' : 'ERR');

      const hot = data.sectors.filter((s) => s.state === 'hot').length;
      const totalRam = data.sectors.reduce((acc, s) => acc + s.estimatedRamMb, 0);
      document.getElementById('kpi-sectors').textContent = hot + ' awake / ' + (data.sectors.length - hot) + ' asleep';
      document.getElementById('kpi-ram').textContent = totalRam + ' MB active overlay RAM';

      document.getElementById('kpi-saved').textContent = data.energy.totalSavedWh.toFixed(4) + ' Wh';
      document.getElementById('kpi-local').textContent = data.energy.totalLocalWh.toFixed(5) + ' Wh local · ' + data.energy.totalTraces + ' traces';

      document.getElementById('kpi-kb').textContent = data.kbStats.chunkCount + ' chunks · ' + data.kbStats.documentCount + ' docs';
      document.getElementById('kpi-embed').textContent = data.kbStats.embedderId + ' (' + data.kbStats.quantization + ')';

      const blocked = data.auditLog.filter((a) => !a.allowed).length;
      document.getElementById('kpi-fw').textContent = blocked + ' blocked / ' + data.auditLog.length + ' total';

      const listEl = document.getElementById('sector-list');
      listEl.innerHTML = '';
      for (const s of data.sectors) {
        const cls = s.state === 'hot' ? 'hot' : s.state === 'warm-sleep' ? 'warm' : '';
        const pillCls = s.state === 'hot' ? 'green' : s.state === 'warm-sleep' ? 'amber' : '';
        const row = document.createElement('div');
        row.className = 'sector-row ' + cls;
        row.innerHTML =
          '<div><strong class="mono">' + s.id + '</strong>' +
          '<div class="sector-meta">wakes=' + s.wakeCount + ' · ram=' + s.estimatedRamMb + ' MB' +
          (s.loraLoaded ? ' · LoRA active' : '') + '</div></div>' +
          '<span class="pill mono ' + pillCls + '">' + (s.state === 'deep-cold' ? 'zZz deep-cold' : s.state) + '</span>';
        listEl.appendChild(row);
      }

      const auditEl = document.getElementById('audit-list');
      auditEl.innerHTML = '';
      if (data.auditLog.length === 0) {
        auditEl.innerHTML = '<div class="audit-item" style="color:var(--dim)">No MCP calls yet — click any security probe button above.</div>';
      } else {
        for (const a of [...data.auditLog].reverse().slice(0, 8)) {
          const item = document.createElement('div');
          item.className = 'audit-item mono';
          const badge = a.allowed
            ? '<span class="pill green">ALLOW</span>'
            : '<span class="pill red">' + a.code + '</span>';
          item.innerHTML = badge + ' <strong>' + a.toolName + '</strong> args=' + JSON.stringify(a.redactedArgs);
          auditEl.appendChild(item);
        }
      }
    }

    async function runPreset(text) {
      document.getElementById('dispatch-input').value = text;
      await dispatchInput();
    }

    async function dispatchInput() {
      const text = document.getElementById('dispatch-input').value.trim();
      if (!text) return;
      const res = await fetch('/api/dispatch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      const decision = await res.json();
      const pill = document.getElementById('last-tier-pill');
      pill.textContent = 'TIER ' + decision.tier + ' · ' + decision.sectorId;
      pill.className = 'pill mono ' + (decision.tier === 0 ? 'cyan' : decision.tier === 1 ? 'green' : 'indigo');
      document.getElementById('dispatch-out').textContent = JSON.stringify({
        tier: decision.tier,
        sectorId: decision.sectorId,
        wakeStateBefore: decision.wakeStateBefore,
        escalated: decision.escalatedFromTier1,
        citations: decision.citations,
        output: decision.output,
        greenCompute: decision.telemetry.greenCompute,
      }, null, 2);
      await refreshState();
    }

    async function sweepSectors(mode) {
      await fetch('/api/sectors/sweep', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      await refreshState();
    }

    async function runKbPreset(q) {
      document.getElementById('kb-input').value = q;
      await searchKb();
    }

    async function searchKb() {
      const query = document.getElementById('kb-input').value.trim();
      if (!query) return;
      const res = await fetch('/api/kb/search', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query, topK: 3 }),
      });
      const data = await res.json();
      const el = document.getElementById('kb-hits');
      el.innerHTML = '';
      for (const h of data.hits) {
        const div = document.createElement('div');
        div.className = 'hit-item';
        div.innerHTML =
          '<div class="mono" style="font-size:11.5px;color:#7dd3fc">' + h.citation +
          ' · rrf=' + h.rrfScore + ' · lexRank=' + (h.lexicalRank ?? '-') +
          ' · vecRank=' + (h.vectorRank ?? '-') + ' · ' + data.latencyMs + 'ms</div>' +
          '<div style="font-weight:600;margin:3px 0">' + h.heading + '</div>' +
          '<div style="color:var(--muted);font-size:12px">' + h.content + '</div>';
        el.appendChild(div);
      }
    }

    async function probeFirewall(kind) {
      await fetch('/api/firewall/test', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind }),
      });
      await refreshState();
    }

    function downloadLora() {
      window.location.href = '/api/export-lora';
    }

    refreshState();
  </script>
</body>
</html>`;
}
