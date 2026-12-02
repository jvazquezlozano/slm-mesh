import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getDefaultModelCacheDir } from './runtime/llamaEmbeddedProvider.ts';

export interface DoctorReport {
  nodeVersion: string;
  nodeSqliteFts5: boolean;
  platform: string;
  arch: string;
  cpuCount: number;
  totalRamGb: number;
  freeRamGb: number;
  modelCacheDir: string;
  cachedGgufModels: string[];
  embeddedLlamaInstalled: boolean;
  localServers: Array<{ name: string; url: string; reachable: boolean }>;
}

async function checkSqliteFts5(): Promise<boolean> {
  try {
    const sqlite = await import('node:sqlite');
    const db = new sqlite.DatabaseSync(':memory:');
    db.exec('CREATE VIRTUAL TABLE t USING fts5(content);');
    db.close();
    return true;
  } catch {
    return false;
  }
}

async function probeLocalEndpoint(url: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 800);
  try {
    const res = await fetch(url, { signal: controller.signal });
    return res.ok || res.status === 401;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function runDoctor(options?: { skipNetworkProbes?: boolean }): Promise<DoctorReport> {
  const modelCacheDir = getDefaultModelCacheDir();
  const cachedGgufModels = fs.existsSync(modelCacheDir)
    ? fs.readdirSync(modelCacheDir).filter((f) => f.endsWith('.gguf'))
    : [];

  let embeddedLlamaInstalled = false;
  try {
    await import('node-llama-cpp');
    embeddedLlamaInstalled = true;
  } catch {
    embeddedLlamaInstalled = false;
  }

  const probes = [
    { name: 'JustVugg/colibri', url: 'http://127.0.0.1:8000/v1/models' },
    { name: 'llama-server', url: 'http://127.0.0.1:8080/v1/models' },
    { name: 'Ollama', url: 'http://127.0.0.1:11434/v1/models' },
  ];

  const localServers = options?.skipNetworkProbes
    ? probes.map((p) => ({ ...p, reachable: false }))
    : await Promise.all(
        probes.map(async (p) => ({
          ...p,
          reachable: await probeLocalEndpoint(p.url),
        })),
      );

  return {
    nodeVersion: process.version,
    nodeSqliteFts5: await checkSqliteFts5(),
    platform: os.platform(),
    arch: os.arch(),
    cpuCount: os.cpus().length,
    totalRamGb: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
    freeRamGb: Number((os.freemem() / 1024 ** 3).toFixed(1)),
    modelCacheDir,
    cachedGgufModels,
    embeddedLlamaInstalled,
    localServers,
  };
}
