import path from 'node:path';

export interface ServiceManifestOptions {
  platform: 'systemd' | 'launchd';
  workspaceDir: string;
  host?: string;
  port?: number;
  nodePath?: string;
  cliPath: string;
  serviceName?: string;
}

export interface GeneratedServiceManifest {
  platform: 'systemd' | 'launchd';
  filename: string;
  content: string;
  installHint: string;
}

/**
 * Generates hardened OS daemon files (`systemd` for Linux / Raspberry Pi / On-Prem servers,
 * `launchd` for macOS) so `slm-mesh serve --headless` runs continuously and auto-resumes
 * SQLite-checkpointed KB ingestion jobs after any reboot or power outage.
 */
export function generateServiceManifest(options: ServiceManifestOptions): GeneratedServiceManifest {
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 4100;
  const nodePath = options.nodePath ?? process.execPath;
  const wsDir = path.resolve(options.workspaceDir);
  const cliPath = path.resolve(options.cliPath);
  const name = options.serviceName ?? 'slm-mesh';

  if (options.platform === 'systemd') {
    const filename = `${name}.service`;
    const content = `[Unit]
Description=slm-mesh Sovereign Local Micro-Agent & Hybrid KB Runtime
After=network-online.target

[Service]
Type=simple
WorkingDirectory=${wsDir}
ExecStart=${nodePath} ${cliPath} serve --workspace ${wsDir} --host ${host} --port ${port} --headless
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ReadWritePaths=${wsDir}

[Install]
WantedBy=default.target
`;
    return {
      platform: 'systemd',
      filename,
      content,
      installHint: `mkdir -p ~/.config/systemd/user && cp ${filename} ~/.config/systemd/user/ && systemctl --user daemon-reload && systemctl --user enable --now ${filename}`,
    };
  }

  const label = `io.slmmesh.${name}`;
  const filename = `${label}.plist`;
  const content = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${label}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${nodePath}</string>
    <string>${cliPath}</string>
    <string>serve</string>
    <string>--workspace</string>
    <string>${wsDir}</string>
    <string>--host</string>
    <string>${host}</string>
    <string>--port</string>
    <string>${port}</string>
    <string>--headless</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${wsDir}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${path.join(wsDir, '.slm-mesh', 'daemon.out.log')}</string>
  <key>StandardErrorPath</key>
  <string>${path.join(wsDir, '.slm-mesh', 'daemon.err.log')}</string>
</dict>
</plist>
`;
  return {
    platform: 'launchd',
    filename,
    content,
    installHint: `cp ${filename} ~/Library/LaunchAgents/ && launchctl load -w ~/Library/LaunchAgents/${filename}`,
  };
}
