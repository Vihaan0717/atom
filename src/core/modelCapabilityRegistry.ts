/**
 * Hardware-Aware Model Capability Registry for AEGIS Adaptive Core (Milestone A2)
 */

export interface ModelProfile {
  provider: 'ollama' | 'llamacpp' | 'mock';
  modelId: string;
  parameterFamily?: string;
  quantization?: string;
  contextWindow: number;
  supportsToolCalling: boolean;
  supportsJsonSchema: boolean;
  supportsVision: boolean;
  supportedLanguages: string[];
  capabilities: ('coding' | 'reasoning' | 'summarization' | 'extraction' | 'conversation')[];
  estimatedRamBytes: number;
  tier: 'tier_1_local_slm' | 'tier_2_strong_local';
  verifiedAt?: string;
}

export interface HostResourceProfile {
  os: string;
  cpuName: string;
  cpuCores: number;
  totalRamBytes: number;
  freeRamBytes: number;
  gpuName?: string;
  vramBytes?: number;
  maxSafeModelRamBytes: number;
  maxConcurrentGenerations: number;
}

export type ModelAvailabilityStatus =
  | 'installed_and_ready'
  | 'insufficient_resources'
  | 'missing_capability'
  | 'tier_unavailable'
  | 'disabled';

export class ModelCapabilityRegistry {
  private registeredModels = new Map<string, ModelProfile>();
  private hostProfile: HostResourceProfile;

  constructor(hostProfile?: Partial<HostResourceProfile>) {
    this.hostProfile = {
      os: hostProfile?.os || 'windows',
      cpuName: hostProfile?.cpuName || 'AMD Ryzen 7 4800H',
      cpuCores: hostProfile?.cpuCores || 8,
      totalRamBytes: hostProfile?.totalRamBytes || 16 * 1024 * 1024 * 1024,
      freeRamBytes: hostProfile?.freeRamBytes || 6 * 1024 * 1024 * 1024,
      gpuName: hostProfile?.gpuName || 'AMD Radeon Graphics',
      maxSafeModelRamBytes: hostProfile?.maxSafeModelRamBytes || 5.5 * 1024 * 1024 * 1024,
      maxConcurrentGenerations: 1, // Bounded single generation to protect system stability
    };

    this.registerStandardProfiles();
  }

  public getHostProfile(): HostResourceProfile {
    return { ...this.hostProfile };
  }

  public registerModel(profile: ModelProfile): void {
    this.registeredModels.set(profile.modelId, profile);
  }

  public getModel(modelId: string): ModelProfile | undefined {
    return this.registeredModels.get(modelId);
  }

  public listModels(): ModelProfile[] {
    return Array.from(this.registeredModels.values());
  }

  public evaluateModelAvailability(modelId: string): {
    status: ModelAvailabilityStatus;
    reason: string;
  } {
    const profile = this.registeredModels.get(modelId);
    if (!profile) {
      return {
        status: 'tier_unavailable',
        reason: `Model '${modelId}' is not registered or installed.`,
      };
    }

    if (profile.estimatedRamBytes > this.hostProfile.maxSafeModelRamBytes) {
      return {
        status: 'insufficient_resources',
        reason: `Model requires ${(profile.estimatedRamBytes / (1024 * 1024 * 1024)).toFixed(1)}GB RAM, exceeding safe host limit of ${(this.hostProfile.maxSafeModelRamBytes / (1024 * 1024 * 1024)).toFixed(1)}GB.`,
      };
    }

    return {
      status: 'installed_and_ready',
      reason: `Model '${modelId}' fits host resource envelope.`,
    };
  }

  public findBestCandidate(tier: 'tier_1_local_slm' | 'tier_2_strong_local', requiredCapabilities: string[] = []): ModelProfile | null {
    const candidates = this.listModels().filter((m) => m.tier === tier);
    for (const c of candidates) {
      const evalResult = this.evaluateModelAvailability(c.modelId);
      if (evalResult.status !== 'installed_and_ready') continue;

      const meetsCaps = requiredCapabilities.every((req) =>
        c.capabilities.includes(req as any) ||
        (req === 'tool_calling' && c.supportsToolCalling) ||
        (req === 'json_schema' && c.supportsJsonSchema)
      );

      if (meetsCaps) return c;
    }
    return null;
  }

  private registerStandardProfiles(): void {
    // Tier 1: Primary General SLM candidate - Qwen3 1.7B
    this.registerModel({
      provider: 'ollama',
      modelId: 'qwen3:1.7b',
      parameterFamily: 'qwen3',
      quantization: 'Q4_K_M',
      contextWindow: 32768,
      supportsToolCalling: true,
      supportsJsonSchema: true,
      supportsVision: false,
      supportedLanguages: ['en', 'hi', 'te', 'multilingual'],
      capabilities: ['reasoning', 'coding', 'summarization', 'extraction', 'conversation'],
      estimatedRamBytes: 1.4 * 1024 * 1024 * 1024,
      tier: 'tier_1_local_slm',
    });

    // Tier 1: Coding specialist candidate
    this.registerModel({
      provider: 'ollama',
      modelId: 'qwen2.5-coder:1.5b',
      parameterFamily: 'qwen',
      quantization: 'Q4_K_M',
      contextWindow: 32768,
      supportsToolCalling: true,
      supportsJsonSchema: true,
      supportsVision: false,
      supportedLanguages: ['en', 'hi', 'te', 'zh'],
      capabilities: ['coding', 'extraction', 'summarization', 'conversation'],
      estimatedRamBytes: 1.2 * 1024 * 1024 * 1024,
      tier: 'tier_1_local_slm',
    });

    this.registerModel({
      provider: 'ollama',
      modelId: 'qwen2.5:3b',
      parameterFamily: 'qwen',
      quantization: 'Q4_K_M',
      contextWindow: 32768,
      supportsToolCalling: true,
      supportsJsonSchema: true,
      supportsVision: false,
      supportedLanguages: ['en', 'hi', 'te'],
      capabilities: ['reasoning', 'summarization', 'extraction', 'conversation'],
      estimatedRamBytes: 2.2 * 1024 * 1024 * 1024,
      tier: 'tier_1_local_slm',
    });

    // Tier 2: Stronger local candidates
    this.registerModel({
      provider: 'ollama',
      modelId: 'qwen2.5-coder:7b',
      parameterFamily: 'qwen',
      quantization: 'Q4_K_M',
      contextWindow: 32768,
      supportsToolCalling: true,
      supportsJsonSchema: true,
      supportsVision: false,
      supportedLanguages: ['en', 'zh'],
      capabilities: ['coding', 'reasoning', 'summarization'],
      estimatedRamBytes: 4.8 * 1024 * 1024 * 1024,
      tier: 'tier_2_strong_local',
    });
  }
}
