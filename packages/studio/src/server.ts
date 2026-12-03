import path from 'node:path';
import {
  startProductionServer,
  type RunningProductionServer,
} from '../../core/src/index.ts';
import { renderStudioHtml } from './ui.ts';

export interface StudioServerOptions {
  workspaceDir?: string;
  port?: number;
  host?: string;
  apiKey?: string;
  ttlSweepIntervalMs?: number;
}

export type RunningStudioServer = RunningProductionServer;

/**
 * Zero-hardcode Studio v0.2.0 Control Plane:
 * Thinly mounts `renderStudioHtml()` directly onto `startProductionServer`,
 * persisted cleanly to `<workspaceDir>/mesh.json` + `.slm-mesh/*.sqlite`.
 */
export async function startStudioServer(
  options?: StudioServerOptions,
): Promise<RunningStudioServer> {
  const workspaceDir = path.resolve(
    options?.workspaceDir ?? path.join(process.cwd(), '.slm-mesh-workspace'),
  );
  return startProductionServer({
    workspaceDir,
    port: options?.port ?? 4100,
    host: options?.host ?? '127.0.0.1',
    apiKey: options?.apiKey,
    ttlSweepIntervalMs: options?.ttlSweepIntervalMs ?? 15_000,
    autoResumeJobs: true,
    studioHtmlProvider: renderStudioHtml,
  });
}
