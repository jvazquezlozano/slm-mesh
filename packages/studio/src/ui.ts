/**
 * Air-Gapped Chat-First Local Agent Workbench UI (`slm-mesh Studio v0.3.0`).
 * Inspired by Claude Code / Antigravity:
 * - Zero hardcoded domains/sectors (boots clean into Pure Markdown Chat + Meta-Architect)
 * - Left Control Rail: Agents with live Wake-on-Skill LEDs (Hot/Warm/Cold 0 MB),
 *   Knowledge Base with native Folder/File pickers + Drag & Drop + 10-100% CPU slider,
 *   MCP Servers with live Lazy Activation LEDs & CISO Firewall counter,
 *   and Live Consumption / Sleep-Time Auto-Training meter.
 * - Center Workbench: Pure Markdown chat, sandboxed HTML artifact preview (`iframe sandbox="allow-scripts"`),
 *   inline Meta-Architect proposal cards, per-agent conditional Export buttons, and 1-click LoRA feedback.
 * - Collapsible Right Inspector Drawer: Runtime & Models, Agent Powers Editor, Training Lab, MCP & CISO Audit.
 */
export function renderStudioHtml(): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>slm-mesh Studio v0.4.0 — Local Sovereign Agent Workbench</title>
  <style>
    :root {
      --bg: #090b10;
      --rail: #0d111a;
      --surface: #121723;
      --surface-2: #171e2e;
      --border: #1e2738;
      --border-hi: #2d3b54;
      --text: #e6edf7;
      --muted: #8b99b5;
      --subtle: #5c6a84;
      --accent: #38bdf8;
      --accent-soft: rgba(56, 189, 248, 0.12);
      --purple: #a78bfa;
      --purple-soft: rgba(167, 139, 250, 0.14);
      --green: #10b981;
      --green-soft: rgba(16, 185, 129, 0.14);
      --amber: #f59e0b;
      --amber-soft: rgba(245, 158, 11, 0.14);
      --red: #f43f5e;
      --red-soft: rgba(244, 63, 94, 0.14);
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      --sans: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
    }
    * { box-sizing: border-box; }
    html, body { height: 100%; margin: 0; background: var(--bg); color: var(--text); font-family: var(--sans); font-size: 13.5px; line-height: 1.5; overflow: hidden; }
    button, input, select, textarea { font-family: inherit; color: inherit; }
    button { cursor: pointer; }
    ::-webkit-scrollbar { width: 6px; height: 6px; }
    ::-webkit-scrollbar-track { background: transparent; }
    ::-webkit-scrollbar-thumb { background: #232d42; border-radius: 3px; }

    /* 3-zone Workbench Shell */
    .shell { display: flex; height: 100vh; width: 100vw; overflow: hidden; }

    /* LEFT CONTROL RAIL */
    .rail {
      width: 300px; min-width: 280px; max-width: 320px;
      background: var(--rail); border-right: 1px solid var(--border);
      display: flex; flex-direction: column; overflow: hidden;
    }
    .rail-head {
      padding: 13px 14px; border-bottom: 1px solid var(--border);
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
    }
    .brand { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .brand-dot {
      width: 10px; height: 10px; border-radius: 50%; background: var(--green);
      box-shadow: 0 0 10px var(--green); flex-shrink: 0;
    }
    .brand-title { font-weight: 700; font-size: 14px; letter-spacing: -0.2px; white-space: nowrap; }
    .brand-ws { font-size: 11px; color: var(--muted); font-family: var(--mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ver-pill {
      font-size: 10px; font-family: var(--mono); padding: 2px 6px; border-radius: 999px;
      background: var(--accent-soft); color: var(--accent); border: 1px solid rgba(56,189,248,0.28);
    }

    .rail-scroll { flex: 1; overflow-y: auto; padding: 10px 12px 14px; display: flex; flex-direction: column; gap: 14px; }
    .rail-sec-head {
      display: flex; align-items: center; justify-content: space-between; margin-bottom: 7px;
      font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.7px; color: var(--muted);
    }
    .rail-actions { display: flex; align-items: center; gap: 4px; }
    .icon-btn {
      background: transparent; border: 1px solid transparent; color: var(--muted);
      border-radius: 6px; padding: 3px 6px; font-size: 11.5px; line-height: 1;
      transition: all 0.14s ease;
    }
    .icon-btn:hover { background: var(--surface-2); border-color: var(--border); color: var(--text); }

    /* Agent LED Cards */
    .agent-list { display: flex; flex-direction: column; gap: 5px; }
    .agent-item {
      background: var(--surface); border: 1px solid var(--border); border-radius: 9px;
      padding: 8px 10px; transition: border-color 0.15s, background 0.15s; cursor: pointer;
    }
    .agent-item:hover { border-color: var(--border-hi); background: var(--surface-2); }
    .agent-item.pinned { border-color: var(--accent); box-shadow: 0 0 0 1px rgba(56,189,248,0.25); }
    .agent-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    .agent-name-wrap { display: flex; align-items: center; gap: 7px; min-width: 0; }
    .led { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
    .led.hot { background: var(--green); box-shadow: 0 0 9px var(--green); animation: pulse 2s infinite; }
    .led.warm-sleep { background: var(--amber); box-shadow: 0 0 6px var(--amber); }
    .led.deep-cold { background: #3b465e; }
    @keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.55; } }
    .agent-id { font-family: var(--mono); font-size: 12px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .agent-state { font-size: 10px; font-family: var(--mono); color: var(--subtle); white-space: nowrap; }
    .agent-state.hot { color: var(--green); }
    .agent-state.warm-sleep { color: var(--amber); }
    .agent-role { font-size: 11.5px; color: var(--muted); margin-top: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .agent-powers { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px; }
    .mini-tag {
      font-size: 9.5px; font-family: var(--mono); padding: 1px 5px; border-radius: 4px;
      background: #1a2234; color: #a9b9d6; border: 1px solid #253048;
    }
    .mini-tag.md { color: #7dd3fc; border-color: rgba(56,189,248,0.25); }
    .mini-tag.json { color: #c4b5fd; border-color: rgba(167,139,250,0.25); }
    .mini-tag.exp { color: #6ee7b7; border-color: rgba(16,185,129,0.25); }
    .mini-tag.mcp { color: #fcd34d; border-color: rgba(245,158,11,0.25); }

    .empty-rail-box {
      background: rgba(18,23,35,0.65); border: 1px dashed var(--border-hi); border-radius: 9px;
      padding: 10px; font-size: 11.5px; color: var(--muted); line-height: 1.45;
    }
    .tpl-row { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 8px; }
    .tpl-chip {
      font-size: 10.5px; padding: 3px 7px; border-radius: 6px;
      background: var(--surface-2); border: 1px solid var(--border); color: var(--text);
    }
    .tpl-chip:hover { border-color: var(--accent); color: var(--accent); }

    /* KB Drop Zone */
    .drop-zone {
      border: 1.5px dashed var(--border-hi); border-radius: 10px; padding: 11px 10px;
      background: rgba(18, 23, 35, 0.7); text-align: center; transition: all 0.15s;
    }
    .drop-zone.dragover {
      border-color: var(--accent); background: var(--accent-soft);
      box-shadow: 0 0 0 2px rgba(56,189,248,0.18);
    }
    .drop-title { font-size: 12px; font-weight: 600; color: var(--text); margin-bottom: 3px; }
    .drop-sub { font-size: 11px; color: var(--muted); margin-bottom: 9px; }
    .drop-btns { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    .btn-rail {
      background: var(--surface-2); border: 1px solid var(--border-hi); color: var(--text);
      border-radius: 7px; padding: 6px 8px; font-size: 11.5px; font-weight: 600;
      display: flex; align-items: center; justify-content: center; gap: 5px;
    }
    .btn-rail:hover { border-color: var(--accent); color: var(--accent); }
    .kb-meta {
      display: flex; align-items: center; justify-content: space-between;
      margin-top: 8px; font-size: 11px; color: var(--muted); font-family: var(--mono);
    }
    .kb-files { margin-top: 6px; display: flex; flex-direction: column; gap: 3px; max-height: 98px; overflow-y: auto; }
    .kb-file-row {
      display: flex; justify-content: space-between; gap: 6px; font-size: 11px; font-family: var(--mono);
      padding: 3px 6px; border-radius: 5px; background: rgba(23,30,46,0.65); color: #b5c3de;
    }
    .kb-file-row span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cpu-row { margin-top: 8px; padding-top: 7px; border-top: 1px solid var(--border); }
    .cpu-label { display: flex; justify-content: space-between; font-size: 10.5px; color: var(--muted); font-family: var(--mono); margin-bottom: 4px; }
    input[type="range"] { width: 100%; accent-color: var(--accent); margin: 0; }
    .job-banner {
      margin-top: 6px; padding: 6px 8px; border-radius: 7px; background: var(--accent-soft);
      border: 1px solid rgba(56,189,248,0.28); font-size: 11px; font-family: var(--mono);
    }
    .bar-track { height: 5px; background: #1e2738; border-radius: 999px; overflow: hidden; margin-top: 4px; }
    .bar-fill { height: 100%; background: linear-gradient(90deg, var(--accent), var(--green)); transition: width 0.25s; }

    /* MCP Sidebar Block */
    .mcp-item {
      display: flex; align-items: center; justify-content: space-between; gap: 6px;
      padding: 6px 8px; border-radius: 8px; background: var(--surface); border: 1px solid var(--border);
      margin-bottom: 5px; font-size: 11.5px;
    }
    .mcp-left { display: flex; align-items: center; gap: 7px; min-width: 0; }
    .mcp-name { font-family: var(--mono); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    /* Rail Footer: Live Consumption & Auto-Training */
    .rail-foot {
      border-top: 1px solid var(--border); padding: 10px 12px; background: #0a0e16;
      display: flex; flex-direction: column; gap: 7px;
    }
    .foot-model {
      display: flex; align-items: center; justify-content: space-between; gap: 6px;
      font-size: 11.5px; cursor: pointer; padding: 4px 6px; border-radius: 6px;
    }
    .foot-model:hover { background: var(--surface); }
    .foot-stats {
      display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px;
      font-family: var(--mono); font-size: 10.5px;
    }
    .stat-box { background: var(--surface); border: 1px solid var(--border); border-radius: 6px; padding: 4px 6px; }
    .stat-box .k { color: var(--subtle); font-size: 9.5px; display: block; }
    .stat-box .v { color: var(--text); font-weight: 700; }
    .stat-box .v.green { color: var(--green); }
    .train-mini {
      background: var(--surface); border: 1px solid var(--border); border-radius: 7px;
      padding: 6px 8px; cursor: pointer; transition: border-color 0.15s;
    }
    .train-mini:hover { border-color: var(--purple); }
    .train-mini-top { display: flex; justify-content: space-between; font-size: 10.5px; font-family: var(--mono); color: #cbd5e1; }

    /* CENTER WORKBENCH (CHAT-FIRST) */
    .main { flex: 1; display: flex; flex-direction: column; min-width: 0; background: var(--bg); }
    .topbar {
      height: 49px; border-bottom: 1px solid var(--border); padding: 0 16px;
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      background: rgba(13,17,26,0.75); backdrop-filter: blur(8px);
    }
    .mode-switch { display: flex; align-items: center; gap: 6px; }
    .mode-pill {
      background: var(--surface); border: 1px solid var(--border); color: var(--muted);
      border-radius: 8px; padding: 5px 11px; font-size: 12px; font-weight: 600;
      display: flex; align-items: center; gap: 5px; transition: all 0.14s;
    }
    .mode-pill.active { background: var(--accent-soft); border-color: rgba(56,189,248,0.45); color: var(--accent); }
    .mode-pill.arch.active { background: var(--purple-soft); border-color: rgba(167,139,250,0.5); color: var(--purple); }
    .pinned-pill {
      display: inline-flex; align-items: center; gap: 6px; padding: 4px 9px; border-radius: 999px;
      background: var(--green-soft); border: 1px solid rgba(16,185,129,0.4); color: var(--green);
      font-family: var(--mono); font-size: 11.5px; font-weight: 600;
    }
    .top-tools { display: flex; align-items: center; gap: 6px; }
    .tool-btn {
      background: transparent; border: 1px solid var(--border); color: var(--muted);
      border-radius: 7px; padding: 5px 10px; font-size: 12px; font-weight: 500;
    }
    .tool-btn:hover, .tool-btn.active { border-color: var(--accent); color: var(--text); background: var(--surface); }

    /* Chat Stream */
    .chat-scroll { flex: 1; overflow-y: auto; padding: 24px 20px; }
    .chat-col { max-width: 820px; margin: 0 auto; display: flex; flex-direction: column; gap: 18px; }

    .welcome {
      margin: 28px auto 8px; text-align: left; background: var(--surface);
      border: 1px solid var(--border); border-radius: 14px; padding: 22px 24px;
    }
    .welcome h1 { margin: 0 0 6px; font-size: 19px; letter-spacing: -0.3px; }
    .welcome p { margin: 0 0 16px; color: var(--muted); font-size: 13.5px; }
    .starter-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; }
    .starter-card {
      text-align: left; background: var(--rail); border: 1px solid var(--border);
      border-radius: 10px; padding: 11px 12px; transition: all 0.15s;
    }
    .starter-card:hover { border-color: var(--accent); transform: translateY(-1px); }
    .starter-card .st-k { font-size: 10.5px; font-family: var(--mono); color: var(--accent); font-weight: 700; margin-bottom: 4px; }
    .starter-card.arch .st-k { color: var(--purple); }
    .starter-card .st-t { font-size: 12.5px; color: var(--text); line-height: 1.4; }

    /* Chat Messages */
    .msg { display: flex; flex-direction: column; gap: 6px; }
    .msg.user { align-items: flex-end; }
    .msg-bubble-user {
      max-width: 82%; background: #192438; border: 1px solid #283a5a;
      border-radius: 14px 14px 4px 14px; padding: 10px 14px; white-space: pre-wrap;
    }
    .msg-card {
      background: var(--surface); border: 1px solid var(--border);
      border-radius: 12px; overflow: hidden;
    }
    .exec-bar {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
      padding: 8px 13px; background: #0f1420; border-bottom: 1px solid var(--border);
      font-family: var(--mono); font-size: 11px; color: var(--muted);
    }
    .exec-left { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
    .tier-badge {
      padding: 2px 7px; border-radius: 999px; font-weight: 700; font-size: 10.5px;
      background: var(--accent-soft); color: var(--accent);
    }
    .tier-badge.t0, .tier-badge.t05 { background: var(--green-soft); color: var(--green); }
    .tier-badge.t2 { background: var(--amber-soft); color: var(--amber); }
    .tier-badge.arch { background: var(--purple-soft); color: var(--purple); }
    .msg-body { padding: 14px 16px; font-size: 13.8px; line-height: 1.6; }
    .msg-body h1, .msg-body h2, .msg-body h3 { margin: 10px 0 6px; letter-spacing: -0.2px; }
    .msg-body h1 { font-size: 17px; } .msg-body h2 { font-size: 15px; } .msg-body h3 { font-size: 13.8px; }
    .msg-body p { margin: 0 0 9px; }
    .msg-body p:last-child { margin-bottom: 0; }
    .msg-body ul, .msg-body ol { margin: 4px 0 10px; padding-left: 20px; }
    .msg-body code {
      font-family: var(--mono); font-size: 12px; background: #1a2234;
      padding: 1px 5px; border-radius: 4px; color: #7dd3fc;
    }
    .msg-body pre {
      background: #0a0d14; border: 1px solid var(--border); border-radius: 8px;
      padding: 10px 12px; overflow-x: auto; margin: 8px 0;
    }
    .msg-body pre code { background: transparent; padding: 0; color: #dbe7ff; }
    .msg-body table { width: 100%; border-collapse: collapse; margin: 8px 0; font-size: 12.5px; }
    .msg-body th, .msg-body td { border: 1px solid var(--border); padding: 6px 8px; text-align: left; }
    .msg-body th { background: #151c2c; }
    .msg-body blockquote {
      border-left: 3px solid var(--accent); margin: 8px 0; padding: 4px 12px;
      color: var(--muted); background: rgba(56,189,248,0.05);
    }

    /* Sandboxed HTML Artifact Preview */
    .html-artifact {
      margin: 10px 0; border: 1px solid var(--border-hi); border-radius: 10px; overflow: hidden;
      background: #0a0d14;
    }
    .artifact-bar {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 6px 10px; background: #141b2b; border-bottom: 1px solid var(--border);
      font-size: 11px; font-family: var(--mono); color: var(--muted);
    }
    .artifact-frame { width: 100%; min-height: 240px; border: 0; background: #ffffff; display: block; }
    .artifact-code { display: none; padding: 10px; margin: 0; font-size: 11.5px; overflow-x: auto; max-height: 280px; }

    /* Structured JSON Summary Grid */
    .json-kv { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
    .kv-pill {
      background: #0e1320; border: 1px solid var(--border); border-radius: 7px;
      padding: 4px 9px; font-size: 12px;
    }
    .kv-pill .k { color: var(--muted); font-family: var(--mono); font-size: 11px; margin-right: 5px; }
    .kv-pill .v { font-weight: 600; color: var(--text); }

    /* Message Footer (Citations, Export Power, LoRA Feedback) */
    .msg-foot {
      padding: 8px 13px; border-top: 1px solid var(--border); background: #0d121d;
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
    }
    .cites { display: flex; flex-wrap: wrap; gap: 5px; }
    .cite-chip {
      font-size: 10.5px; font-family: var(--mono); padding: 2px 7px; border-radius: 5px;
      background: #161f31; border: 1px solid #25344f; color: #93c5fd;
    }
    .foot-btns { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
    .act-btn {
      font-size: 11px; padding: 3px 8px; border-radius: 6px; background: var(--surface-2);
      border: 1px solid var(--border); color: var(--muted);
    }
    .act-btn:hover { border-color: var(--accent); color: var(--text); }
    .act-btn.export { border-color: rgba(16,185,129,0.4); color: #6ee7b7; background: var(--green-soft); font-weight: 600; }
    .act-btn.ok { border-color: var(--green); color: var(--green); }
    .raw-json-box {
      display: none; margin: 0; padding: 10px 14px; background: #070a10;
      border-top: 1px solid var(--border); font-family: var(--mono); font-size: 11.5px;
      color: #a5f3fc; overflow-x: auto; max-height: 260px;
    }

    /* Meta-Architect Proposal Card */
    .prop-list { display: flex; flex-direction: column; gap: 8px; margin: 12px 0; }
    .prop-card {
      background: #0d121d; border: 1px solid var(--border-hi); border-radius: 9px; padding: 10px 12px;
      display: flex; align-items: flex-start; gap: 10px;
    }
    .prop-card input[type="checkbox"] { margin-top: 3px; accent-color: var(--purple); }
    .prop-meta { flex: 1; min-width: 0; }
    .prop-title { font-family: var(--mono); font-weight: 700; font-size: 12.5px; color: var(--text); }
    .prop-role { font-size: 12px; color: var(--muted); margin: 2px 0 6px; }
    .btn-primary {
      background: linear-gradient(135deg, #2563eb, #0ea5e9); border: 0; color: #fff;
      border-radius: 8px; padding: 8px 14px; font-size: 12.5px; font-weight: 600;
    }
    .btn-primary:hover { filter: brightness(1.08); }
    .btn-purple {
      background: linear-gradient(135deg, #7c3aed, #6366f1); border: 0; color: #fff;
      border-radius: 8px; padding: 8px 14px; font-size: 12.5px; font-weight: 600;
    }

    /* Composer */
    .composer-wrap {
      border-top: 1px solid var(--border); padding: 12px 20px 16px;
      background: rgba(13,17,26,0.92);
    }
    .composer {
      max-width: 820px; margin: 0 auto; background: var(--surface);
      border: 1px solid var(--border-hi); border-radius: 12px; padding: 10px 12px;
      display: flex; flex-direction: column; gap: 8px;
    }
    .composer:focus-within { border-color: var(--accent); box-shadow: 0 0 0 2px rgba(56,189,248,0.14); }
    .composer textarea {
      width: 100%; border: 0; background: transparent; resize: none; outline: none;
      font-size: 13.5px; min-height: 44px; max-height: 180px; color: var(--text);
    }
    .composer-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .composer-hint { font-size: 11px; color: var(--subtle); font-family: var(--mono); }

    /* RIGHT COLLAPSIBLE INSPECTOR DRAWER */
    .drawer {
      width: 390px; min-width: 340px; background: var(--rail);
      border-left: 1px solid var(--border); display: none; flex-direction: column; overflow: hidden;
    }
    .drawer.open { display: flex; }
    .drawer-head {
      height: 49px; padding: 0 14px; border-bottom: 1px solid var(--border);
      display: flex; align-items: center; justify-content: space-between;
    }
    .drawer-tabs { display: flex; gap: 4px; }
    .dtab {
      background: transparent; border: 1px solid transparent; color: var(--muted);
      border-radius: 6px; padding: 4px 8px; font-size: 11.5px; font-weight: 600;
    }
    .dtab.active { background: var(--surface-2); border-color: var(--border-hi); color: var(--text); }
    .drawer-body { flex: 1; overflow-y: auto; padding: 14px; display: flex; flex-direction: column; gap: 12px; }
    .field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 9px; }
    .field label { font-size: 11px; color: var(--muted); font-family: var(--mono); }
    .field input, .field select, .field textarea {
      background: var(--surface); border: 1px solid var(--border); border-radius: 7px;
      padding: 7px 9px; font-size: 12.5px; outline: none;
    }
    .field input:focus, .field select:focus, .field textarea:focus { border-color: var(--accent); }
    .panel-card {
      background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 12px;
    }
    .panel-card h3 { margin: 0 0 8px; font-size: 13px; }
    .trace-row {
      padding: 8px; border-radius: 8px; background: #0d121d; border: 1px solid var(--border);
      margin-bottom: 6px; font-size: 11.5px;
    }
    .audit-row {
      font-family: var(--mono); font-size: 11px; padding: 6px 8px; border-radius: 6px;
      background: #0d121d; border: 1px solid var(--border); margin-bottom: 5px;
    }
    .audit-row.deny { border-color: rgba(244,63,94,0.45); color: #fda4af; }
    .toast {
      position: fixed; bottom: 18px; right: 18px; z-index: 99;
      background: #172033; border: 1px solid var(--accent); color: var(--text);
      padding: 9px 14px; border-radius: 9px; font-size: 12px; font-family: var(--mono);
      box-shadow: 0 8px 28px rgba(0,0,0,0.45); display: none;
    }
    @media (max-width: 960px) {
      .rail { width: 250px; min-width: 230px; }
      .drawer { position: fixed; right: 0; top: 0; bottom: 0; z-index: 50; box-shadow: -8px 0 30px rgba(0,0,0,0.6); }
    }
  </style>
</head>
<body>
  <div class="shell">
    <!-- LEFT CONTROL RAIL -->
    <aside class="rail">
      <div class="rail-head">
        <div class="brand">
          <span class="brand-dot" id="globalLed"></span>
          <div style="min-width:0">
            <div class="brand-title">slm-mesh <span class="ver-pill">v0.4</span></div>
            <div class="brand-ws" id="wsName">loading...</div>
          </div>
        </div>
        <button class="icon-btn" title="Runtime & Modelos" onclick="openDrawer('runtime')">⚙</button>
      </div>

      <div class="rail-scroll">
        <!-- SECTION 1: AGENTS WITH LIVE WAKE-ON-SKILL LEDS -->
        <section>
          <div class="rail-sec-head">
            <span id="agentsCount">AGENTES (0)</span>
            <div class="rail-actions">
              <button class="icon-btn" title="Dormir todos los sectores (0 MB)" onclick="sweepSectors('cold')">🌙</button>
              <button class="icon-btn" title="Crear agente manual" onclick="openNewSector()">＋</button>
            </div>
          </div>
          <div id="agentList" class="agent-list"></div>
        </section>

        <!-- SECTION 2: KNOWLEDGE BASE (FOLDER / FILES BUTTONS + DRAG & DROP + CPU SLIDER) -->
        <section>
          <div class="rail-sec-head">
            <span>BASE DE CONOCIMIENTOS</span>
            <button class="icon-btn" title="Refrescar inventario" onclick="refreshAll()">↻</button>
          </div>
          <div class="drop-zone" id="kbDropZone">
            <div class="drop-title">Arrastra carpetas o archivos</div>
            <div class="drop-sub">.md · .txt · .csv · .json · .html · .pdf</div>
            <div class="drop-btns">
              <button class="btn-rail" type="button" onclick="document.getElementById('folderInput').click()">📂 Carpeta</button>
              <button class="btn-rail" type="button" onclick="document.getElementById('fileInput').click()">📄 Archivos</button>
            </div>
            <input id="folderInput" type="file" webkitdirectory directory multiple style="display:none" />
            <input id="fileInput" type="file" multiple accept=".md,.txt,.json,.csv,.tsv,.html,.htm,.pdf" style="display:none" />
          </div>
          <div class="kb-meta">
            <span id="kbSummary">0 docs · 0 chunks</span>
            <span id="kbNsCount">0 carpetas</span>
          </div>
          <div class="kb-files" id="kbFileList"></div>
          <div id="kbJobBox"></div>
          <div class="cpu-row">
            <div class="cpu-label">
              <span>CPU Indexer</span>
              <span id="cpuPctVal">60%</span>
            </div>
            <input id="cpuSlider" type="range" min="10" max="100" step="10" value="60" />
          </div>
        </section>

        <!-- SECTION 3: MCP SERVERS (LIVE LAZY STATUS + CISO FIREWALL) -->
        <section>
          <div class="rail-sec-head">
            <span id="mcpCount">MCP SERVERS (0)</span>
            <div class="rail-actions">
              <span class="mini-tag" id="fwBadge" title="CISO Tool Firewall">🛡 0</span>
              <button class="icon-btn" title="Conectar servidor MCP" onclick="openDrawer('mcp')">＋</button>
            </div>
          </div>
          <div id="mcpList"></div>
        </section>
      </div>

      <!-- FOOTER: LIVE CONSUMPTION & SLEEP-TIME AUTO-TRAINING -->
      <div class="rail-foot">
        <div class="foot-model" onclick="openDrawer('runtime')" title="Cambiar modelo local (llama-server / Ollama / GGUF)">
          <div style="display:flex;align-items:center;gap:6px;min-width:0">
            <span class="led hot" id="modelLed"></span>
            <span id="modelLabel" style="font-family:var(--mono);font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">mock</span>
          </div>
          <span style="font-size:10.5px;color:var(--accent)">cambiar</span>
        </div>
        <div class="foot-stats">
          <div class="stat-box"><span class="k">RAM</span><span class="v" id="stRss">0 MB</span></div>
          <div class="stat-box"><span class="k">LOCAL Wh</span><span class="v" id="stWh">0.00</span></div>
          <div class="stat-box"><span class="k">AHORRO</span><span class="v green" id="stSave">95%</span></div>
        </div>
        <div class="train-mini" onclick="openDrawer('training')" title="Auto-curación en vivo y Sleep-Time LoRA Training">
          <div class="train-mini-top">
            <span>🧬 Auto-Training</span>
            <span id="trainCount">0/30 trazas</span>
          </div>
          <div class="bar-track"><div class="bar-fill" id="trainBar" style="width:0%"></div></div>
        </div>
      </div>
    </aside>

    <!-- CENTER CHAT-FIRST WORKBENCH -->
    <main class="main">
      <header class="topbar">
        <div class="mode-switch">
          <button class="mode-pill active" id="btnModeAuto" onclick="setChatMode('auto')">💬 Auto / Chat</button>
          <button class="mode-pill arch" id="btnModeArch" onclick="setChatMode('architect')">✨ Arquitecto (Crear Agentes)</button>
          <span class="pinned-pill" id="pinnedPill" style="display:none">
            <span id="pinnedLabel">@agent</span>
            <button style="background:none;border:0;color:inherit;padding:0;font-weight:700" onclick="unpinAgent()">×</button>
          </span>
        </div>
        <div class="top-tools">
          <button class="tool-btn" id="topBtnRuntime" onclick="openDrawer('runtime')">Runtime</button>
          <button class="tool-btn" id="topBtnTraining" onclick="openDrawer('training')">Training Lab</button>
          <button class="tool-btn" id="topBtnMcp" onclick="openDrawer('mcp')">MCP & Audit</button>
        </div>
      </header>

      <div class="chat-scroll" id="chatScroll">
        <div class="chat-col" id="chatCol">
          <div class="welcome" id="welcomeBox">
            <h1>Local Sovereign Agent Workbench</h1>
            <p>
              Arrastra tu carpeta de documentos a la izquierda y empieza a chatear en Markdown puro, o activa
              <strong>✨ Arquitecto</strong> para describir lo que necesitas y construir tus micro-agentes con formatos de entrada/salida, exportación condicional y permisos MCP mínimos.
            </p>
            <div class="starter-grid">
              <button class="starter-card arch" onclick="useStarter('architect', 'Crea un equipo de marketing: uno recibe briefs y redacta propuestas en Markdown con tarjeta visual HTML, otro convierte campañas a JSON exportable y un revisor de tono de marca sin exportar archivos.')">
                <div class="st-k">✨ MODO ARQUITECTO · MARKETING</div>
                <div class="st-t">Diseña 3 agentes con poderes distintos (Markdown+HTML, Export JSON y Revisor sin exportar)</div>
              </button>
              <button class="starter-card arch" onclick="useStarter('architect', 'Crea un equipo de soporte y ventas sobre mi KB: un asesor en Markdown para clientes y un clasificador de tickets/reembolsos que exporte JSON estricto.')">
                <div class="st-k">✨ MODO ARQUITECTO · SOPORTE</div>
                <div class="st-t">Construye asesor conversacional + clasificador de tickets en JSON</div>
              </button>
              <button class="starter-card" onclick="useStarter('auto', 'Resume los documentos que tengo en mi Base de Conocimientos local y sugiere qué agentes conviene crear.')">
                <div class="st-k">💬 CHAT PURO SOBRE TU KB</div>
                <div class="st-t">Habla directo con tu SLM local citando los archivos que arrastraste</div>
              </button>
            </div>
          </div>
        </div>
      </div>

      <div class="composer-wrap">
        <div id="mockBanner" style="display:none;max-width:820px;margin:0 auto 8px;padding:8px 12px;border-radius:9px;background:var(--amber-soft);border:1px solid rgba(245,158,11,0.45);font-size:12px;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <span>⚠️ Estás en modo <strong>mock</strong> (sin modelo conectado). Conecta tu <code>llama-server</code> / Ollama para respuestas reales:</span>
          <div style="display:flex;gap:6px">
            <button class="act-btn export" onclick="autoDetectLocal()">🔌 Conectar modelo local</button>
            <button class="act-btn" onclick="openDrawer('runtime')">⚙ Runtime</button>
          </div>
        </div>
        <div class="composer">
          <textarea id="chatInput" rows="2" placeholder="Escribe en lenguaje normal... (el asistente responde en Markdown + preview HTML)"></textarea>
          <div class="composer-bar">
            <span class="composer-hint" id="composerHint">Enter para enviar · Shift+Enter nueva línea · 100% local & air-gapped</span>
            <button class="btn-primary" id="sendBtn" onclick="sendChat()">Enviar ➤</button>
          </div>
        </div>
      </div>
    </main>

    <!-- RIGHT COLLAPSIBLE INSPECTOR DRAWER -->
    <aside class="drawer" id="inspectorDrawer">
      <div class="drawer-head">
        <div class="drawer-tabs">
          <button class="dtab" id="dtab-runtime" onclick="openDrawer('runtime')">Runtime</button>
          <button class="dtab" id="dtab-sector" onclick="openDrawer('sector')">Agente</button>
          <button class="dtab" id="dtab-training" onclick="openDrawer('training')">Training</button>
          <button class="dtab" id="dtab-mcp" onclick="openDrawer('mcp')">MCP</button>
        </div>
        <button class="icon-btn" onclick="closeDrawer()">✕</button>
      </div>
      <div class="drawer-body" id="drawerBody"></div>
    </aside>
  </div>

  <div class="toast" id="toast"></div>

  <script>
    const state = {
      workspace: null,
      metrics: null,
      templates: [],
      chatMode: 'auto', // 'auto' | 'architect'
      pinnedSectorId: null,
      drawerTab: null,
      editingSectorId: null,
      history: [],
      sending: false,
      activeJobId: null,
      lastProposals: {},
      lastOutputs: {},
    };

    function esc(str) {
      return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function toast(msg) {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.style.display = 'block';
      clearTimeout(toast._t);
      toast._t = setTimeout(() => { el.style.display = 'none'; }, 3200);
    }

    async function api(url, opts = {}) {
      const res = await fetch(url, {
        headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
        ...opts,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
      return data;
    }

    /* ---------------- SAFE MARKDOWN + SANDBOXED HTML ARTIFACT RENDERER ---------------- */
    let artifactSeq = 0;
    function renderMarkdownSafe(md) {
      const src = String(md || '');
      const blocks = [];
      const tokenPrefix = '@@SLMBLOCK';
      const fenceRe = new RegExp('\\x60\\x60\\x60([a-z0-9_-]*)\\r?\\n([\\s\\S]*?)\\x60\\x60\\x60', 'gi');
      const replaced = src.replace(fenceRe, (_, lang, code) => {
        const idx = blocks.length;
        blocks.push({ lang: (lang || '').toLowerCase(), code });
        return tokenPrefix + idx + '@@';
      });

      const lines = replaced.split(/\\r?\\n/);
      let html = '';
      let inList = false;
      let inTable = false;

      const inlineCodeRe = new RegExp('\\x60([^\\x60]+)\\x60', 'g');
      const inlineFmt = (line) =>
        esc(line)
          .replace(inlineCodeRe, '<code>$1</code>')
          .replace(/\\*\\*([^*]+)\\*\\*/g, '<strong>$1</strong>')
          .replace(/\\*([^*]+)\\*/g, '<em>$1</em>');

      for (let i = 0; i < lines.length; i++) {
        const raw = lines[i];
        const trimmed = raw.trim();

        const tokMatch = trimmed.match(/^@@SLMBLOCK(\\d+)@@$/);
        if (tokMatch) {
          if (inList) { html += '</ul>'; inList = false; }
          if (inTable) { html += '</tbody></table>'; inTable = false; }
          const blk = blocks[Number(tokMatch[1])];
          if (blk.lang === 'html') {
            const aid = 'art-' + (++artifactSeq);
            const safeSrcdoc = esc(blk.code);
            html +=
              '<div class="html-artifact">' +
                '<div class="artifact-bar">' +
                  '<span>🖼 HTML Preview (sandbox aislado · 0 XSS)</span>' +
                  '<div style="display:flex;gap:5px">' +
                    '<button class="act-btn" onclick="toggleArtifact(\\'' + aid + '\\')">👁 / &lt;/&gt;</button>' +
                    '<button class="act-btn export" onclick="downloadArtifact(\\'' + aid + '\\')">⬇ .html</button>' +
                  '</div>' +
                '</div>' +
                '<iframe id="' + aid + '-frame" class="artifact-frame" sandbox="allow-scripts" srcdoc="' + safeSrcdoc + '"></iframe>' +
                '<pre id="' + aid + '-code" class="artifact-code"><code>' + esc(blk.code) + '</code></pre>' +
              '</div>';
          } else {
            html += '<pre><code>' + esc(blk.code) + '</code></pre>';
          }
          continue;
        }

        if (!trimmed) {
          if (inList) { html += '</ul>'; inList = false; }
          if (inTable) { html += '</tbody></table>'; inTable = false; }
          continue;
        }

        if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
          const cells = trimmed.slice(1, -1).split('|').map((c) => c.trim());
          if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
          if (!inTable) {
            if (inList) { html += '</ul>'; inList = false; }
            html += '<table><thead><tr>' + cells.map((c) => '<th>' + inlineFmt(c) + '</th>').join('') + '</tr></thead><tbody>';
            inTable = true;
          } else {
            html += '<tr>' + cells.map((c) => '<td>' + inlineFmt(c) + '</td>').join('') + '</tr>';
          }
          continue;
        } else if (inTable) {
          html += '</tbody></table>';
          inTable = false;
        }

        if (/^[-*]\\s+/.test(trimmed)) {
          if (!inList) { html += '<ul>'; inList = true; }
          html += '<li>' + inlineFmt(trimmed.replace(/^[-*]\\s+/, '')) + '</li>';
          continue;
        } else if (inList) {
          html += '</ul>';
          inList = false;
        }

        if (trimmed.startsWith('### ')) html += '<h3>' + inlineFmt(trimmed.slice(4)) + '</h3>';
        else if (trimmed.startsWith('## ')) html += '<h2>' + inlineFmt(trimmed.slice(3)) + '</h2>';
        else if (trimmed.startsWith('# ')) html += '<h1>' + inlineFmt(trimmed.slice(2)) + '</h1>';
        else if (trimmed.startsWith('> ')) html += '<blockquote>' + inlineFmt(trimmed.slice(2)) + '</blockquote>';
        else html += '<p>' + inlineFmt(trimmed) + '</p>';
      }
      if (inList) html += '</ul>';
      if (inTable) html += '</tbody></table>';
      return html;
    }

    window.toggleArtifact = (aid) => {
      const f = document.getElementById(aid + '-frame');
      const c = document.getElementById(aid + '-code');
      if (!f || !c) return;
      const showingFrame = f.style.display !== 'none';
      f.style.display = showingFrame ? 'none' : 'block';
      c.style.display = showingFrame ? 'block' : 'none';
    };

    window.downloadArtifact = (aid) => {
      const c = document.getElementById(aid + '-code');
      if (!c) return;
      triggerDownload(aid + '.html', c.textContent || '', 'text/html');
    };

    function triggerDownload(filename, content, mime) {
      const blob = new Blob([content], { type: mime + ';charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    }

    function jsonToCsv(obj) {
      const rows = Array.isArray(obj) ? obj : [obj];
      const keys = Array.from(new Set(rows.flatMap((r) => (r && typeof r === 'object' ? Object.keys(r) : []))));
      const escCsv = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
      return [keys.map(escCsv).join(','), ...rows.map((r) => keys.map((k) => escCsv(r?.[k])).join(','))].join('\\n');
    }

    window.exportDecision = (traceId, fmt) => {
      const rec = state.lastOutputs[traceId];
      if (!rec) return;
      if (fmt === 'json') {
        triggerDownload(rec.sectorId + '-' + traceId + '.json', JSON.stringify(rec.output, null, 2), 'application/json');
      } else if (fmt === 'csv') {
        triggerDownload(rec.sectorId + '-' + traceId + '.csv', jsonToCsv(rec.output), 'text/csv');
      } else if (fmt === 'html') {
        const raw = rec.rawText || String(rec.output?.markdown || '');
        const htmlBlockRe = new RegExp('\\x60\\x60\\x60html\\r?\\n([\\s\\S]*?)\\x60\\x60\\x60', 'i');
        const m = raw.match(htmlBlockRe);
        const content = m ? m[1] : '<!doctype html><meta charset="utf-8"><pre>' + esc(raw) + '</pre>';
        triggerDownload(rec.sectorId + '-' + traceId + '.html', content, 'text/html');
      } else {
        const md = rec.rawText || String(rec.output?.markdown || JSON.stringify(rec.output, null, 2));
        triggerDownload(rec.sectorId + '-' + traceId + '.md', md, 'text/markdown');
      }
      toast('Exportado .' + fmt);
    };

    /* ---------------- REFRESH WORKSPACE & LIVE SIDEBAR ---------------- */
    async function refreshAll() {
      const [ws, metrics, tpl] = await Promise.all([
        api('/v1/workspace'),
        api('/v1/metrics'),
        api('/v1/templates'),
      ]);
      state.workspace = ws;
      state.metrics = metrics;
      state.templates = tpl.templates || [];
      renderSidebar();
      if (state.drawerTab) renderDrawer();
    }

    function renderSidebar() {
      const ws = state.workspace;
      const m = state.metrics;
      if (!ws || !m) return;

      document.getElementById('wsName').textContent = ws.name;
      const statesById = Object.fromEntries((m.sectors || []).map((s) => [s.id, s]));
      const sectors = ws.sectors || [];
      document.getElementById('agentsCount').textContent = 'AGENTES (' + sectors.length + ')';

      const agentList = document.getElementById('agentList');
      if (sectors.length === 0) {
        agentList.innerHTML =
          '<div class="empty-rail-box">' +
            '<strong>0 agentes</strong> — el chat corre en modo libre sobre tu KB.<br/>' +
            'Usa <strong>✨ Arquitecto</strong> en el chat para diseñarlos automáticamente, o carga una plantilla:' +
            '<div class="tpl-row">' +
              state.templates.filter((t) => t.id !== 'blank').map((t) =>
                '<button class="tpl-chip" onclick="loadTemplate(\\'' + esc(t.id) + '\\')">' + esc(t.id) + '</button>'
              ).join('') +
            '</div>' +
          '</div>';
      } else {
        agentList.innerHTML = sectors.map((sec) => {
          const st = statesById[sec.id] || { state: 'deep-cold', estimatedRamMb: 0 };
          const stLabel = st.state === 'hot' ? 'HOT · ' + st.estimatedRamMb + ' MB' : st.state === 'warm-sleep' ? 'WARM' : 'COLD · 0 MB';
          const mode = sec.responseMode || 'json';
          const exp = sec.exportFormat && sec.exportFormat !== 'none' ? sec.exportFormat : null;
          const toolsN = (sec.allowedTools || []).length;
          const pinned = state.pinnedSectorId === sec.id ? ' pinned' : '';
          return (
            '<div class="agent-item' + pinned + '" onclick="pinAgent(\\'' + esc(sec.id) + '\\')">' +
              '<div class="agent-top">' +
                '<div class="agent-name-wrap">' +
                  '<span class="led ' + esc(st.state) + '"></span>' +
                  '<span class="agent-id">' + esc(sec.id) + '</span>' +
                '</div>' +
                '<div style="display:flex;align-items:center;gap:4px">' +
                  '<span class="agent-state ' + esc(st.state) + '">' + stLabel + '</span>' +
                  '<button class="icon-btn" title="Editar agente" onclick="event.stopPropagation();editSector(\\'' + esc(sec.id) + '\\')">✎</button>' +
                '</div>' +
              '</div>' +
              '<div class="agent-role">' + esc(sec.role) + '</div>' +
              '<div class="agent-powers">' +
                '<span class="mini-tag ' + mode + '">' + (mode === 'markdown' ? 'MD+HTML' : 'JSON') + '</span>' +
                (sec.loraPath ? '<span class="mini-tag exp">⚡ LoRA</span>' : '') +
                (exp ? '<span class="mini-tag exp">⬇ ' + esc(exp.toUpperCase()) + '</span>' : '') +
                (sec.kbSourcePrefix ? '<span class="mini-tag">📂 ' + esc(sec.kbSourcePrefix) + '</span>' : '') +
                (toolsN > 0 ? '<span class="mini-tag mcp">🔧 ' + toolsN + ' MCP</span>' : '') +
              '</div>' +
            '</div>'
          );
        }).join('');
      }

      // Knowledge Base stats & file inventory
      const inv = m.kbInventory || { namespaces: [], documents: [] };
      document.getElementById('kbSummary').textContent =
        (m.kbStats?.documentCount || 0) + ' docs · ' + (m.kbStats?.chunkCount || 0) + ' chunks';
      document.getElementById('kbNsCount').textContent =
        inv.namespaces.length + (inv.namespaces.length === 1 ? ' carpeta' : ' carpetas');
      document.getElementById('kbFileList').innerHTML = inv.documents.slice(0, 12).map((d) =>
        '<div class="kb-file-row"><span title="' + esc(d.source) + '">' + esc(d.source) + '</span><span>' + d.chunkCount + 'c</span></div>'
      ).join('');

      // Active ingestion job progress
      const jobs = m.ingestionJobs || [];
      const activeJob = jobs.find((j) => j.status === 'running' || j.status === 'queued' || j.status === 'paused');
      const jobBox = document.getElementById('kbJobBox');
      if (activeJob) {
        state.activeJobId = activeJob.jobId;
        const pct = activeJob.totalFiles > 0 ? Math.round((activeJob.processedFiles / activeJob.totalFiles) * 100) : 0;
        const etaSec = activeJob.etaMs ? Math.ceil(activeJob.etaMs / 1000) + 's' : '...';
        jobBox.innerHTML =
          '<div class="job-banner">' +
            '<div style="display:flex;justify-content:space-between">' +
              '<span>' + esc(activeJob.status.toUpperCase()) + ' ' + activeJob.processedFiles + '/' + activeJob.totalFiles + '</span>' +
              '<span>ETA ' + etaSec + '</span>' +
            '</div>' +
            '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%"></div></div>' +
          '</div>';
      } else {
        state.activeJobId = null;
        jobBox.innerHTML = '';
      }

      // MCP Servers sidebar block
      const mcps = ws.mcpServers || [];
      const mcpStatusMap = Object.fromEntries((m.mcpStatuses || []).map((s) => [s.serverId, s]));
      document.getElementById('mcpCount').textContent = 'MCP SERVERS (' + mcps.length + ')';
      document.getElementById('fwBadge').textContent = '🛡 ' + (m.firewall?.blocked || 0) + ' blk';
      const mcpList = document.getElementById('mcpList');
      if (mcps.length === 0) {
        mcpList.innerHTML = '<div class="empty-rail-box" style="padding:8px">Sin MCP conectados · CISO RBAC Default-Deny activo.</div>';
      } else {
        mcpList.innerHTML = mcps.map((srv) => {
          const st = mcpStatusMap[srv.id] || { warm: false, knownTools: [] };
          return (
            '<div class="mcp-item">' +
              '<div class="mcp-left">' +
                '<span class="led ' + (st.warm ? 'hot' : 'deep-cold') + '"></span>' +
                '<span class="mcp-name">' + esc(srv.id) + '</span>' +
              '</div>' +
              '<span class="mini-tag">' + (st.warm ? 'WARM' : 'LAZY') + ' · ' + st.knownTools.length + 't</span>' +
            '</div>'
          );
        }).join('');
      }

      // Footer consumption & Auto-Training meter
      const t1 = ws.runtime.tier1;
      const isMock = t1.mode === 'mock';
      const banner = document.getElementById('mockBanner');
      if (banner) banner.style.display = isMock ? 'flex' : 'none';
      document.getElementById('modelLed').className = 'led ' + (isMock ? 'warm-sleep' : 'hot');
      const shortModel = String(t1.model || '').split(/[\\/]/).pop() || t1.model;
      document.getElementById('modelLabel').textContent = shortModel + (isMock ? ' (mock)' : ' · local');
      document.getElementById('stRss').textContent = (m.rssMb || 0) + ' MB';
      document.getElementById('stWh').textContent = (m.energy?.totalLocalWh || 0).toFixed(3);
      const totalCloud = (m.energy?.totalLocalWh || 0) + (m.energy?.totalSavedWh || 0);
      const savePct = totalCloud > 0 ? Math.round(((m.energy?.totalSavedWh || 0) / totalCloud) * 100) : 95;
      document.getElementById('stSave').textContent = savePct + '%';

      const at = m.autoTraining || { approvedNeuralTraces: 0, threshold: 30, progressPct: 0 };
      const stJob = m.sleepTraining?.activeJob;
      if (stJob) {
        const pct = stJob.totalSteps > 0 ? Math.round((stJob.completedSteps / stJob.totalSteps) * 100) : 0;
        const stTag =
          stJob.status === 'running_chunk'
            ? 'Entrenando'
            : stJob.status === 'paused_for_chat'
              ? 'Pausado por chat'
              : 'Sleep-Time';
        document.getElementById('trainCount').textContent =
          stTag + ' · ' + stJob.completedSteps + '/' + stJob.totalSteps;
        document.getElementById('trainBar').style.width = pct + '%';
      } else {
        document.getElementById('trainCount').textContent = at.approvedNeuralTraces + '/' + at.threshold + ' trazas';
        document.getElementById('trainBar').style.width = at.progressPct + '%';
      }
    }

    /* ---------------- FOLDER / FILES PICKER + DRAG & DROP ---------------- */
    const SUPPORTED_EXT = /\\.(md|txt|json|csv|tsv|html|htm|pdf)$/i;

    async function readFileAsPayload(file, relPath) {
      const name = relPath || file.webkitRelativePath || file.name;
      if (!SUPPORTED_EXT.test(name)) return null;
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 8192) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
      }
      return { filename: name, contentBase64: btoa(bin) };
    }

    async function uploadFilePayloads(payloads) {
      const valid = payloads.filter(Boolean);
      if (valid.length === 0) {
        toast('Sin archivos soportados (.md, .txt, .csv, .json, .html, .pdf)');
        return;
      }
      const resourcePct = Number(document.getElementById('cpuSlider').value || 60);
      toast('Indexando ' + valid.length + ' archivo(s) a ' + resourcePct + '% CPU...');
      const res = await api('/v1/kb/ingest/files', {
        method: 'POST',
        body: JSON.stringify({ files: valid, resourcePct }),
      });
      state.activeJobId = res.job?.jobId || null;
      await refreshAll();
      pollActiveJob();
    }

    async function pollActiveJob() {
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 350));
        await refreshAll();
        if (!state.activeJobId) break;
      }
      toast('Base de Conocimientos actualizada');
    }

    document.getElementById('folderInput').addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      const payloads = await Promise.all(files.map((f) => readFileAsPayload(f, f.webkitRelativePath || f.name)));
      e.target.value = '';
      await uploadFilePayloads(payloads);
    });

    document.getElementById('fileInput').addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      const payloads = await Promise.all(files.map((f) => readFileAsPayload(f, f.name)));
      e.target.value = '';
      await uploadFilePayloads(payloads);
    });

    async function walkEntry(entry, prefix = '') {
      if (entry.isFile) {
        return new Promise((resolve) => {
          entry.file(async (file) => {
            resolve([await readFileAsPayload(file, prefix + file.name)]);
          }, () => resolve([]));
        });
      }
      if (entry.isDirectory) {
        const reader = entry.createReader();
        const entries = await new Promise((resolve) => reader.readEntries(resolve, () => resolve([])));
        const nested = await Promise.all(entries.map((ent) => walkEntry(ent, prefix + entry.name + '/')));
        return nested.flat();
      }
      return [];
    }

    const dropZone = document.getElementById('kbDropZone');
    dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('dragover'); });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
    dropZone.addEventListener('drop', async (e) => {
      e.preventDefault();
      dropZone.classList.remove('dragover');
      const items = Array.from(e.dataTransfer?.items || []);
      const payloads = [];
      for (const item of items) {
        const entry = item.webkitGetAsEntry ? item.webkitGetAsEntry() : null;
        if (entry) {
          payloads.push(...(await walkEntry(entry)));
        } else {
          const f = item.getAsFile();
          if (f) payloads.push(await readFileAsPayload(f, f.name));
        }
      }
      await uploadFilePayloads(payloads);
    });

    document.getElementById('cpuSlider').addEventListener('input', async (e) => {
      const pct = Number(e.target.value);
      document.getElementById('cpuPctVal').textContent = pct + '%';
      if (state.activeJobId) {
        await api('/v1/kb/jobs/' + encodeURIComponent(state.activeJobId), {
          method: 'PATCH',
          body: JSON.stringify({ resourcePct: pct }),
        }).catch(() => {});
      }
    });

    /* ---------------- CHAT WORKBENCH & META-ARCHITECT ---------------- */
    function setChatMode(mode) {
      state.chatMode = mode;
      document.getElementById('btnModeAuto').classList.toggle('active', mode === 'auto');
      document.getElementById('btnModeArch').classList.toggle('active', mode === 'architect');
      const ta = document.getElementById('chatInput');
      ta.placeholder =
        mode === 'architect'
          ? 'Describe en lenguaje normal qué equipo de agentes quieres crear (formatos, exportación, MCP)...'
          : 'Escribe en lenguaje normal... (el asistente responde en Markdown + HTML y prende el foquito del agente)';
    }

    function pinAgent(sectorId) {
      state.pinnedSectorId = state.pinnedSectorId === sectorId ? null : sectorId;
      const pill = document.getElementById('pinnedPill');
      if (state.pinnedSectorId) {
        setChatMode('auto');
        document.getElementById('pinnedLabel').textContent = '@' + state.pinnedSectorId;
        pill.style.display = 'inline-flex';
      } else {
        pill.style.display = 'none';
      }
      renderSidebar();
    }

    function unpinAgent() {
      state.pinnedSectorId = null;
      document.getElementById('pinnedPill').style.display = 'none';
      renderSidebar();
    }

    function useStarter(mode, text) {
      setChatMode(mode);
      document.getElementById('chatInput').value = text;
      sendChat();
    }

    function appendEl(html) {
      const w = document.getElementById('welcomeBox');
      if (w) w.style.display = 'none';
      const col = document.getElementById('chatCol');
      const wrap = document.createElement('div');
      wrap.innerHTML = html;
      const node = wrap.firstElementChild;
      col.appendChild(node);
      const sc = document.getElementById('chatScroll');
      sc.scrollTop = sc.scrollHeight;
      return node;
    }

    async function sendChat() {
      if (state.sending) return;
      const input = document.getElementById('chatInput');
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      state.sending = true;
      document.getElementById('sendBtn').disabled = true;

      appendEl('<div class="msg user"><div class="msg-bubble-user">' + esc(text) + '</div></div>');
      const thinking = appendEl(
        '<div class="msg"><div class="msg-card"><div class="exec-bar"><span>⏳ Procesando localmente en tu SLM...</span></div></div></div>',
      );

      try {
        const res = await api('/v1/chat', {
          method: 'POST',
          body: JSON.stringify({
            text,
            mode: state.chatMode,
            sectorId: state.chatMode === 'auto' ? state.pinnedSectorId : undefined,
            history: state.history.slice(-6),
          }),
        });
        thinking.remove();

        if (res.kind === 'architect_proposal') {
          renderArchitectProposal(res.proposal);
        } else {
          const d = res.decision;
          state.history.push({ role: 'user', content: text });
          state.history.push({ role: 'assistant', content: d.rawText || JSON.stringify(d.output) });
          renderDecisionMessage(d);
        }
        await refreshAll();
      } catch (err) {
        thinking.remove();
        appendEl('<div class="msg"><div class="msg-card"><div class="msg-body" style="color:var(--red)">Error: ' + esc(err.message) + '</div></div></div>');
      } finally {
        state.sending = false;
        document.getElementById('sendBtn').disabled = false;
      }
    }

    function renderArchitectProposal(prop) {
      const pid = 'prop-' + Date.now();
      state.lastProposals[pid] = prop.sectors;
      const cards = (prop.sectors || []).map((s, idx) => {
        const mode = s.responseMode || 'markdown';
        const exp = s.exportFormat && s.exportFormat !== 'none' ? '⬇ Export ' + s.exportFormat.toUpperCase() : 'Sin exportar';
        return (
          '<label class="prop-card">' +
            '<input type="checkbox" checked data-prop="' + pid + '" data-idx="' + idx + '" />' +
            '<div class="prop-meta">' +
              '<div class="prop-title">' + esc(s.id) + '</div>' +
              '<div class="prop-role">' + esc(s.role) + '</div>' +
              '<div class="agent-powers">' +
                '<span class="mini-tag ' + mode + '">' + (mode === 'markdown' ? 'Markdown + HTML' : 'JSON estricto') + '</span>' +
                '<span class="mini-tag">In: ' + esc(s.inputFormatHint || 'free-text') + '</span>' +
                '<span class="mini-tag ' + (s.exportFormat && s.exportFormat !== 'none' ? 'exp' : '') + '">' + esc(exp) + '</span>' +
                (s.kbSourcePrefix ? '<span class="mini-tag">📂 ' + esc(s.kbSourcePrefix) + '</span>' : '') +
                ((s.allowedTools || []).length > 0 ? '<span class="mini-tag mcp">🔧 ' + esc(s.allowedTools.join(', ')) + '</span>' : '') +
              '</div>' +
            '</div>' +
          '</label>'
        );
      }).join('');

      appendEl(
        '<div class="msg"><div class="msg-card">' +
          '<div class="exec-bar"><div class="exec-left">' +
            '<span class="tier-badge arch">✨ META-ARQUITECTO</span>' +
            '<span>' + prop.sectors.length + ' agentes propuestos · grounded en tu KB y MCPs</span>' +
          '</div></div>' +
          '<div class="msg-body">' +
            '<p>' + esc(prop.rationale) + '</p>' +
            '<div class="prop-list">' + cards + '</div>' +
            '<button class="btn-purple" id="apply-' + pid + '" onclick="applyProposal(\\'' + pid + '\\')">✓ Crear estos agentes en el sidebar</button>' +
          '</div>' +
        '</div></div>',
      );
    }

    window.applyProposal = async (pid) => {
      const all = state.lastProposals[pid] || [];
      const checks = Array.from(document.querySelectorAll('input[data-prop="' + pid + '"]'));
      const chosen = checks.filter((c) => c.checked).map((c) => all[Number(c.dataset.idx)]);
      if (chosen.length === 0) { toast('Selecciona al menos 1 agente'); return; }
      await api('/v1/architect/apply', {
        method: 'POST',
        body: JSON.stringify({ sectors: chosen }),
      });
      const btn = document.getElementById('apply-' + pid);
      if (btn) { btn.textContent = '✓ ' + chosen.length + ' agentes creados en el sidebar (COLD · 0 MB)'; btn.disabled = true; }
      setChatMode('auto');
      await refreshAll();
      toast(chosen.length + ' agentes listos en el sidebar');
    };

    function renderDecisionMessage(d) {
      state.lastOutputs[d.traceId] = d;
      const tierCls = d.tier === 0 ? 't0' : d.tier === 0.5 ? 't05' : d.tier === 2 ? 't2' : '';
      const tierTxt = d.sectorId === '_pure_chat' ? 'CHAT PURO' : 'TIER ' + d.tier;
      const wakeTxt = d.wakeStateBefore && d.wakeStateBefore !== 'unwoken' ? ' · despertó de ' + d.wakeStateBefore : '';
      const tel = d.telemetry || {};
      const wh = tel.greenCompute ? tel.greenCompute.localWh.toFixed(4) + ' Wh' : '';
      const speed = tel.tokensPerSec ? tel.tokensPerSec + ' tok/s' : '';

      let bodyHtml = '';
      if (d.responseMode === 'markdown' || typeof d.output?.markdown === 'string') {
        bodyHtml = renderMarkdownSafe(d.rawText || d.output.markdown || '');
      } else {
        const entries = Object.entries(d.output || {});
        const narrative = d.output?.answer || d.output?.reason || d.output?.summary;
        const pills = entries
          .filter(([k]) => !['answer', 'reason', 'summary', 'extracted_facts'].includes(k))
          .map(([k, v]) => '<div class="kv-pill"><span class="k">' + esc(k) + '</span><span class="v">' + esc(typeof v === 'object' ? JSON.stringify(v) : v) + '</span></div>')
          .join('');
        bodyHtml =
          (pills ? '<div class="json-kv">' + pills + '</div>' : '') +
          (narrative ? renderMarkdownSafe(String(narrative)) : '<pre><code>' + esc(JSON.stringify(d.output, null, 2)) + '</code></pre>');
      }

      const cites = (d.citations || []).map((c) => '<span class="cite-chip">📎 ' + esc(c) + '</span>').join('');
      const hasExport = d.exportFormat && d.exportFormat !== 'none';
      const exportBtn = hasExport
        ? '<button class="act-btn export" onclick="exportDecision(\\'' + esc(d.traceId) + '\\', \\'' + esc(d.exportFormat) + '\\')">⬇ Exportar .' + esc(d.exportFormat) + '</button>'
        : '';

      appendEl(
        '<div class="msg"><div class="msg-card">' +
          '<div class="exec-bar">' +
            '<div class="exec-left">' +
              '<span class="tier-badge ' + tierCls + '">' + tierTxt + '</span>' +
              '<strong>' + esc(d.sectorId) + '</strong>' +
              '<span>' + esc(wakeTxt) + '</span>' +
            '</div>' +
            '<span>' + (tel.totalMs || 0) + ' ms' + (speed ? ' · ' + speed : '') + (wh ? ' · ' + wh : '') + '</span>' +
          '</div>' +
          '<div class="msg-body">' + bodyHtml + '</div>' +
          '<div class="msg-foot">' +
            '<div class="cites">' + (cites || '<span style="font-size:11px;color:var(--subtle)">Sin citas KB</span>') + '</div>' +
            '<div class="foot-btns">' +
              exportBtn +
              '<button class="act-btn" onclick="toggleRawJson(\\'' + esc(d.traceId) + '\\')">{ } JSON</button>' +
              '<button class="act-btn" id="apr-' + esc(d.traceId) + '" onclick="approveTrace(\\'' + esc(d.traceId) + '\\')">👍 LoRA</button>' +
              '<button class="act-btn" onclick="openDrawer(\\'training\\')">✎ Corregir</button>' +
            '</div>' +
          '</div>' +
          '<pre class="raw-json-box" id="raw-' + esc(d.traceId) + '">' + esc(JSON.stringify(d.output, null, 2)) + '</pre>' +
        '</div></div>',
      );
    }

    window.toggleRawJson = (id) => {
      const el = document.getElementById('raw-' + id);
      if (el) el.style.display = el.style.display === 'block' ? 'none' : 'block';
    };

    window.approveTrace = async (id) => {
      await api('/v1/training/traces/' + encodeURIComponent(id), {
        method: 'PATCH',
        body: JSON.stringify({ approved: true }),
      });
      const btn = document.getElementById('apr-' + id);
      if (btn) { btn.classList.add('ok'); btn.textContent = '✓ En dataset LoRA'; }
      await refreshAll();
    };

    document.getElementById('chatInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendChat();
      }
    });

    /* ---------------- ACTIONS: TEMPLATES & SWEEP ---------------- */
    window.loadTemplate = async (id) => {
      await api('/v1/workspace/template', { method: 'POST', body: JSON.stringify({ templateId: id }) });
      await refreshAll();
      toast('Plantilla "' + id + '" cargada');
    };

    window.sweepSectors = async (mode) => {
      const res = await api('/v1/sectors/sweep', { method: 'POST', body: JSON.stringify({ mode }) });
      await refreshAll();
      toast('Sectores dormidos: ' + (res.report?.deepColdCount ?? 0) + ' en Deep-Cold (0 MB)');
    };

    /* ---------------- RIGHT INSPECTOR DRAWER ---------------- */
    function openDrawer(tab) {
      state.drawerTab = tab;
      document.getElementById('inspectorDrawer').classList.add('open');
      for (const t of ['runtime', 'sector', 'training', 'mcp']) {
        document.getElementById('dtab-' + t)?.classList.toggle('active', t === tab);
      }
      renderDrawer();
    }

    function closeDrawer() {
      state.drawerTab = null;
      document.getElementById('inspectorDrawer').classList.remove('open');
    }

    function openNewSector() {
      state.editingSectorId = null;
      openDrawer('sector');
    }

    function editSector(id) {
      state.editingSectorId = id;
      openDrawer('sector');
    }

    async function renderDrawer() {
      const body = document.getElementById('drawerBody');
      const ws = state.workspace;
      if (!ws) return;

      if (state.drawerTab === 'runtime') {
        const t1 = ws.runtime.tier1;
        body.innerHTML =
          '<div class="panel-card">' +
            '<h3>Motor Local (Tier 1 SLM)</h3>' +
            '<div class="field"><label>Modo</label><select id="rtMode">' +
              '<option value="mock"' + (t1.mode === 'mock' ? ' selected' : '') + '>mock (sin descargas)</option>' +
              '<option value="openai-compat"' + (t1.mode === 'openai-compat' ? ' selected' : '') + '>openai-compat (llama-server / Ollama / colibri)</option>' +
              '<option value="embedded-llama"' + (t1.mode === 'embedded-llama' ? ' selected' : '') + '>embedded-llama (GGUF directo)</option>' +
            '</select></div>' +
            '<div class="field"><label>Base URL (llama-server :8080 / Ollama :11434/v1)</label><input id="rtUrl" value="' + esc(t1.baseUrl || 'http://127.0.0.1:8080') + '" /></div>' +
            '<div class="field"><label>Modelo</label><input id="rtModel" value="' + esc(t1.model || '') + '" /></div>' +
            '<div class="field"><label>Watts asumidos (Apple M2 ≈ 18W)</label><input id="rtWatts" type="number" value="' + esc(t1.assumedLocalWatts ?? 18) + '" /></div>' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
              '<button class="btn-primary" onclick="saveRuntime()">Guardar Runtime</button>' +
              '<button class="act-btn export" onclick="autoDetectLocal()">🔌 Autodetectar :8080 / Ollama</button>' +
            '</div>' +
          '</div>' +
          '<div class="panel-card">' +
            '<h3>Plantillas Opcionales (externas)</h3>' +
            '<div class="tpl-row">' +
              state.templates.map((t) => '<button class="tpl-chip" onclick="loadTemplate(\\'' + esc(t.id) + '\\')">' + esc(t.id) + ' (' + t.sectorCount + ')</button>').join('') +
            '</div>' +
          '</div>';
      } else if (state.drawerTab === 'sector') {
        const sec = (ws.sectors || []).find((s) => s.id === state.editingSectorId);
        const mode = sec?.responseMode || 'markdown';
        const exp = sec?.exportFormat || 'none';
        body.innerHTML =
          '<div class="panel-card">' +
            '<h3>' + (sec ? 'Editar Agente: ' + esc(sec.id) : 'Nuevo Micro-Agente') + '</h3>' +
            '<div class="field"><label>ID del agente</label><input id="sId" value="' + esc(sec?.id || '') + '" placeholder="ej. campaign-strategist" /></div>' +
            '<div class="field"><label>Rol / Tarea (1 línea)</label><input id="sRole" value="' + esc(sec?.role || '') + '" /></div>' +
            '<div class="field"><label>Modo de salida</label><select id="sMode">' +
              '<option value="markdown"' + (mode === 'markdown' ? ' selected' : '') + '>Markdown libre (+ preview HTML sandboxed)</option>' +
              '<option value="json"' + (mode === 'json' ? ' selected' : '') + '>JSON estricto (GBNF Schema)</option>' +
            '</select></div>' +
            '<div class="field"><label>Formato de entrada esperado</label><input id="sInFmt" value="' + esc(sec?.inputFormatHint || 'free-text') + '" placeholder="brief-markdown, csv-table, free-text..." /></div>' +
            '<div class="field"><label>Poder de exportación (opcional)</label><select id="sExp">' +
              ['none', 'markdown', 'json', 'csv', 'html'].map((f) => '<option value="' + f + '"' + (exp === f ? ' selected' : '') + '>' + (f === 'none' ? 'Sin exportar' : 'Exportar .' + f) + '</option>').join('') +
            '</select></div>' +
            '<div class="field"><label>Triggers (separados por coma)</label><input id="sTrig" value="' + esc((sec?.triggers || []).join(', ')) + '" /></div>' +
            '<div class="field"><label>Carpeta KB permitida (ej. marketing/)</label><input id="sKb" value="' + esc(sec?.kbSourcePrefix || '') + '" /></div>' +
            '<div class="field"><label>Herramientas MCP permitidas (RBAC coma)</label><input id="sTools" value="' + esc((sec?.allowedTools || []).join(', ')) + '" /></div>' +
            '<div class="field"><label>System Prompt</label><textarea id="sPrompt" rows="4">' + esc(sec?.systemPrompt || '') + '</textarea></div>' +
            '<div class="field"><label>Output JSON Schema (solo modo JSON)</label><textarea id="sSchema" rows="4" style="font-family:var(--mono);font-size:11px">' + esc(JSON.stringify(sec?.outputSchema || { type: 'object', required: ['result', 'confidence'], properties: { result: { type: 'string' }, confidence: { type: 'number' } } }, null, 2)) + '</textarea></div>' +
            '<div style="display:flex;gap:8px">' +
              '<button class="btn-primary" onclick="saveSector()">Guardar Agente</button>' +
              (sec ? '<button class="act-btn" style="color:var(--red)" onclick="deleteSector(\\'' + esc(sec.id) + '\\')">Eliminar</button>' : '') +
            '</div>' +
          '</div>';
      } else if (state.drawerTab === 'training') {
        const [tr, sleep] = await Promise.all([
          api('/v1/training/traces?limit=25'),
          api('/v1/training/sleep'),
        ]);
        const at = state.metrics?.autoTraining || { approvedNeuralTraces: 0, threshold: 30, progressPct: 0 };
        const hw = sleep.hardware || {};
        const cfg = sleep.settings || {};
        const sJobs = sleep.jobs || [];
        const sectors = ws.sectors || [];
        body.innerHTML =
          '<div class="panel-card">' +
            '<h3>Sleep-Time LoRA Trainer (Estilo iPhone)</h3>' +
            '<div style="font-size:11.5px;color:var(--muted);margin-bottom:8px;padding:7px 9px;border-radius:7px;background:#0d121d;border:1px solid var(--border)">' +
              '<strong>' + esc(hw.totalRamGb || '?') + ' GB RAM</strong> · ' + (hw.onAcPower ? '⚡ Enchufada (AC)' : '🔋 En batería') + '<br/>' +
              esc(hw.ramBudgetNote || '') +
            '</div>' +
            '<div class="field"><label>Política de recursos</label><select id="slPolicy">' +
              '<option value="sleep-time-sliced"' + (cfg.policy === 'sleep-time-sliced' ? ' selected' : '') + '>Solo en inactividad (8 GB safe · pausa si chateas)</option>' +
              '<option value="background-throttled"' + (cfg.policy === 'background-throttled' ? ' selected' : '') + '>Segundo plano suave (16+ GB · nice -n 19)</option>' +
              '<option value="manual"' + (cfg.policy === 'manual' ? ' selected' : '') + '>Manual (solo micro-chunks al dar clic)</option>' +
            '</select></div>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">' +
              '<div class="field"><label>Pasos / chunk</label><input id="slChunk" type="number" value="' + esc(cfg.chunkSteps ?? 15) + '" /></div>' +
              '<div class="field"><label>Total pasos</label><input id="slTotal" type="number" value="' + esc(cfg.totalSteps ?? 120) + '" /></div>' +
            '</div>' +
            '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:9px;font-size:12px">' +
              '<label style="display:flex;align-items:center;gap:6px;cursor:pointer"><input id="slAc" type="checkbox"' + (cfg.onlyOnAcPower ? ' checked' : '') + ' /> Solo cuando esté enchufada (AC)</label>' +
              '<button class="act-btn" onclick="saveSleepSettings()">Guardar</button>' +
            '</div>' +
            '<div class="field"><label>Sector a entrenar</label><select id="trSector">' +
              sectors.map((s) => '<option value="' + esc(s.id) + '">' + esc(s.id) + (s.loraPath ? ' (⚡ LoRA)' : '') + '</option>').join('') +
            '</select></div>' +
            '<div class="field"><label>Backend de entrenamiento</label><select id="trBackend">' +
              '<option value="dry-run"' + (cfg.backend === 'dry-run' ? ' selected' : '') + '>dry-run (simulador checkpoints + A/B Gate)</option>' +
              '<option value="mlx-lm"' + (cfg.backend === 'mlx-lm' ? ' selected' : '') + '>mlx-lm (Apple Silicon M1/M2/M3/M4)</option>' +
              '<option value="unsloth-cuda"' + (cfg.backend === 'unsloth-cuda' ? ' selected' : '') + '>unsloth-cuda (RTX 3090 / 5070 Ti CUDA)</option>' +
            '</select></div>' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
              '<button class="btn-purple" onclick="enqueueSleepJob()">🧬 Encolar Sleep-Time LoRA</button>' +
              '<button class="act-btn" onclick="generateBundle()">📦 Exportar Bundle</button>' +
              '<button class="act-btn" onclick="checkGraduations()">🎓 Tier 0.5</button>' +
            '</div>' +
            '<div id="bundleOut" style="margin-top:8px;font-family:var(--mono);font-size:11px;color:var(--green)"></div>' +
          '</div>' +
          (sJobs.length > 0
            ? '<div class="panel-card"><h3>Jobs Resumibles (' + sJobs.length + ')</h3>' +
              sJobs.slice(0, 5).map((j) => {
                const pct = j.totalSteps > 0 ? Math.round((j.completedSteps / j.totalSteps) * 100) : 0;
                const done = j.status.startsWith('completed');
                return (
                  '<div class="trace-row">' +
                    '<div style="display:flex;justify-content:space-between;font-family:var(--mono);font-size:10.5px">' +
                      '<strong>' + esc(j.sectorId) + ' · ' + esc(j.backend) + '</strong>' +
                      '<span style="color:' + (j.status === 'completed_promoted' ? 'var(--green)' : j.status === 'paused_for_chat' ? 'var(--amber)' : 'var(--accent)') + '">' + esc(j.status) + '</span>' +
                    '</div>' +
                    '<div class="bar-track" style="margin:5px 0"><div class="bar-fill" style="width:' + pct + '%"></div></div>' +
                    '<div style="font-family:var(--mono);font-size:10.5px;color:var(--muted);margin-bottom:5px">' +
                      j.completedSteps + '/' + j.totalSteps + ' pasos' +
                      (j.lastLoss !== null ? ' · loss=' + j.lastLoss : '') +
                      (j.preemptionsByChat > 0 ? ' · pausado x' + j.preemptionsByChat + ' por chat' : '') +
                    '</div>' +
                    '<div style="font-size:11px;color:var(--subtle);margin-bottom:5px">' + esc(j.lastMessage) + '</div>' +
                    (!done
                      ? '<button class="act-btn export" onclick="stepSleepJob(\\'' + esc(j.jobId) + '\\')">⚡ +1 Micro-Chunk</button> ' +
                        '<button class="act-btn" onclick="pauseSleepJob(\\'' + esc(j.jobId) + '\\')">⏸ Pausar</button> ' +
                        '<button class="act-btn" onclick="resumeSleepJob(\\'' + esc(j.jobId) + '\\')">▶ Reanudar</button>'
                      : '') +
                  '</div>'
                );
              }).join('') +
            '</div>'
            : '') +
          '<div class="panel-card">' +
            '<h3>Cola HITL (' + at.approvedNeuralTraces + '/' + at.threshold + ' aprobadas)</h3>' +
            (tr.traces || []).slice(0, 8).map((row) =>
              '<div class="trace-row">' +
                '<div style="display:flex;justify-content:space-between;font-family:var(--mono);font-size:10.5px">' +
                  '<strong>' + esc(row.sectorId) + ' · T' + row.tier + '</strong>' +
                  '<span style="color:' + (row.approved ? 'var(--green)' : 'var(--amber)') + '">' + (row.approved ? 'APPROVED' : 'PENDING') + '</span>' +
                '</div>' +
                '<div style="color:var(--muted);margin:3px 0">' + esc(row.userPrompt.slice(0, 90)) + '</div>' +
                '<button class="act-btn" onclick="setTraceApproved(\\'' + esc(row.traceId) + '\\', true)">✓ Aprobar</button> ' +
                '<button class="act-btn" onclick="setTraceApproved(\\'' + esc(row.traceId) + '\\', false)">✗ Descartar</button>' +
              '</div>'
            ).join('') +
          '</div>';
      } else if (state.drawerTab === 'mcp') {
        const aud = await api('/v1/audit');
        const mcps = ws.mcpServers || [];
        body.innerHTML =
          '<div class="panel-card">' +
            '<h3>Conectar Servidor MCP (Lazy Activation)</h3>' +
            '<div class="field"><label>ID del servidor</label><input id="mId" placeholder="ej. filesystem-ops" /></div>' +
            '<div class="field"><label>Transporte</label><select id="mTrans"><option value="stdio">stdio (local lazy spawn)</option><option value="http">http (Streamable HTTP/SSE)</option></select></div>' +
            '<div class="field"><label>Comando (stdio) o URL (http)</label><input id="mTarget" placeholder="npx -y @modelcontextprotocol/server-..." /></div>' +
            '<button class="btn-primary" onclick="saveMcp()">Conectar MCP</button>' +
          '</div>' +
          '<div class="panel-card">' +
            '<h3>Servidores Registrados (' + mcps.length + ')</h3>' +
            (mcps.length === 0 ? '<div style="color:var(--muted);font-size:12px">Ningún servidor MCP configurado aún.</div>' : mcps.map((s) =>
              '<div class="mcp-item"><span class="mcp-name">' + esc(s.id) + ' (' + esc(s.transport) + ')</span>' +
              '<div style="display:flex;gap:4px"><button class="act-btn" onclick="discoverMcp(\\'' + esc(s.id) + '\\')">Discover</button>' +
              '<button class="act-btn" style="color:var(--red)" onclick="deleteMcp(\\'' + esc(s.id) + '\\')">×</button></div></div>'
            ).join('')) +
          '</div>' +
          '<div class="panel-card">' +
            '<h3>CISO Tool Firewall Audit Log</h3>' +
            ((aud.auditLog || []).length === 0
              ? '<div style="color:var(--muted);font-size:12px">Sin eventos aún · RBAC Default-Deny + Path Sandbox + SSRF guard activos.</div>'
              : aud.auditLog.slice(-12).reverse().map((a) =>
                  '<div class="audit-row ' + (a.allowed ? '' : 'deny') + '">[' + (a.allowed ? 'ALLOW' : esc(a.code)) + '] ' + esc(a.sectorId) + ' -> ' + esc(a.toolName) + '</div>'
                ).join('')) +
          '</div>';
      }
    }

    window.autoDetectLocal = async () => {
      try {
        const res = await api('/v1/runtime/autodetect', { method: 'POST', body: '{}' });
        await refreshAll();
        toast('Conectado a ' + res.detected.name + ' (' + res.detected.model + ')');
      } catch (err) {
        toast('No detecté servidor local en :8080 / :8000 / :11434');
      }
    };

    window.saveRuntime = async () => {
      const next = structuredClone(state.workspace.runtime);
      next.tier1.mode = document.getElementById('rtMode').value;
      next.tier1.baseUrl = document.getElementById('rtUrl').value.trim();
      next.tier1.model = document.getElementById('rtModel').value.trim();
      next.tier1.assumedLocalWatts = Number(document.getElementById('rtWatts').value || 18);
      await api('/v1/workspace/runtime', { method: 'PUT', body: JSON.stringify(next) });
      await refreshAll();
      toast('Runtime guardado en mesh.json');
    };

    window.saveSector = async () => {
      const id = document.getElementById('sId').value.trim();
      if (!id) { toast('Falta el ID del agente'); return; }
      const responseMode = document.getElementById('sMode').value;
      let outputSchema = { type: 'object', properties: { markdown: { type: 'string' } } };
      if (responseMode === 'json') {
        outputSchema = JSON.parse(document.getElementById('sSchema').value);
      }
      const payload = {
        id,
        role: document.getElementById('sRole').value.trim() || id,
        responseMode,
        inputFormatHint: document.getElementById('sInFmt').value.trim() || 'free-text',
        exportFormat: document.getElementById('sExp').value,
        triggers: document.getElementById('sTrig').value.split(',').map((s) => s.trim()).filter(Boolean),
        kbSourcePrefix: document.getElementById('sKb').value.trim() || undefined,
        allowedTools: document.getElementById('sTools').value.split(',').map((s) => s.trim()).filter(Boolean),
        systemPrompt: document.getElementById('sPrompt').value.trim() || 'You are a helpful local micro-agent.',
        outputSchema,
      };
      await api('/v1/sectors', { method: 'POST', body: JSON.stringify(payload) });
      state.editingSectorId = id;
      await refreshAll();
      toast('Agente "' + id + '" guardado');
    };

    window.deleteSector = async (id) => {
      await api('/v1/sectors/' + encodeURIComponent(id), { method: 'DELETE' });
      if (state.pinnedSectorId === id) unpinAgent();
      state.editingSectorId = null;
      await refreshAll();
      toast('Agente "' + id + '" eliminado');
    };

    window.setTraceApproved = async (id, approved) => {
      await api('/v1/training/traces/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ approved }) });
      await refreshAll();
    };

    window.saveSleepSettings = async () => {
      await api('/v1/training/sleep/settings', {
        method: 'PUT',
        body: JSON.stringify({
          policy: document.getElementById('slPolicy')?.value,
          chunkSteps: Number(document.getElementById('slChunk')?.value || 15),
          totalSteps: Number(document.getElementById('slTotal')?.value || 120),
          onlyOnAcPower: Boolean(document.getElementById('slAc')?.checked),
          backend: document.getElementById('trBackend')?.value,
        }),
      });
      await refreshAll();
      toast('Política Sleep-Time guardada');
    };

    window.enqueueSleepJob = async () => {
      const sectorId = document.getElementById('trSector')?.value;
      if (!sectorId) { toast('Crea al menos 1 agente primero'); return; }
      const backend = document.getElementById('trBackend')?.value || 'dry-run';
      const chunkSteps = Number(document.getElementById('slChunk')?.value || 15);
      const totalSteps = Number(document.getElementById('slTotal')?.value || 120);
      await api('/v1/training/sleep/jobs', {
        method: 'POST',
        body: JSON.stringify({ sectorId, backend, chunkSteps, totalSteps }),
      });
      await refreshAll();
      toast('Job Sleep-Time encolado para ' + sectorId);
    };

    window.stepSleepJob = async (jobId) => {
      toast('Ejecutando micro-chunk...');
      const res = await api('/v1/training/sleep/jobs/' + encodeURIComponent(jobId) + '/step', {
        method: 'POST',
        body: '{}',
      });
      await refreshAll();
      toast(res.lastMessage || 'Micro-chunk completado');
    };

    window.pauseSleepJob = async (jobId) => {
      await api('/v1/training/sleep/jobs/' + encodeURIComponent(jobId) + '/pause', { method: 'POST', body: '{}' });
      await refreshAll();
      toast('Job pausado en checkpoint');
    };

    window.resumeSleepJob = async (jobId) => {
      await api('/v1/training/sleep/jobs/' + encodeURIComponent(jobId) + '/resume', { method: 'POST', body: '{}' });
      await refreshAll();
      toast('Job reanudado');
    };

    window.generateBundle = async () => {
      const sectorId = document.getElementById('trSector')?.value;
      const rawBackend = document.getElementById('trBackend')?.value || 'mlx-lm';
      const targetBackend = rawBackend === 'dry-run' ? 'mlx-lm' : rawBackend;
      if (!sectorId) { toast('Crea un sector primero'); return; }
      const res = await api('/v1/training/sectors/' + encodeURIComponent(sectorId) + '/bundle', {
        method: 'POST',
        body: JSON.stringify({ targetBackend }),
      });
      document.getElementById('bundleOut').textContent = '✓ Bundle listo: ' + res.scriptFile + ' (' + res.trainCount + ' train / ' + res.valCount + ' val)';
      toast('Bundle ' + targetBackend + ' generado');
    };

    window.checkGraduations = async () => {
      const sectorId = document.getElementById('trSector')?.value;
      if (!sectorId) return;
      const res = await api('/v1/training/sectors/' + encodeURIComponent(sectorId) + '/graduation-candidates', {
        method: 'POST',
        body: JSON.stringify({ minSupport: 3 }),
      });
      document.getElementById('bundleOut').textContent = 'Candidatas Tier 0.5 detectadas: ' + (res.candidates?.length || 0);
    };

    window.saveMcp = async () => {
      const id = document.getElementById('mId').value.trim();
      const transport = document.getElementById('mTrans').value;
      const target = document.getElementById('mTarget').value.trim();
      if (!id || !target) { toast('Completa ID y comando/URL'); return; }
      const parts = target.split(/\\s+/);
      const entry = transport === 'stdio'
        ? { id, transport, command: parts[0], args: parts.slice(1) }
        : { id, transport, endpointUrl: target };
      await api('/v1/mcp/servers', { method: 'POST', body: JSON.stringify(entry) });
      await refreshAll();
      toast('MCP "' + id + '" conectado (lazy)');
    };

    window.discoverMcp = async (id) => {
      const res = await api('/v1/mcp/servers/' + encodeURIComponent(id) + '/discover', { method: 'POST', body: '{}' });
      await refreshAll();
      toast(id + ': ' + (res.tools?.length || 0) + ' herramientas descubiertas');
    };

    window.deleteMcp = async (id) => {
      await api('/v1/mcp/servers/' + encodeURIComponent(id), { method: 'DELETE' });
      await refreshAll();
      toast('MCP "' + id + '" eliminado');
    };

    refreshAll();
    setInterval(() => { if (!document.hidden) refreshAll().catch(() => {}); }, 5000);
  </script>
</body>
</html>`;
}
