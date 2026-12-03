export function renderStudioHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>slm-mesh Studio v0.2.0 · Zero-Hardcode Local AI Workbench</title>
  <style>
    :root {
      --bg: #070b12;
      --sidebar: #0b111d;
      --surface: #0f1624;
      --surface-2: #151f33;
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
      background: var(--bg);
      color: var(--text);
      font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 13px;
      line-height: 1.45;
      display: grid;
      grid-template-columns: 236px 1fr;
      min-height: 100vh;
    }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, monospace; }

    /* Sidebar */
    aside {
      background: var(--sidebar);
      border-right: 1px solid var(--border);
      padding: 18px 14px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .brand { display: flex; align-items: center; gap: 10px; padding: 2px 6px; }
    .dot {
      width: 9px; height: 9px; border-radius: 999px;
      background: var(--green); box-shadow: 0 0 10px var(--green);
      flex-shrink: 0;
    }
    .brand h1 { margin: 0; font-size: 15px; font-weight: 800; letter-spacing: -0.01em; }
    .brand-sub { font-size: 11px; color: var(--dim); margin-top: 1px; }

    nav { display: flex; flex-direction: column; gap: 4px; }
    .nav-btn {
      text-align: left;
      border: 1px solid transparent;
      background: transparent;
      color: var(--muted);
      padding: 8px 10px;
      border-radius: 8px;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .nav-btn:hover { background: var(--surface); color: var(--text); }
    .nav-btn.active {
      background: var(--surface-2);
      color: var(--text);
      border-color: #2c3d59;
    }
    .nav-count {
      font-size: 10.5px;
      padding: 1px 6px;
      border-radius: 999px;
      background: #0d1526;
      color: var(--cyan);
      border: 1px solid #1e2d47;
    }
    .aside-foot {
      margin-top: auto;
      padding: 10px;
      border-radius: 10px;
      background: var(--surface);
      border: 1px solid var(--border);
      font-size: 11px;
      color: var(--muted);
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    /* Main Content */
    .main-wrap { display: flex; flex-direction: column; min-width: 0; }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 13px 22px;
      border-bottom: 1px solid var(--border);
      background: rgba(11, 17, 29, 0.72);
      backdrop-filter: blur(8px);
    }
    .header-title { font-size: 15px; font-weight: 700; }
    .header-sub { font-size: 11.5px; color: var(--dim); }
    .badges { display: flex; gap: 8px; flex-wrap: wrap; }
    .pill {
      padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 600;
      border: 1px solid var(--border); background: var(--surface); color: var(--muted);
    }
    .pill.green { color: #6ee7b7; border-color: rgba(16,185,129,0.4); background: var(--green-soft); }
    .pill.cyan { color: #7dd3fc; border-color: rgba(56,189,248,0.4); background: var(--cyan-soft); }
    .pill.indigo { color: #c7d2fe; border-color: rgba(129,140,248,0.4); background: var(--indigo-soft); }
    .pill.amber { color: #fde68a; border-color: rgba(245,158,11,0.4); background: var(--amber-soft); }
    .pill.red { color: #fca5a5; border-color: rgba(248,113,113,0.4); background: var(--red-soft); }

    main { padding: 18px 22px 32px; max-width: 1240px; width: 100%; }
    .view { display: none; flex-direction: column; gap: 16px; }
    .view.active { display: flex; }

    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
    .kpi {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 12px 14px;
    }
    .kpi-label { font-size: 10.5px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; }
    .kpi-val { font-size: 21px; font-weight: 800; margin-top: 4px; letter-spacing: -0.02em; }
    .kpi-sub { font-size: 11px; color: var(--dim); margin-top: 2px; }

    .grid-2 { display: grid; grid-template-columns: 1.1fr 0.9fr; gap: 14px; }
    .grid-eq { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 15px 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
    .card h2 { margin: 0; font-size: 14px; font-weight: 700; }
    .card-desc { margin: 0; font-size: 12px; color: var(--muted); }

    .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
    .field { display: flex; flex-direction: column; gap: 4px; flex: 1; min-width: 140px; }
    label { font-size: 11px; color: var(--muted); font-weight: 600; }
    input[type="text"], input[type="number"], select, textarea {
      width: 100%;
      background: #090e18;
      border: 1px solid #26354d;
      border-radius: 8px;
      color: var(--text);
      padding: 7px 10px;
      font-size: 12.5px;
      font-family: inherit;
      outline: none;
    }
    textarea { min-height: 76px; resize: vertical; }
    input:focus, select:focus, textarea:focus { border-color: var(--cyan); }
    input[type="range"] { accent-color: var(--green); width: 100%; }

    button {
      cursor: pointer;
      border-radius: 8px;
      border: 1px solid #334155;
      background: var(--surface-2);
      color: var(--text);
      padding: 6px 11px;
      font-size: 12px;
      font-weight: 600;
    }
    button:hover { border-color: var(--cyan); }
    button.primary { background: #0d3b2e; border-color: var(--green); color: #a7f3d0; }
    button.primary:hover { background: #114e3d; }
    button.danger { background: #2c1317; border-color: rgba(248,113,113,0.45); color: #fca5a5; }

    pre {
      margin: 0;
      background: #080c14;
      border: 1px solid #1b2538;
      border-radius: 9px;
      padding: 10px 12px;
      font-size: 11.5px;
      overflow-x: auto;
      max-height: 240px;
      color: #cbd5e1;
    }
    .item-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      padding: 9px 11px;
      border-radius: 9px;
      background: #0a101c;
      border: 1px solid #1b263b;
    }
    .item-row.hot { border-color: rgba(16, 185, 129, 0.55); background: #0c211b; }
    .item-row.warm { border-color: rgba(245, 158, 11, 0.45); }
    .item-meta { font-size: 11px; color: var(--dim); margin-top: 2px; }
    .banner {
      background: linear-gradient(135deg, #0d2138 0%, #0d2420 100%);
      border: 1px solid #26496b;
      border-radius: 12px;
      padding: 14px 16px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 14px;
      flex-wrap: wrap;
    }
    .toast {
      position: fixed;
      bottom: 18px;
      right: 18px;
      background: #0d3b2e;
      border: 1px solid var(--green);
      color: #d1fae5;
      padding: 9px 14px;
      border-radius: 9px;
      font-size: 12px;
      font-weight: 600;
      display: none;
      z-index: 50;
    }
    @media (max-width: 960px) {
      body { grid-template-columns: 1fr; }
      .kpis { grid-template-columns: repeat(2, 1fr); }
      .grid-2, .grid-eq { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <aside>
    <div class="brand">
      <div class="dot"></div>
      <div>
        <h1>slm-mesh <span class="mono" style="color:var(--cyan);font-size:11px">v0.2.0</span></h1>
        <div class="brand-sub mono" id="ws-name">workspace</div>
      </div>
    </div>

    <nav>
      <button class="nav-btn active" data-view="overview" onclick="switchView('overview')">Overview &amp; Playground <span class="nav-count mono" id="cnt-sectors">0</span></button>
      <button class="nav-btn" data-view="runtime" onclick="switchView('runtime')">Runtime &amp; Models</button>
      <button class="nav-btn" data-view="kb" onclick="switchView('kb')">Knowledge Base &amp; Indexer <span class="nav-count mono" id="cnt-docs">0</span></button>
      <button class="nav-btn" data-view="sectors" onclick="switchView('sectors')">Sector Builder (CRUD)</button>
      <button class="nav-btn" data-view="training" onclick="switchView('training')">In-House Training Lab <span class="nav-count mono" id="cnt-traces">0</span></button>
      <button class="nav-btn" data-view="mcp" onclick="switchView('mcp')">MCP &amp; CISO Audit <span class="nav-count mono" id="cnt-mcp">0</span></button>
    </nav>

    <div class="aside-foot mono">
      <div style="color:#6ee7b7">● 100% AIR-GAPPED</div>
      <div id="foot-node">Node 24 · SQLite FTS5</div>
      <div id="foot-rss">RSS: -- MB</div>
      <div style="color:var(--dim)">Persisted to mesh.json</div>
    </div>
  </aside>

  <div class="main-wrap">
    <header>
      <div>
        <div class="header-title" id="view-title">Overview &amp; Cognitive Load Balancer</div>
        <div class="header-sub mono" id="ws-path">Loading persistent workspace...</div>
      </div>
      <div class="badges">
        <span class="pill green mono">ZERO HARDCODE</span>
        <span class="pill cyan mono">/v1/chat/completions READY</span>
        <span class="pill mono">127.0.0.1</span>
      </div>
    </header>

    <main>
      <!-- VIEW 1: OVERVIEW & PLAYGROUND -->
      <section class="view active" id="view-overview">
        <div class="banner" id="onboarding-banner" style="display:none;">
          <div>
            <strong style="font-size:14px;">Clean Workspace (0 Hardcoded Sectors)</strong>
            <div style="color:var(--muted);font-size:12px;margin-top:2px;">Create your own micro-agents from scratch in Sector Builder, or load an optional external blueprint:</div>
          </div>
          <div class="row" id="template-buttons"></div>
        </div>

        <div class="kpis">
          <div class="kpi">
            <div class="kpi-label">Active / Dormant Sectors</div>
            <div class="kpi-val" id="kpi-sectors">0 / 0</div>
            <div class="kpi-sub" id="kpi-ram">0 MB active overlay · RSS -- MB</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Green Compute Saved</div>
            <div class="kpi-val" style="color:var(--green);" id="kpi-saved">0.0000 Wh</div>
            <div class="kpi-sub" id="kpi-local">0.0000 Wh local · 0 traces</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Air-Gapped Hybrid KB</div>
            <div class="kpi-val" style="color:var(--cyan);" id="kpi-kb">0 chunks</div>
            <div class="kpi-sub" id="kpi-embed">FTS5 + Int8 vectors + RRF</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">CISO Tool Firewall</div>
            <div class="kpi-val" style="color:var(--indigo);" id="kpi-fw">0 blocked</div>
            <div class="kpi-sub">5-layer RBAC · SSRF · Sandbox</div>
          </div>
        </div>

        <div class="grid-2">
          <div class="card">
            <div class="card-head">
              <h2>Cognitive Load Balancer Playground</h2>
              <span class="pill cyan mono" id="dispatch-tier-pill">TIER 0 · 0.5 · 1 · 2</span>
            </div>
            <p class="card-desc">Dispatch any event through your configured workspace sectors (persists traces to SQLite for HITL &amp; LoRA training).</p>
            <div class="row">
              <select id="dispatch-sector-select" style="max-width:210px;">
                <option value="">Auto-route (Cognitive LB)</option>
              </select>
              <input id="dispatch-input" type="text" placeholder="Type an event matching any of your sectors..." />
              <button class="primary" onclick="runDispatch()">Dispatch</button>
            </div>
            <pre class="mono" id="dispatch-out">Ready. Create a sector or load an optional blueprint to run live Tier 0 / 0.5 / 1 / 2 routing.</pre>
          </div>

          <div class="card">
            <div class="card-head">
              <h2>Scale-to-Zero Sector Monitor</h2>
              <div class="row">
                <button onclick="sweepSectors('warm')">Warm-Sleep</button>
                <button onclick="sweepSectors('cold')">Deep Cold (0 W)</button>
              </div>
            </div>
            <div id="sector-monitor-list" style="display:flex;flex-direction:column;gap:7px;"></div>
          </div>
        </div>
      </section>

      <!-- VIEW 2: RUNTIME & MODELS -->
      <section class="view" id="view-runtime">
        <div class="grid-eq">
          <div class="card">
            <h2>Tier 1 · Micro-Agent SLM Backend</h2>
            <p class="card-desc">Runs specialized 1B–E4B micro-agents (e.g. Nemotron-3.5-Bolt-E4B, Qwen 3B, OpenVINO NPU INT4).</p>
            <div class="field"><label>Provider Mode</label>
              <select id="rt1-mode">
                <option value="mock">mock (Zero-weight schema dry-run)</option>
                <option value="embedded-llama">embedded-llama (Local GGUF via node-llama-cpp)</option>
                <option value="openai-compat">openai-compat (OpenVINO OVMS · colibri · llama-server · Ollama)</option>
              </select>
            </div>
            <div class="field"><label>Model Name / GGUF Path</label><input id="rt1-model" type="text" /></div>
            <div class="field"><label>Base URL (for openai-compat)</label><input id="rt1-url" type="text" placeholder="http://127.0.0.1:8080" /></div>
            <div class="field"><label>Assumed Local Power (Watts)</label><input id="rt1-watts" type="number" value="22" /></div>
          </div>

          <div class="card">
            <h2>Tier 2 · Compact Local Orchestrator</h2>
            <p class="card-desc">Wakes only when Tier 1 confidence drops below threshold or for multi-step escalations (e.g. 14B or JustVugg/colibri).</p>
            <div class="field"><label>Provider Mode</label>
              <select id="rt2-mode">
                <option value="mock">mock (Dry-run)</option>
                <option value="openai-compat">openai-compat (JustVugg/colibri :8000 · llama-server)</option>
                <option value="embedded-llama">embedded-llama (Local GGUF)</option>
              </select>
            </div>
            <div class="field"><label>Model Name / GGUF Path</label><input id="rt2-model" type="text" /></div>
            <div class="field"><label>Base URL (for openai-compat)</label><input id="rt2-url" type="text" placeholder="http://127.0.0.1:8000" /></div>
            <div class="field"><label>Assumed Local Power (Watts)</label><input id="rt2-watts" type="number" value="38" /></div>
          </div>
        </div>
        <div class="row">
          <button class="primary" onclick="saveRuntimeConfig()">Save Runtime to mesh.json</button>
        </div>
      </section>

      <!-- VIEW 3: KNOWLEDGE BASE & RESUMABLE INDEXER -->
      <section class="view" id="view-kb">
        <div class="grid-eq">
          <div class="card">
            <h2>Resumable Folder / Network-Share Indexer</h2>
            <p class="card-desc">Crash-safe SQLite checkpoints (.md, .txt, .json, .csv, .html, .pdf). Survives PC shutdowns and resumes exactly where it stopped.</p>
            <div class="field"><label>Local Folder or Mounted Share Path</label><input id="ing-dir" type="text" placeholder="/path/to/documents/or/invoices" /></div>
            <div class="field"><label>KB Namespace (sourcePrefix)</label><input id="ing-ns" type="text" placeholder="e.g. brand, invoices, support, legal" /></div>
            <div class="field">
              <label>CPU / I/O Resource Budget: <strong class="mono" style="color:var(--green)" id="slider-label">50% (Balanced · ~60 ms/file pause)</strong></label>
              <input id="ing-slider" type="range" min="10" max="100" step="5" value="50" oninput="updateSliderLabel()" />
            </div>
            <div class="row">
              <button class="primary" onclick="startDirIngest()">Start Resumable Indexing</button>
            </div>
            <div id="kb-jobs-list" style="display:flex;flex-direction:column;gap:7px;margin-top:6px;"></div>
          </div>

          <div class="card">
            <h2>Direct Document Ingest &amp; Embedding Config</h2>
            <div class="row">
              <div class="field"><label>Filename</label><input id="txt-file" type="text" placeholder="brand-guidelines.md" /></div>
              <div class="field"><label>Namespace</label><input id="txt-ns" type="text" placeholder="brand" /></div>
            </div>
            <div class="field"><label>Document Content (Markdown / Text / CSV / HTML)</label><textarea id="txt-content" placeholder="Paste corporate policy, brand guide, or runbook..."></textarea></div>
            <div class="row">
              <button class="primary" onclick="ingestTextDoc()">Ingest into Hybrid KB</button>
            </div>
            <hr style="border:none;border-top:1px solid var(--border);margin:4px 0" />
            <div class="row">
              <div class="field"><label>Embedder</label>
                <select id="kb-embedder">
                  <option value="hash-ngram">hash-ngram (Zero-download 384d)</option>
                  <option value="onnx-int8">onnx-int8 (multilingual-e5-small ~120MB)</option>
                </select>
              </div>
              <div class="field"><label>Chunk Size</label><input id="kb-maxchars" type="number" value="650" /></div>
              <div class="field"><label>RRF k</label><input id="kb-rrfk" type="number" value="60" /></div>
            </div>
            <button onclick="saveKbConfig()">Save KB Settings to mesh.json</button>
          </div>
        </div>

        <div class="card">
          <h2>Hybrid Search Explorer (FTS5 BM25 + Int8 Vectors + RRF Citations)</h2>
          <div class="row">
            <input id="kb-q-ns" type="text" placeholder="Optional prefix (e.g. brand/)" style="max-width:200px;" />
            <input id="kb-q" type="text" placeholder="Search your local Knowledge Base..." />
            <button class="primary" onclick="runKbQuery()">Search KB</button>
          </div>
          <div id="kb-results" style="display:flex;flex-direction:column;gap:7px;"></div>
        </div>
      </section>

      <!-- VIEW 4: SECTOR BUILDER (CRUD) -->
      <section class="view" id="view-sectors">
        <div class="grid-2">
          <div class="card">
            <h2>Create / Edit Micro-Agent Sector (Persisted in mesh.json)</h2>
            <div class="row">
              <div class="field"><label>Sector ID</label><input id="sec-id" type="text" placeholder="e.g. ad-copy-qa" /></div>
              <div class="field"><label>KB Namespace Prefix</label><input id="sec-kb" type="text" placeholder="e.g. brand/" /></div>
            </div>
            <div class="field"><label>Role Description</label><input id="sec-role" type="text" placeholder="Audit campaign headlines against brand voice" /></div>
            <div class="field"><label>Guiding Principles (System Prompt)</label><textarea id="sec-prompt" placeholder="Write clear principles rather than brittle rules..."></textarea></div>
            <div class="row">
              <div class="field"><label>Routing Triggers (comma-separated)</label><input id="sec-triggers" type="text" placeholder="copy, headline, ad, campaign" /></div>
              <div class="field"><label>Confidence Escalation Threshold</label><input id="sec-conf" type="number" step="0.05" value="0.85" /></div>
            </div>
            <div class="field"><label>Output JSON Schema (GBNF Contract)</label>
              <textarea id="sec-schema" class="mono">{"type":"object","required":["decision","confidence"],"properties":{"decision":{"type":"string"},"confidence":{"type":"number"}}}</textarea>
            </div>
            <div class="row">
              <button class="primary" onclick="saveSector()">Save Sector to mesh.json</button>
              <button onclick="resetSectorForm()">Clear Form</button>
            </div>
          </div>

          <div class="card">
            <div class="card-head">
              <h2>Registered Sectors</h2>
              <div class="row" id="sector-tpl-buttons"></div>
            </div>
            <div id="sector-crud-list" style="display:flex;flex-direction:column;gap:8px;"></div>
          </div>
        </div>
      </section>

      <!-- VIEW 5: IN-HOUSE TRAINING LAB -->
      <section class="view" id="view-training">
        <div class="grid-eq">
          <div class="card">
            <div class="card-head">
              <h2>Offline LoRA / ONNX Bundle Generator</h2>
              <button onclick="window.location.href='/v1/traces/export-lora'">Download JSONL</button>
            </div>
            <p class="card-desc">Deduplicates approved traces, validates 100% against JSON Schema, splits 85/15, and writes reproducible offline scripts.</p>
            <div class="row">
              <div class="field"><label>Target Sector</label><select id="tr-sector"></select></div>
              <div class="field"><label>Training Target Backend</label>
                <select id="tr-backend">
                  <option value="mlx-lm">Apple Silicon (mlx-lm LoRA)</option>
                  <option value="unsloth-cuda">NVIDIA CUDA (Unsloth QLoRA)</option>
                  <option value="openvino-int4">Intel NPU / CPU (OpenVINO INT4)</option>
                  <option value="onnx-mnr-embedder">ONNX Embedder (MNR Contrastive)</option>
                </select>
              </div>
            </div>
            <div class="row">
              <div class="field"><label>Base Model ID</label><input id="tr-base" type="text" value="mlx-community/Qwen2.5-3B-Instruct-4bit" /></div>
              <div class="field" style="max-width:90px;"><label>Rank r</label><input id="tr-rank" type="number" value="16" /></div>
              <div class="field" style="max-width:90px;"><label>Epochs</label><input id="tr-epochs" type="number" value="3" /></div>
            </div>
            <div class="row">
              <button class="primary" onclick="generateBundle()">Generate Offline Bundle</button>
              <button onclick="detectGraduations()">Scan Neuro-Symbolic Graduation</button>
            </div>
            <pre class="mono" id="tr-output">Select a sector to generate an offline training bundle or detect Tier 0.5 symbolic graduation candidates.</pre>
          </div>

          <div class="card">
            <div class="card-head">
              <h2>HITL Trace Curation Queue</h2>
              <button onclick="refreshTraces()">Refresh</button>
            </div>
            <p class="card-desc">Approve or reject real runtime traces before distilling them into a 25 MB LoRA adapter.</p>
            <div id="hitl-list" style="display:flex;flex-direction:column;gap:7px;max-height:360px;overflow-y:auto;"></div>
          </div>
        </div>
      </section>

      <!-- VIEW 6: MCP SERVERS & CISO AUDIT -->
      <section class="view" id="view-mcp">
        <div class="grid-eq">
          <div class="card">
            <h2>Register MCP Server (Lazy stdio / Streamable HTTP)</h2>
            <div class="row">
              <div class="field"><label>Server ID</label><input id="mcp-id" type="text" placeholder="e.g. local-fs" /></div>
              <div class="field"><label>Transport</label>
                <select id="mcp-transport">
                  <option value="stdio">stdio (Lazy child process + burst TTL)</option>
                  <option value="http">http (Streamable HTTP / SSE)</option>
                </select>
              </div>
            </div>
            <div class="field"><label>Command (for stdio) or Endpoint URL (for http)</label><input id="mcp-target" type="text" placeholder="node /path/to/mcp-server.js OR http://127.0.0.1:9000/mcp" /></div>
            <button class="primary" onclick="registerMcp()">Save MCP Server to mesh.json</button>
            <div id="mcp-list" style="display:flex;flex-direction:column;gap:7px;margin-top:6px;"></div>
          </div>

          <div class="card">
            <h2>Redacted CISO Tool Firewall Audit Log</h2>
            <p class="card-desc">All MCP calls pass RBAC allowlists, JSON Schema, workspace sandbox, SSRF guard &amp; automatic secret redaction.</p>
            <div id="audit-log-list" style="display:flex;flex-direction:column;gap:6px;max-height:360px;overflow-y:auto;"></div>
          </div>
        </div>
      </section>
    </main>
  </div>

  <div class="toast" id="toast"></div>

  <script>
    const VIEW_TITLES = {
      overview: 'Overview & Cognitive Load Balancer',
      runtime: 'Runtime & Local Model Registry',
      kb: 'Air-Gapped Knowledge Base & Resumable Indexer',
      sectors: 'Zero-Hardcode Micro-Agent Sector Builder',
      training: 'In-House Training Lab & Neuro-Symbolic Graduation',
      mcp: 'Native MCP Servers & CISO Tool Firewall Audit'
    };

    let currentConfig = null;

    function toast(msg) {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.style.display = 'block';
      setTimeout(() => { el.style.display = 'none'; }, 2600);
    }

    function switchView(name) {
      document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
      document.getElementById('view-' + name).classList.add('active');
      document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
      document.getElementById('view-title').textContent = VIEW_TITLES[name] || name;
      if (name === 'training') refreshTraces();
    }

    function updateSliderLabel() {
      const pct = Number(document.getElementById('ing-slider').value);
      const ratio = pct >= 95 ? 0 : (100 - pct) / 90;
      const delay = Math.round(ratio * ratio * 450);
      const mode = pct <= 25 ? 'Silent Eco' : pct >= 85 ? 'Full Speed' : 'Balanced';
      document.getElementById('slider-label').textContent = pct + '% (' + mode + ' · ~' + delay + ' ms/file pause)';
    }

    async function loadTemplates() {
      const res = await fetch('/v1/templates');
      const data = await res.json();
      const targets = [document.getElementById('template-buttons'), document.getElementById('sector-tpl-buttons')];
      for (const box of targets) {
        box.innerHTML = '';
        for (const t of data.templates || []) {
          if (t.id === 'blank') continue;
          const btn = document.createElement('button');
          btn.textContent = 'Load ' + t.id + ' (' + t.sectorCount + ')';
          btn.onclick = () => applyTemplate(t.id);
          box.appendChild(btn);
        }
      }
    }

    async function applyTemplate(templateId) {
      await fetch('/v1/workspace/template', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ templateId }),
      });
      toast('Loaded optional blueprint: ' + templateId);
      await refreshAll();
    }

    async function refreshAll() {
      const [health, metrics, ws, mcp, audit] = await Promise.all([
        fetch('/v1/health').then((r) => r.json()),
        fetch('/v1/metrics').then((r) => r.json()),
        fetch('/v1/workspace').then((r) => r.json()),
        fetch('/v1/mcp/servers').then((r) => r.json()),
        fetch('/v1/audit').then((r) => r.json()),
      ]);
      currentConfig = ws;

      document.getElementById('ws-name').textContent = ws.name;
      document.getElementById('ws-path').textContent = health.rootDir + '/mesh.json';
      document.getElementById('foot-node').textContent = health.nodeVersion + ' · FTS5 ' + (health.fts5Ok ? 'OK' : 'ERR');
      document.getElementById('foot-rss').textContent = 'OS RSS: ' + metrics.rssMb + ' MB';

      const sectors = metrics.sectors || [];
      const awake = sectors.filter((s) => s.state === 'hot').length;
      const ram = sectors.reduce((a, s) => a + s.estimatedRamMb, 0);

      document.getElementById('cnt-sectors').textContent = String(sectors.length);
      document.getElementById('cnt-docs').textContent = String(metrics.kbStats.documentCount);
      document.getElementById('cnt-traces').textContent = String(metrics.energy.totalTraces);
      document.getElementById('cnt-mcp').textContent = String((mcp.servers || []).length);

      document.getElementById('onboarding-banner').style.display = sectors.length === 0 ? 'flex' : 'none';
      document.getElementById('kpi-sectors').textContent = awake + ' awake / ' + (sectors.length - awake) + ' asleep';
      document.getElementById('kpi-ram').textContent = ram + ' MB overlay · OS RSS ' + metrics.rssMb + ' MB';
      document.getElementById('kpi-saved').textContent = metrics.energy.totalSavedWh.toFixed(4) + ' Wh';
      document.getElementById('kpi-local').textContent = metrics.energy.totalLocalWh.toFixed(5) + ' Wh local · ' + metrics.energy.totalTraces + ' traces';
      document.getElementById('kpi-kb').textContent = metrics.kbStats.chunkCount + ' chunks · ' + metrics.kbStats.documentCount + ' docs';
      document.getElementById('kpi-embed').textContent = metrics.kbStats.embedderId;
      document.getElementById('kpi-fw').textContent = metrics.firewall.blocked + ' blocked / ' + metrics.firewall.total;

      // Populate selects
      const dispSel = document.getElementById('dispatch-sector-select');
      const trSel = document.getElementById('tr-sector');
      const prevDisp = dispSel.value;
      const prevTr = trSel.value;
      dispSel.innerHTML = '<option value="">Auto-route (Cognitive LB)</option>';
      trSel.innerHTML = '';
      for (const s of ws.sectors || []) {
        dispSel.innerHTML += '<option value="' + s.id + '">' + s.id + '</option>';
        trSel.innerHTML += '<option value="' + s.id + '">' + s.id + '</option>';
      }
      if (prevDisp) dispSel.value = prevDisp;
      if (prevTr) trSel.value = prevTr;

      // Sector Monitor
      const mon = document.getElementById('sector-monitor-list');
      mon.innerHTML = sectors.length === 0
        ? '<div class="item-row" style="color:var(--dim)">No sectors yet — create one in Sector Builder or load an optional blueprint.</div>'
        : '';
      for (const s of sectors) {
        const cls = s.state === 'hot' ? 'hot' : s.state === 'warm-sleep' ? 'warm' : '';
        const pCls = s.state === 'hot' ? 'green' : s.state === 'warm-sleep' ? 'amber' : '';
        const row = document.createElement('div');
        row.className = 'item-row ' + cls;
        row.innerHTML = '<div><strong class="mono">' + s.id + '</strong><div class="item-meta">wakes=' + s.wakeCount + ' · ram=' + s.estimatedRamMb + ' MB' + (s.loraLoaded ? ' · LoRA' : '') + '</div></div>' +
          '<span class="pill mono ' + pCls + '">' + (s.state === 'deep-cold' ? 'zZz deep-cold' : s.state) + '</span>';
        mon.appendChild(row);
      }

      // Sector CRUD list
      const crud = document.getElementById('sector-crud-list');
      crud.innerHTML = (ws.sectors || []).length === 0
        ? '<div class="item-row" style="color:var(--dim)">0 sectors configured.</div>'
        : '';
      for (const s of ws.sectors || []) {
        const row = document.createElement('div');
        row.className = 'item-row';
        row.innerHTML = '<div><strong class="mono">' + s.id + '</strong><div class="item-meta">' + s.role + ' · triggers=[' + (s.triggers || []).join(', ') + ']</div></div>' +
          '<div class="row"><button onclick="editSector(\\'' + s.id + '\\')">Edit</button><button class="danger" onclick="deleteSector(\\'' + s.id + '\\')">Delete</button></div>';
        crud.appendChild(row);
      }

      // Runtime fields
      document.getElementById('rt1-mode').value = ws.runtime.tier1.mode;
      document.getElementById('rt1-model').value = ws.runtime.tier1.model || '';
      document.getElementById('rt1-url').value = ws.runtime.tier1.baseUrl || '';
      document.getElementById('rt1-watts').value = ws.runtime.tier1.assumedLocalWatts || 22;
      if (ws.runtime.tier2) {
        document.getElementById('rt2-mode').value = ws.runtime.tier2.mode;
        document.getElementById('rt2-model').value = ws.runtime.tier2.model || '';
        document.getElementById('rt2-url').value = ws.runtime.tier2.baseUrl || '';
        document.getElementById('rt2-watts').value = ws.runtime.tier2.assumedLocalWatts || 38;
      }

      // KB config fields
      document.getElementById('kb-embedder').value = ws.kb.embedder;
      document.getElementById('kb-maxchars').value = ws.kb.maxChars;
      document.getElementById('kb-rrfk').value = ws.kb.rrfK;

      // Ingestion jobs
      const jobsEl = document.getElementById('kb-jobs-list');
      jobsEl.innerHTML = '';
      for (const j of (metrics.ingestionJobs || []).slice(0, 5)) {
        const etaTxt = j.etaMs ? Math.ceil(j.etaMs / 1000) + 's ETA' : 'done';
        const row = document.createElement('div');
        row.className = 'item-row';
        row.innerHTML = '<div><strong class="mono">' + j.jobId + '</strong> <span class="pill mono">' + j.status + '</span>' +
          '<div class="item-meta">' + j.processedFiles + '/' + j.totalFiles + ' files · ' + j.resourcePct + '% CPU · ' + etaTxt + '</div></div>' +
          '<div class="row">' +
          (j.status === 'running' ? '<button onclick="pauseJob(\\'' + j.jobId + '\\')">Pause</button>' : '') +
          (j.status === 'paused' ? '<button class="primary" onclick="resumeJob(\\'' + j.jobId + '\\')">Resume</button>' : '') +
          '</div>';
        jobsEl.appendChild(row);
      }

      // MCP list
      const mcpEl = document.getElementById('mcp-list');
      mcpEl.innerHTML = (mcp.servers || []).length === 0 ? '<div class="item-row" style="color:var(--dim)">No MCP servers registered yet.</div>' : '';
      for (const srv of mcp.servers || []) {
        const row = document.createElement('div');
        row.className = 'item-row';
        row.innerHTML = '<div><strong class="mono">' + srv.id + '</strong> <span class="pill mono">' + srv.transport + '</span><div class="item-meta">' + (srv.endpointUrl || srv.command) + '</div></div>' +
          '<button class="danger" onclick="deleteMcp(\\'' + srv.id + '\\')">Delete</button>';
        mcpEl.appendChild(row);
      }

      // Audit log
      const audEl = document.getElementById('audit-log-list');
      audEl.innerHTML = (audit.auditLog || []).length === 0 ? '<div class="item-row" style="color:var(--dim)">No MCP tool calls recorded yet.</div>' : '';
      for (const a of [...(audit.auditLog || [])].reverse().slice(0, 10)) {
        const row = document.createElement('div');
        row.className = 'item-row mono';
        row.innerHTML = '<span>' + (a.allowed ? '<span class="pill green">ALLOW</span>' : '<span class="pill red">' + a.code + '</span>') + ' ' + a.toolName + '</span><span style="color:var(--dim)">' + JSON.stringify(a.redactedArgs) + '</span>';
        audEl.appendChild(row);
      }
    }

    async function runDispatch() {
      const text = document.getElementById('dispatch-input').value.trim();
      const sectorId = document.getElementById('dispatch-sector-select').value || undefined;
      if (!text) return;
      const res = await fetch('/v1/dispatch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, sectorId }),
      });
      const data = await res.json();
      document.getElementById('dispatch-tier-pill').textContent = data.error ? 'ERROR' : 'TIER ' + data.tier + ' · ' + data.sectorId;
      document.getElementById('dispatch-out').textContent = JSON.stringify(data, null, 2);
      await refreshAll();
    }

    async function sweepSectors(mode) {
      await fetch('/v1/sectors/sweep', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      toast('Sectors swept (' + mode + ')');
      await refreshAll();
    }

    async function saveRuntimeConfig() {
      await fetch('/v1/workspace/runtime', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          tier1: {
            mode: document.getElementById('rt1-mode').value,
            model: document.getElementById('rt1-model').value,
            baseUrl: document.getElementById('rt1-url').value || undefined,
            assumedLocalWatts: Number(document.getElementById('rt1-watts').value) || 22,
          },
          tier2: {
            mode: document.getElementById('rt2-mode').value,
            model: document.getElementById('rt2-model').value,
            baseUrl: document.getElementById('rt2-url').value || undefined,
            assumedLocalWatts: Number(document.getElementById('rt2-watts').value) || 38,
          },
        }),
      });
      toast('Runtime persisted to mesh.json');
      await refreshAll();
    }

    async function saveKbConfig() {
      await fetch('/v1/workspace/kb', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          embedder: document.getElementById('kb-embedder').value,
          maxChars: Number(document.getElementById('kb-maxchars').value) || 650,
          rrfK: Number(document.getElementById('kb-rrfk').value) || 60,
        }),
      });
      toast('KB configuration persisted to mesh.json');
      await refreshAll();
    }

    async function startDirIngest() {
      const dirPath = document.getElementById('ing-dir').value.trim();
      if (!dirPath) return;
      await fetch('/v1/kb/ingest/directory', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          dirPath,
          namespace: document.getElementById('ing-ns').value.trim() || undefined,
          resourcePct: Number(document.getElementById('ing-slider').value),
        }),
      });
      toast('Resumable indexing job started');
      setTimeout(refreshAll, 250);
    }

    async function pauseJob(id) { await fetch('/v1/kb/jobs/' + id + '/pause', { method: 'POST' }); await refreshAll(); }
    async function resumeJob(id) { await fetch('/v1/kb/jobs/' + id + '/resume', { method: 'POST' }); await refreshAll(); }

    async function ingestTextDoc() {
      const content = document.getElementById('txt-content').value.trim();
      if (!content) return;
      await fetch('/v1/kb/ingest/text', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          filename: document.getElementById('txt-file').value.trim() || 'doc.md',
          namespace: document.getElementById('txt-ns').value.trim() || undefined,
          content,
        }),
      });
      toast('Document queued for Hybrid KB');
      setTimeout(refreshAll, 250);
    }

    async function runKbQuery() {
      const query = document.getElementById('kb-q').value.trim();
      if (!query) return;
      const res = await fetch('/v1/kb/query', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query, sourcePrefix: document.getElementById('kb-q-ns').value.trim() || undefined, topK: 5 }),
      });
      const data = await res.json();
      const box = document.getElementById('kb-results');
      box.innerHTML = '';
      for (const h of data.hits || []) {
        const div = document.createElement('div');
        div.className = 'item-row';
        div.innerHTML = '<div><div class="mono" style="color:var(--cyan);font-size:11px">' + h.citation + ' · rrf=' + h.rrfScore + ' · lex=' + (h.lexicalRank ?? '-') + ' · vec=' + (h.vectorRank ?? '-') + '</div><div>' + h.content.slice(0, 180) + '</div></div>';
        box.appendChild(div);
      }
    }

    function editSector(id) {
      const s = (currentConfig.sectors || []).find((x) => x.id === id);
      if (!s) return;
      document.getElementById('sec-id').value = s.id;
      document.getElementById('sec-kb').value = s.kbSourcePrefix || '';
      document.getElementById('sec-role').value = s.role || '';
      document.getElementById('sec-prompt').value = s.systemPrompt || '';
      document.getElementById('sec-triggers').value = (s.triggers || []).join(', ');
      document.getElementById('sec-conf').value = s.confidenceThreshold ?? 0.85;
      document.getElementById('sec-schema').value = JSON.stringify(s.outputSchema, null, 2);
    }

    function resetSectorForm() {
      ['sec-id','sec-kb','sec-role','sec-prompt','sec-triggers'].forEach((id) => { document.getElementById(id).value = ''; });
    }

    async function saveSector() {
      const schema = JSON.parse(document.getElementById('sec-schema').value);
      const triggers = document.getElementById('sec-triggers').value.split(',').map((t) => t.trim()).filter(Boolean);
      const res = await fetch('/v1/sectors', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id: document.getElementById('sec-id').value.trim(),
          role: document.getElementById('sec-role').value.trim(),
          systemPrompt: document.getElementById('sec-prompt').value.trim(),
          triggers,
          kbSourcePrefix: document.getElementById('sec-kb').value.trim() || undefined,
          confidenceThreshold: Number(document.getElementById('sec-conf').value) || 0.85,
          outputSchema: schema,
        }),
      });
      if (!res.ok) { const e = await res.json(); toast('Error: ' + e.error); return; }
      toast('Sector saved to mesh.json');
      await refreshAll();
    }

    async function deleteSector(id) {
      await fetch('/v1/sectors/' + encodeURIComponent(id), { method: 'DELETE' });
      toast('Deleted sector: ' + id);
      await refreshAll();
    }

    async function refreshTraces() {
      const res = await fetch('/v1/training/traces?limit=30');
      const data = await res.json();
      const el = document.getElementById('hitl-list');
      el.innerHTML = (data.traces || []).length === 0 ? '<div class="item-row" style="color:var(--dim)">No traces yet — dispatch events in Overview first.</div>' : '';
      for (const t of data.traces || []) {
        const row = document.createElement('div');
        row.className = 'item-row';
        row.innerHTML = '<div><strong class="mono">' + t.sectorId + '</strong> <span class="pill mono">Tier ' + t.tier + '</span> ' +
          (t.approved ? '<span class="pill green">APPROVED</span>' : '<span class="pill amber">PENDING</span>') +
          '<div class="item-meta">' + t.userPrompt.slice(0, 90) + '</div></div>' +
          '<button onclick="toggleApprove(\\'' + t.traceId + '\\',' + (!t.approved) + ')">' + (t.approved ? 'Unapprove' : 'Approve') + '</button>';
        el.appendChild(row);
      }
    }

    async function toggleApprove(traceId, approved) {
      await fetch('/v1/training/traces/' + encodeURIComponent(traceId), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ approved }),
      });
      await refreshTraces();
    }

    async function generateBundle() {
      const sectorId = document.getElementById('tr-sector').value;
      if (!sectorId) return;
      const res = await fetch('/v1/training/sectors/' + encodeURIComponent(sectorId) + '/bundle', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          targetBackend: document.getElementById('tr-backend').value,
          baseModel: document.getElementById('tr-base').value.trim(),
          rank: Number(document.getElementById('tr-rank').value) || 16,
          epochs: Number(document.getElementById('tr-epochs').value) || 3,
        }),
      });
      document.getElementById('tr-output').textContent = JSON.stringify(await res.json(), null, 2);
      toast('Offline training bundle generated');
    }

    async function detectGraduations() {
      const sectorId = document.getElementById('tr-sector').value;
      if (!sectorId) return;
      const res = await fetch('/v1/training/sectors/' + encodeURIComponent(sectorId) + '/graduation-candidates', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ minSupport: 3, minConsistencyPct: 95 }),
      });
      document.getElementById('tr-output').textContent = JSON.stringify(await res.json(), null, 2);
    }

    async function registerMcp() {
      const id = document.getElementById('mcp-id').value.trim();
      const transport = document.getElementById('mcp-transport').value;
      const target = document.getElementById('mcp-target').value.trim();
      if (!id || !target) return;
      const payload = transport === 'http'
        ? { id, transport, endpointUrl: target }
        : { id, transport, command: target.split(' ')[0], args: target.split(' ').slice(1) };
      await fetch('/v1/mcp/servers', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      toast('MCP server saved to mesh.json');
      await refreshAll();
    }

    async function deleteMcp(id) {
      await fetch('/v1/mcp/servers/' + encodeURIComponent(id), { method: 'DELETE' });
      await refreshAll();
    }

    updateSliderLabel();
    loadTemplates();
    refreshAll();
  </script>
</body>
</html>`;
}
