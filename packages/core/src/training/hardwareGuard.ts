import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';

export type SleepTrainingPolicy = 'sleep-time-sliced' | 'background-throttled' | 'manual';

export interface HardwareTrainingProfile {
  platform: NodeJS.Platform;
  arch: string;
  cpuCount: number;
  totalRamGb: number;
  freeRamGb: number;
  onAcPower: boolean;
  osIdleSeconds: number;
  recommendedPolicy: SleepTrainingPolicy;
  recommendedBackend: 'mlx-lm' | 'unsloth-cuda' | 'openvino-int4';
  safeChunkSteps: number;
  safeNumLayers: number;
  safeMaxSeqLength: number;
  gradCheckpointRequired: boolean;
  mlxLmInstalled: boolean;
  unslothInstalled: boolean;
  ramBudgetNote: string;
}

let cachedPythonBackends: { checkedAt: number; mlx: boolean; unsloth: boolean } | null = null;

function probePythonModule(modName: string): boolean {
  try {
    execFileSync('python3', ['-c', `import ${modName}`], {
      stdio: 'ignore',
      timeout: 2000,
    });
    return true;
  } catch {
    return false;
  }
}

function getPythonBackends(): { mlx: boolean; unsloth: boolean } {
  if (cachedPythonBackends && Date.now() - cachedPythonBackends.checkedAt < 60_000) {
    return { mlx: cachedPythonBackends.mlx, unsloth: cachedPythonBackends.unsloth };
  }
  const mlx = process.platform === 'darwin' && process.arch === 'arm64' ? probePythonModule('mlx_lm') : false;
  const unsloth = probePythonModule('unsloth');
  cachedPythonBackends = { checkedAt: Date.now(), mlx, unsloth };
  return { mlx, unsloth };
}

/** Checks whether the host is plugged into AC power (macOS `pmset` / Linux `/sys/class/power_supply`). */
export function probeAcPower(): boolean {
  try {
    if (process.platform === 'darwin') {
      const out = execFileSync('pmset', ['-g', 'batt'], { encoding: 'utf8', timeout: 1000 });
      if (/Battery Power/i.test(out)) return false;
      return true;
    }
    if (process.platform === 'linux') {
      const psDir = '/sys/class/power_supply';
      if (fs.existsSync(psDir)) {
        for (const entry of fs.readdirSync(psDir)) {
          if (/^(AC|ADP|ACAD)/i.test(entry)) {
            const val = fs.readFileSync(`${psDir}/${entry}/online`, 'utf8').trim();
            return val === '1';
          }
        }
      }
    }
  } catch {
    // Desktop or container without battery -> assume AC power
  }
  return true;
}

/** Reads OS human-input idle time in seconds (macOS `ioreg IOHIDSystem`). Returns 0 if unavailable. */
export function probeOsIdleSeconds(): number {
  try {
    if (process.platform === 'darwin') {
      const out = execFileSync('ioreg', ['-c', 'IOHIDSystem'], { encoding: 'utf8', timeout: 1200 });
      const m = out.match(/"HIDIdleTime"\s*=\s*(\d+)/);
      if (m) return Math.floor(Number(m[1]) / 1e9);
    }
  } catch {
    // Fallback to chat-idle tracking only
  }
  return 0;
}

/**
 * Inspects real hardware RAM, power, and OS idle state to select a safe on-device LoRA policy:
 * - `<= 10 GB RAM` (e.g. Apple M2 8 GB): `sleep-time-sliced` (preempts on chat, grad-checkpoint, 8 layers)
 * - `> 10 GB RAM` (16–24+ GB Mac / RTX 3090 / 5070 Ti): `background-throttled` (`nice -n 19`, 16 layers)
 */
export function inspectHardwareTrainingProfile(options?: {
  skipSubprocessProbes?: boolean;
}): HardwareTrainingProfile {
  const totalRamGb = Number((os.totalmem() / 1024 ** 3).toFixed(1));
  const freeRamGb = Number((os.freemem() / 1024 ** 3).toFixed(1));
  const constrained = totalRamGb <= 10.5;
  const isAppleSilicon = process.platform === 'darwin' && process.arch === 'arm64';

  const onAcPower = options?.skipSubprocessProbes ? true : probeAcPower();
  const osIdleSeconds = options?.skipSubprocessProbes ? 0 : probeOsIdleSeconds();
  const py = options?.skipSubprocessProbes ? { mlx: false, unsloth: false } : getPythonBackends();

  const recommendedBackend: HardwareTrainingProfile['recommendedBackend'] = isAppleSilicon
    ? 'mlx-lm'
    : py.unsloth
      ? 'unsloth-cuda'
      : 'openvino-int4';

  return {
    platform: process.platform,
    arch: process.arch,
    cpuCount: os.cpus().length,
    totalRamGb,
    freeRamGb,
    onAcPower,
    osIdleSeconds,
    recommendedPolicy: constrained ? 'sleep-time-sliced' : 'background-throttled',
    recommendedBackend,
    safeChunkSteps: constrained ? 15 : 25,
    safeNumLayers: constrained ? 8 : 16,
    safeMaxSeqLength: constrained ? 512 : 1024,
    gradCheckpointRequired: constrained,
    mlxLmInstalled: py.mlx,
    unslothInstalled: py.unsloth,
    ramBudgetNote: constrained
      ? `${totalRamGb} GB RAM detectada -> Modo Sleep-Time (iPhone): entrena en micro-chunks de 15 pasos con --grad-checkpoint cuando no chateas y pausa al instante si regresas.`
      : `${totalRamGb} GB RAM detectada -> Modo Segundo Plano Suave: puede entrenar micro-chunks con nice -n 19 en paralelo sin pausar inferencia.`,
  };
}
