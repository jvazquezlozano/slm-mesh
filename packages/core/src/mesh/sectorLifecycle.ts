import type { MicroAgentPack, SectorRuntimeState, SectorSleepState } from './types.ts';

export interface SectorWakeEvent {
  sectorId: string;
  previousState: SectorSleepState;
  newState: SectorSleepState;
  wakeLatencyMs: number;
  kvSnapshotRestored: boolean;
  loraLoaded: boolean;
}

export interface LifecycleSweepReport {
  cooledToWarmSleep: string[];
  cooledToDeepCold: string[];
  hotCount: number;
  warmSleepCount: number;
  deepColdCount: number;
}

/**
 * Manages the 3-State Scale-to-Zero Sector Lifecycle:
 * - deep-cold:  0 W, 0 MB active RAM (dormant on disk)
 * - warm-sleep: 0 active contexts/MCP handles, shared GGUF in OS mmap page cache
 * - hot:        active context + restored KV prefix snapshot + optional LoRA overlay
 */
export class SectorLifecycleManager {
  private readonly packs = new Map<string, MicroAgentPack>();
  private readonly states = new Map<string, SectorRuntimeState>();

  register(pack: MicroAgentPack): void {
    this.packs.set(pack.id, pack);
    this.states.set(pack.id, {
      id: pack.id,
      state: 'deep-cold',
      lastUsedAt: null,
      wakeCount: 0,
      lastWakeMs: 0,
      kvSnapshotRestored: false,
      loraLoaded: false,
      estimatedRamMb: 0,
    });
  }

  getPack(sectorId: string): MicroAgentPack | undefined {
    return this.packs.get(sectorId);
  }

  listPacks(): MicroAgentPack[] {
    return [...this.packs.values()];
  }

  getState(sectorId: string): SectorRuntimeState | undefined {
    const st = this.states.get(sectorId);
    return st ? { ...st } : undefined;
  }

  wake(sectorId: string, now = Date.now()): SectorWakeEvent {
    const pack = this.packs.get(sectorId);
    const st = this.states.get(sectorId);
    if (!pack || !st) {
      throw new Error(`Unknown micro-agent sector "${sectorId}"`);
    }

    const t0 = performance.now();
    const previousState = st.state;
    const kvSnapshotRestored = Boolean(pack.kvSnapshotPath) || Boolean(pack.examples && pack.examples.length > 0);
    const loraLoaded = Boolean(pack.loraPath);

    st.state = 'hot';
    st.lastUsedAt = now;
    if (previousState !== 'hot') {
      st.wakeCount += 1;
    }
    st.kvSnapshotRestored = kvSnapshotRestored;
    st.loraLoaded = loraLoaded;
    // Active overlay RAM: prompt/context (~18 MB) + optional LoRA (~25 MB) + KV prefix (~16 MB)
    st.estimatedRamMb = 18 + (loraLoaded ? 25 : 0) + (kvSnapshotRestored ? 16 : 0);
    st.lastWakeMs = Number((performance.now() - t0).toFixed(3));

    return {
      sectorId,
      previousState,
      newState: 'hot',
      wakeLatencyMs: st.lastWakeMs,
      kvSnapshotRestored,
      loraLoaded,
    };
  }

  sleep(sectorId: string, target: 'warm-sleep' | 'deep-cold'): void {
    const st = this.states.get(sectorId);
    if (!st) return;
    st.state = target;
    if (target === 'warm-sleep') {
      st.loraLoaded = false;
      st.kvSnapshotRestored = false;
      st.estimatedRamMb = 0; // Active context released; shared base stays in OS mmap page cache
    } else {
      st.loraLoaded = false;
      st.kvSnapshotRestored = false;
      st.estimatedRamMb = 0;
    }
  }

  sweep(now = Date.now()): LifecycleSweepReport {
    const cooledToWarmSleep: string[] = [];
    const cooledToDeepCold: string[] = [];

    for (const [id, st] of this.states.entries()) {
      const pack = this.packs.get(id)!;
      if (st.lastUsedAt === null || st.state === 'deep-cold') continue;

      const idleMs = Math.max(0, now - st.lastUsedAt);
      const warmTtl = pack.warmTtlMs ?? 60_000;
      const coldTtl = pack.coldTtlMs ?? 900_000;

      if (idleMs >= coldTtl) {
        this.sleep(id, 'deep-cold');
        cooledToDeepCold.push(id);
      } else if (st.state === 'hot' && idleMs >= warmTtl) {
        this.sleep(id, 'warm-sleep');
        cooledToWarmSleep.push(id);
      }
    }

    let hotCount = 0;
    let warmSleepCount = 0;
    let deepColdCount = 0;
    for (const st of this.states.values()) {
      if (st.state === 'hot') hotCount++;
      else if (st.state === 'warm-sleep') warmSleepCount++;
      else deepColdCount++;
    }

    return {
      cooledToWarmSleep,
      cooledToDeepCold,
      hotCount,
      warmSleepCount,
      deepColdCount,
    };
  }

  snapshot(): SectorRuntimeState[] {
    return [...this.states.values()].map((s) => ({ ...s }));
  }
}
