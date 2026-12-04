import fs from 'node:fs';
import path from 'node:path';
import {
  EmbeddedLlamaProvider,
  MockSlmProvider,
  OpenAICompatProvider,
  type InferenceProvider,
} from '../runtime/index.ts';
import {
  AsyncIngestionQueue,
  DeterministicHashEmbedder,
  OnnxInt8Embedder,
  SqliteHybridKb,
  type EmbeddingProvider,
} from '../kb/index.ts';
import {
  CognitiveLoadBalancer,
  SqliteTraceStore,
  proposeMeshArchitecture,
  type ArchitectProposal,
  type MicroAgentPack,
  type PipelineRunResult,
  type Tier0Rule,
} from '../mesh/index.ts';
import {
  GuardedMcpGateway,
  LazyStdioMcpClient,
  StreamableHttpMcpClient,
} from '../mcp/index.ts';
import { InHouseTrainingLab, SleepTimeTrainer } from '../training/index.ts';
import type {
  KbWorkspaceConfig,
  McpServerConfigEntry,
  PipelineConfig,
  ProviderEndpointConfig,
  SerializableSectorConfig,
  WorkspaceConfig,
} from './types.ts';

export function createBlankWorkspaceConfig(name = 'slm-mesh-workspace'): WorkspaceConfig {
  return {
    version: 2,
    name,
    description: 'Zero-hardcode local sovereign micro-agent workspace',
    runtime: {
      tier1: {
        mode: 'mock',
        model: 'slm-3b-local',
        temperature: 0.1,
        maxTokens: 384,
        assumedLocalWatts: 22,
      },
      tier2: {
        mode: 'mock',
        model: 'orchestrator-14b-local',
        temperature: 0.1,
        maxTokens: 512,
        assumedLocalWatts: 38,
      },
    },
    kb: {
      embedder: 'hash-ngram',
      onnxModelId: 'Xenova/multilingual-e5-small',
      maxChars: 650,
      overlapChars: 100,
      lexicalWeight: 1.0,
      vectorWeight: 1.0,
      rrfK: 60,
    },
    sectors: [],
    pipelines: [],
    mcpServers: [],
    security: {
      airGapped: true,
      redactSecretsInLogs: true,
      maxHops: 6,
      allowPrivateNetwork: false,
    },
  };
}

function buildProviderFromConfig(cfg: ProviderEndpointConfig): InferenceProvider {
  if (cfg.mode === 'embedded-llama') {
    return new EmbeddedLlamaProvider({
      modelPath: cfg.modelPath ?? cfg.model,
      contextSize: cfg.contextSize,
      gpuLayers: cfg.gpuLayers,
      assumedLocalWatts: cfg.assumedLocalWatts,
    });
  }
  if (cfg.mode === 'openai-compat') {
    return new OpenAICompatProvider({
      baseUrl: cfg.baseUrl ?? 'http://127.0.0.1:8000',
      model: cfg.model,
      apiKey: cfg.apiKey,
      assumedLocalWatts: cfg.assumedLocalWatts,
    });
  }
  return new MockSlmProvider({ model: cfg.model, chunkDelayMs: 2 });
}

function buildEmbedderFromConfig(cfg: KbWorkspaceConfig): EmbeddingProvider {
  if (cfg.embedder === 'onnx-int8') {
    return new OnnxInt8Embedder({ modelId: cfg.onnxModelId });
  }
  return new DeterministicHashEmbedder();
}

function hydrateSector(cfg: SerializableSectorConfig): MicroAgentPack {
  const tier0Rules: Tier0Rule[] = (cfg.tier0Rules ?? []).map((r) => {
    const regex = new RegExp(r.pattern, r.flags ?? 'i');
    return {
      id: r.id,
      description: r.description,
      evaluate: (input) =>
        regex.test(input.text)
          ? {
              matched: true,
              output: r.output,
              reason: `Tier 0 rule "${r.id}" matched deterministically (0 LLM tokens)`,
            }
          : { matched: false },
    };
  });

  return {
    id: cfg.id,
    role: cfg.role,
    systemPrompt: cfg.systemPrompt,
    triggers: cfg.triggers,
    tier0Rules,
    tier05Patterns: cfg.tier05Patterns,
    symbolicRules: cfg.symbolicRules,
    kbSourcePrefix: cfg.kbSourcePrefix,
    kbTopK: cfg.kbTopK,
    examples: cfg.examples,
    responseMode: cfg.responseMode ?? 'json',
    inputFormatHint: cfg.inputFormatHint,
    exportFormat: cfg.exportFormat ?? 'none',
    outputSchema: cfg.outputSchema,
    allowedTools: cfg.allowedTools,
    loraPath: cfg.loraPath,
    kvSnapshotPath: cfg.kvSnapshotPath,
    confidenceThreshold: cfg.confidenceThreshold,
    warmTtlMs: cfg.warmTtlMs,
    coldTtlMs: cfg.coldTtlMs,
  };
}

function interpolateTemplate(template: string, state: Record<string, unknown>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, keyPath: string) => {
    const parts = keyPath.split('.');
    let cur: unknown = state;
    for (const p of parts) {
      if (cur && typeof cur === 'object' && p in (cur as Record<string, unknown>)) {
        cur = (cur as Record<string, unknown>)[p];
      } else {
        return '';
      }
    }
    return typeof cur === 'string' ? cur : JSON.stringify(cur);
  });
}

/**
 * Persistent, zero-hardcode Workspace Engine ("PocketBase for Local Sovereign Micro-Agents").
 * Owns `<dir>/mesh.json`, `<dir>/.slm-mesh/kb.sqlite`, `<dir>/.slm-mesh/traces.sqlite`,
 * live `CognitiveLoadBalancer`, `AsyncIngestionQueue`, and `GuardedMcpGateway`.
 */
export class WorkspaceManager {
  readonly rootDir: string;
  readonly configPath: string;
  readonly stateDir: string;
  readonly kbDbPath: string;
  readonly tracesDbPath: string;

  private config: WorkspaceConfig;
  kb: SqliteHybridKb;
  ingestionQueue: AsyncIngestionQueue;
  traceStore: SqliteTraceStore;
  trainingLab: InHouseTrainingLab;
  sleepTrainer: SleepTimeTrainer;
  loadBalancer: CognitiveLoadBalancer;
  mcpGateway: GuardedMcpGateway;

  private constructor(rootDir: string, config: WorkspaceConfig) {
    this.rootDir = path.resolve(rootDir);
    this.configPath = path.join(this.rootDir, 'mesh.json');
    this.stateDir = path.join(this.rootDir, '.slm-mesh');
    this.kbDbPath = path.join(this.stateDir, 'kb.sqlite');
    this.tracesDbPath = path.join(this.stateDir, 'traces.sqlite');

    fs.mkdirSync(path.join(this.rootDir, 'kb'), { recursive: true });
    fs.mkdirSync(path.join(this.stateDir, 'kv-cache'), { recursive: true });
    fs.mkdirSync(path.join(this.stateDir, 'loras'), { recursive: true });
    fs.mkdirSync(path.join(this.stateDir, 'training'), { recursive: true });

    this.config = config;
    this.kb = new SqliteHybridKb({
      dbPath: this.kbDbPath,
      embedder: buildEmbedderFromConfig(config.kb),
    });
    this.ingestionQueue = new AsyncIngestionQueue(this.kb, {
      chunkOptions: {
        maxChars: config.kb.maxChars,
        overlapChars: config.kb.overlapChars,
      },
      checkpointDbPath: path.join(this.stateDir, 'ingestion.sqlite'),
    });
    this.traceStore = new SqliteTraceStore(this.tracesDbPath);
    this.trainingLab = new InHouseTrainingLab({
      trainingRootDir: path.join(this.stateDir, 'training'),
      traceStore: this.traceStore,
      kb: this.kb,
    });
    this.sleepTrainer = new SleepTimeTrainer({
      checkpointDbPath: path.join(this.stateDir, 'sleep-training.sqlite'),
      lorasDir: path.join(this.stateDir, 'loras'),
      trainingLab: this.trainingLab,
      onPromoteLora: (sectorId, loraPath) => {
        const existing = this.config.sectors.find((s) => s.id === sectorId);
        if (existing) {
          this.upsertSector({ ...existing, loraPath });
        }
      },
    });
    this.mcpGateway = new GuardedMcpGateway();
    this.loadBalancer = this.createLoadBalancer();
    this.hydrateMcpServers();
  }

  static open(rootDir: string, initialConfig?: WorkspaceConfig): WorkspaceManager {
    const resolved = path.resolve(rootDir);
    const cfgPath = path.join(resolved, 'mesh.json');
    let config: WorkspaceConfig;

    if (fs.existsSync(cfgPath)) {
      const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as WorkspaceConfig;
      if (raw.version !== 2) {
        throw new Error(`Unsupported mesh.json version "${String((raw as { version?: unknown }).version)}" (expected 2)`);
      }
      config = raw;
    } else {
      fs.mkdirSync(resolved, { recursive: true });
      config = initialConfig ?? createBlankWorkspaceConfig(path.basename(resolved) || 'slm-mesh');
      const mgr = new WorkspaceManager(resolved, config);
      mgr.saveConfig();
      return mgr;
    }

    return new WorkspaceManager(resolved, config);
  }

  private createLoadBalancer(): CognitiveLoadBalancer {
    const lb = new CognitiveLoadBalancer({
      tier1Provider: buildProviderFromConfig(this.config.runtime.tier1),
      tier2Provider: this.config.runtime.tier2
        ? buildProviderFromConfig(this.config.runtime.tier2)
        : undefined,
      kb: this.kb,
      traceStore: this.traceStore,
      maxHops: this.config.security.maxHops,
    });
    for (const sector of this.config.sectors) {
      lb.registerSector(hydrateSector(sector));
    }
    return lb;
  }

  private hydrateMcpServers(): void {
    for (const srv of this.config.mcpServers) {
      if (srv.transport === 'stdio' && srv.command) {
        this.mcpGateway.registerServer(
          new LazyStdioMcpClient({
            serverId: srv.id,
            command: srv.command,
            args: srv.args ?? [],
            cwd: this.rootDir,
            burstTtlMs: srv.burstTtlMs ?? 90_000,
          }),
        );
      } else if (srv.transport === 'http' && srv.endpointUrl) {
        this.mcpGateway.registerServer(
          new StreamableHttpMcpClient({
            serverId: srv.id,
            endpointUrl: srv.endpointUrl,
            headers: srv.headers,
            burstTtlMs: srv.burstTtlMs ?? 90_000,
          }),
        );
      }
    }
  }

  getConfig(): WorkspaceConfig {
    return structuredClone(this.config);
  }

  /** Atomic write (`mesh.json.tmp` -> `renameSync`) prevents corrupting workspace config on crash. */
  saveConfig(): void {
    const tmpPath = `${this.configPath}.tmp`;
    fs.writeFileSync(tmpPath, `${JSON.stringify(this.config, null, 2)}\n`, 'utf8');
    fs.renameSync(tmpPath, this.configPath);
  }

  upsertSector(sector: SerializableSectorConfig): WorkspaceConfig {
    const id = sector.id.trim();
    if (!/^[a-z0-9][a-z0-9_-]{0,48}$/i.test(id)) {
      throw new Error(`Invalid sector id "${sector.id}" (use letters, numbers, - or _)`);
    }
    const idx = this.config.sectors.findIndex((s) => s.id === id);
    const clean = { ...sector, id };
    if (idx >= 0) this.config.sectors[idx] = clean;
    else this.config.sectors.push(clean);

    this.loadBalancer.registerSector(hydrateSector(clean));
    this.saveConfig();
    return this.getConfig();
  }

  deleteSector(sectorId: string): boolean {
    const before = this.config.sectors.length;
    this.config.sectors = this.config.sectors.filter((s) => s.id !== sectorId);
    if (this.config.sectors.length === before) return false;
    this.loadBalancer = this.createLoadBalancer();
    this.saveConfig();
    return true;
  }

  upsertPipeline(pipeline: PipelineConfig): WorkspaceConfig {
    const idx = this.config.pipelines.findIndex((p) => p.id === pipeline.id);
    if (idx >= 0) this.config.pipelines[idx] = pipeline;
    else this.config.pipelines.push(pipeline);
    this.saveConfig();
    return this.getConfig();
  }

  deletePipeline(pipelineId: string): boolean {
    const before = this.config.pipelines.length;
    this.config.pipelines = this.config.pipelines.filter((p) => p.id !== pipelineId);
    if (this.config.pipelines.length === before) return false;
    this.saveConfig();
    return true;
  }

  async runConfiguredPipeline(
    pipelineId: string,
    initialState: Record<string, unknown>,
  ): Promise<PipelineRunResult> {
    const def = this.config.pipelines.find((p) => p.id === pipelineId);
    if (!def) throw new Error(`Pipeline "${pipelineId}" not found in mesh.json`);

    return this.loadBalancer.runPipeline(
      def.steps.map((s) => ({
        sectorId: s.sectorId,
        saveAs: s.saveAs,
        buildInput: (state) => ({ text: interpolateTemplate(s.inputTemplate, state) }),
      })),
      initialState,
    );
  }

  async upsertMcpServer(entry: McpServerConfigEntry): Promise<WorkspaceConfig> {
    const idx = this.config.mcpServers.findIndex((m) => m.id === entry.id);
    if (idx >= 0) this.config.mcpServers[idx] = entry;
    else this.config.mcpServers.push(entry);
    await this.mcpGateway.closeAll();
    this.mcpGateway = new GuardedMcpGateway();
    this.hydrateMcpServers();
    this.saveConfig();
    return this.getConfig();
  }

  async deleteMcpServer(serverId: string): Promise<boolean> {
    const before = this.config.mcpServers.length;
    this.config.mcpServers = this.config.mcpServers.filter((m) => m.id !== serverId);
    if (this.config.mcpServers.length === before) return false;
    await this.mcpGateway.closeAll();
    this.mcpGateway = new GuardedMcpGateway();
    this.hydrateMcpServers();
    this.saveConfig();
    return true;
  }

  updateRuntime(runtime: WorkspaceConfig['runtime']): WorkspaceConfig {
    this.config.runtime = runtime;
    this.loadBalancer = this.createLoadBalancer();
    this.saveConfig();
    return this.getConfig();
  }

  updateKbConfig(partial: Partial<KbWorkspaceConfig>): WorkspaceConfig {
    this.config.kb = { ...this.config.kb, ...partial };
    this.ingestionQueue.close();
    this.ingestionQueue = new AsyncIngestionQueue(this.kb, {
      chunkOptions: {
        maxChars: this.config.kb.maxChars,
        overlapChars: this.config.kb.overlapChars,
      },
      checkpointDbPath: path.join(this.stateDir, 'ingestion.sqlite'),
    });
    this.saveConfig();
    return this.getConfig();
  }

  /**
   * Local Meta-Architect: designs specialized micro-agents grounded in the live KB inventory
   * and connected MCP servers with per-agent I/O contracts & least-privilege RBAC.
   */
  async proposeArchitecture(goal: string): Promise<ArchitectProposal> {
    const rt = this.config.runtime;
    const chosenCfg =
      rt.tier2 && rt.tier2.mode !== 'mock'
        ? rt.tier2
        : rt.tier1;
    const provider = buildProviderFromConfig(chosenCfg);
    return proposeMeshArchitecture({
      goal,
      provider,
      kbInventory: this.kb.inventory(),
      mcpServers: this.mcpGateway.listServerStatuses(),
    });
  }

  /**
   * Registers an approved batch of architect-designed sectors atomically into `mesh.json`.
   */
  applyProposedSectors(sectors: SerializableSectorConfig[]): WorkspaceConfig {
    for (const sector of sectors) {
      this.upsertSector(sector);
    }
    return this.getConfig();
  }

  /**
   * Loads an external starter blueprint (e.g. from `templates/marketing.json`) ONLY when
   * explicitly requested by the user.
   */
  async applyTemplateConfig(template: WorkspaceConfig): Promise<WorkspaceConfig> {
    this.config = {
      ...structuredClone(template),
      version: 2,
      name: this.config.name,
    };
    this.loadBalancer = this.createLoadBalancer();
    await this.mcpGateway.closeAll();
    this.mcpGateway = new GuardedMcpGateway();
    this.hydrateMcpServers();
    this.saveConfig();
    return this.getConfig();
  }

  async close(): Promise<void> {
    await this.mcpGateway.closeAll();
    this.sleepTrainer.close();
    this.ingestionQueue.close();
    this.kb.close();
    this.traceStore.close();
  }
}
