import type { AIProviderAdapter } from './aiAdapter';
import type { LocalModelAdapter } from './localModelAdapter';
import type { AgentId } from './types';

export type ModelTier =
  | 'tier_0_deterministic'
  | 'tier_1_local_slm'
  | 'tier_2_strong_local'
  | 'tier_3_cloud_antigravity'
  | 'tier_4_owner_human';

export interface RoutingDecision {
  selectedTier: ModelTier;
  adapterName: string;
  reason: string;
  requiresOwnerApproval: boolean;
  estimatedCost: string;
}

export interface RoutingContext {
  taskObjective: string;
  agentId: AgentId;
  estimatedComplexity?: 'simple' | 'moderate' | 'complex' | 'critical';
  failureCount?: number;
  unresolvedAmbiguity?: boolean;
  destructiveActionProposed?: boolean;
  financialOrPaymentAction?: boolean;
}

export class ModelRouter {
  constructor(
    private readonly deterministicFallback: AIProviderAdapter,
    private readonly localAdapter?: LocalModelAdapter,
    private readonly cloudAdapter?: AIProviderAdapter,
    private readonly isCloudAllowed: boolean = false,
  ) {}

  async route(ctx: RoutingContext): Promise<RoutingDecision> {
    // Tier 4: Human Owner required for dangerous, financial, or destructive changes
    if (ctx.destructiveActionProposed || ctx.financialOrPaymentAction) {
      return {
        selectedTier: 'tier_4_owner_human',
        adapterName: 'human_gate',
        reason: 'Action involves destructive changes or financial authorization; requires owner sign-off.',
        requiresOwnerApproval: true,
        estimatedCost: '₹0',
      };
    }

    // Tier 0: Purely deterministic tasks (formatting, schema checks, testing)
    const lowerObj = ctx.taskObjective.toLowerCase();
    if (
      lowerObj.includes('format') ||
      lowerObj.includes('lint') ||
      lowerObj.includes('typecheck') ||
      lowerObj.includes('verify test')
    ) {
      return {
        selectedTier: 'tier_0_deterministic',
        adapterName: this.deterministicFallback.name,
        reason: 'Task is solvable via deterministic software tools without language model inference.',
        requiresOwnerApproval: false,
        estimatedCost: '₹0',
      };
    }

    // Check if local SLM is available for Tier 1
    let localHealth = false;
    if (this.localAdapter) {
      const h = await this.localAdapter.healthCheck().catch(() => ({ ok: false }));
      localHealth = h.ok;
    }

    // Repeated failures (> 2) or high complexity escalate beyond Tier 1
    const repeatFailures = (ctx.failureCount ?? 0) >= 2;
    const isComplex = ctx.estimatedComplexity === 'complex' || ctx.estimatedComplexity === 'critical';

    if ((repeatFailures || isComplex) && !ctx.unresolvedAmbiguity) {
      if (this.isCloudAllowed && this.cloudAdapter) {
        return {
          selectedTier: 'tier_3_cloud_antigravity',
          adapterName: this.cloudAdapter.name,
          reason: 'Task complexity or repeat failure exceeded local capability; routing to approved cloud tier.',
          requiresOwnerApproval: false,
          estimatedCost: 'Within free-tier daily quota',
        };
      }

      return {
        selectedTier: 'tier_4_owner_human',
        adapterName: 'escalation_manager',
        reason: 'Task exceeded local capability and cloud tier is disabled; handoff required.',
        requiresOwnerApproval: true,
        estimatedCost: '₹0',
      };
    }

    // Tier 1: Routine task, use local model if healthy, otherwise deterministic fallback
    if (localHealth && this.localAdapter) {
      return {
        selectedTier: 'tier_1_local_slm',
        adapterName: this.localAdapter.name,
        reason: 'Routine planning/tool selection routed to local compact model.',
        requiresOwnerApproval: false,
        estimatedCost: '₹0 (Local Compute)',
      };
    }

    return {
      selectedTier: 'tier_0_deterministic',
      adapterName: this.deterministicFallback.name,
      reason: 'Local model unavailable; routed safely to deterministic fallback adapter.',
      requiresOwnerApproval: false,
      estimatedCost: '₹0',
    };
  }

  getAdapterForTier(tier: ModelTier): AIProviderAdapter {
    switch (tier) {
      case 'tier_1_local_slm':
        return this.localAdapter ?? this.deterministicFallback;
      case 'tier_3_cloud_antigravity':
        return this.cloudAdapter ?? this.deterministicFallback;
      case 'tier_0_deterministic':
      default:
        return this.deterministicFallback;
    }
  }
}
