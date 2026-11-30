/**
 * Adaptive Model Router for AEGIS 3.0 (Milestone A2)
 * 
 * Hardware-Aware, Least-Expensive Multi-Tier Routing:
 * Tier 0 — Deterministic (code, validators, calculations, tools)
 * Tier 1 — Small Local Model (SLM for fast extraction, summarization, routine tasks)
 * Tier 2 — Stronger Local Model (deep reasoning, multi-turn coding when hardware permits)
 * Tier 3 — Approved External Intelligence (cloud adapter or Antigravity handoff, disabled by default)
 * Tier 4 — Human Owner (financial, destructive, privilege escalation, irreversible decisions)
 */

import type { AIProviderAdapter } from './aiAdapter';
import type { AgentId } from './types';
import { ModelCapabilityRegistry, type ModelProfile } from './modelCapabilityRegistry';
import type { LocalModelProviderAdapter } from './localModelGateway';

export type ModelTier =
  | 'tier_0_deterministic'
  | 'tier_1_local_slm'
  | 'tier_2_strong_local'
  | 'tier_3_cloud_antigravity'
  | 'tier_4_owner_human';

export interface TierEvaluationRecord {
  tier: ModelTier;
  evaluated: boolean;
  available: boolean;
  rejectReason?: string;
}

export interface RoutingDecision {
  selectedTier: ModelTier;
  adapterName: string;
  modelId?: string;
  reason: string;
  requiresOwnerApproval: boolean;
  estimatedCost: string;
  fallbackPath?: ModelTier;
  candidateTiersEvaluated: TierEvaluationRecord[];
}

export interface RoutingContext {
  taskObjective: string;
  agentId: AgentId;
  estimatedComplexity?: 'simple' | 'moderate' | 'complex' | 'critical';
  requiredCapabilities?: ('coding' | 'reasoning' | 'tool_calling' | 'json_schema' | 'vision')[];
  failureCount?: number;
  unresolvedAmbiguity?: boolean;
  destructiveActionProposed?: boolean;
  financialOrPaymentAction?: boolean;
}

export class ModelRouter {
  private registry: ModelCapabilityRegistry;

  constructor(
    private readonly deterministicFallback: AIProviderAdapter,
    private readonly localAdapter?: LocalModelProviderAdapter,
    private readonly cloudAdapter?: AIProviderAdapter,
    private readonly isCloudAllowed: boolean = false,
    registry?: ModelCapabilityRegistry
  ) {
    this.registry = registry || new ModelCapabilityRegistry();
  }

  async route(ctx: RoutingContext): Promise<RoutingDecision> {
    const candidatesEvaluated: TierEvaluationRecord[] = [];

    // Tier 4: Human Owner required for dangerous, financial, or destructive changes
    if (ctx.destructiveActionProposed || ctx.financialOrPaymentAction) {
      return {
        selectedTier: 'tier_4_owner_human',
        adapterName: 'human_gate',
        reason: 'Action involves destructive changes or financial authorization; requires owner sign-off.',
        requiresOwnerApproval: true,
        estimatedCost: '₹0',
        candidateTiersEvaluated: [
          { tier: 'tier_4_owner_human', evaluated: true, available: true },
        ],
      };
    }

    // Tier 0: Purely deterministic tasks (formatting, schema checks, testing, linting)
    const lowerObj = ctx.taskObjective.toLowerCase();
    const isDeterministicCandidate =
      lowerObj.includes('format') ||
      lowerObj.includes('lint') ||
      lowerObj.includes('typecheck') ||
      lowerObj.includes('verify test') ||
      lowerObj.includes('calculate') ||
      lowerObj.includes('schema check');

    candidatesEvaluated.push({
      tier: 'tier_0_deterministic',
      evaluated: true,
      available: true,
      rejectReason: isDeterministicCandidate ? undefined : 'Task requires semantic reasoning beyond deterministic rules.',
    });

    if (isDeterministicCandidate) {
      return {
        selectedTier: 'tier_0_deterministic',
        adapterName: this.deterministicFallback.name,
        reason: 'Task is solvable via deterministic software tools without language model inference.',
        requiresOwnerApproval: false,
        estimatedCost: '₹0',
        candidateTiersEvaluated: candidatesEvaluated,
      };
    }

    // Probe local provider health
    let localHealth = false;
    let installedModels: string[] = [];
    if (this.localAdapter) {
      try {
        const h = await this.localAdapter.healthCheck();
        localHealth = h.ok;
        if (localHealth) {
          installedModels = await this.localAdapter.listInstalledModels().catch(() => []);
        }
      } catch {
        localHealth = false;
      }
    }

    const isComplex = ctx.estimatedComplexity === 'complex' || ctx.estimatedComplexity === 'critical';
    const repeatFailures = (ctx.failureCount ?? 0) >= 2;
    const needsCoding = ctx.requiredCapabilities?.includes('coding');

    // Evaluate Tier 2 (Stronger Local Model) if task is complex or coding-heavy
    if (isComplex || needsCoding || repeatFailures) {
      const tier2Candidate = this.registry.findBestCandidate('tier_2_strong_local', ctx.requiredCapabilities as string[]);
      const isTier2Installed = tier2Candidate ? installedModels.some(m => m === tier2Candidate.modelId) : false;

      const tier2Available = localHealth && !!tier2Candidate && isTier2Installed;
      candidatesEvaluated.push({
        tier: 'tier_2_strong_local',
        evaluated: true,
        available: tier2Available,
        rejectReason: !localHealth
          ? 'Local inference engine is unreachable (tier_unavailable).'
          : !tier2Candidate
          ? 'No registered Tier 2 model fits host resource profile (tier_unavailable).'
          : !isTier2Installed
          ? `Model '${tier2Candidate.modelId}' is not installed in local runtime (tier_unavailable).`
          : undefined,
      });

      if (tier2Available && tier2Candidate) {
        return {
          selectedTier: 'tier_2_strong_local',
          adapterName: this.localAdapter!.name,
          modelId: tier2Candidate.modelId,
          reason: 'Complex task routed to verified Tier 2 local model with sufficient host resources.',
          requiresOwnerApproval: false,
          estimatedCost: '₹0 (Local)',
          candidateTiersEvaluated: candidatesEvaluated,
        };
      }

      // Tier 2 is unavailable -> Evaluate Tier 3 (Cloud / Antigravity)
      candidatesEvaluated.push({
        tier: 'tier_3_cloud_antigravity',
        evaluated: true,
        available: this.isCloudAllowed && !!this.cloudAdapter,
        rejectReason: !this.isCloudAllowed ? 'Cloud model calls disabled by default (Zero-Cost policy).' : undefined,
      });

      if (this.isCloudAllowed && this.cloudAdapter) {
        return {
          selectedTier: 'tier_3_cloud_antigravity',
          adapterName: this.cloudAdapter.name,
          reason: 'Tier 2 unavailable; routed to approved external cloud tier within daily budget.',
          requiresOwnerApproval: false,
          estimatedCost: 'Within free-tier daily quota',
          fallbackPath: 'tier_4_owner_human',
          candidateTiersEvaluated: candidatesEvaluated,
        };
      }

      // Tier 3 disabled or unavailable -> Escalate to Tier 4 Human Owner
      return {
        selectedTier: 'tier_4_owner_human',
        adapterName: 'escalation_manager',
        reason: 'Task exceeds Tier 1, Tier 2 is unavailable locally, and Cloud Tier is disabled. Human owner handoff required.',
        requiresOwnerApproval: true,
        estimatedCost: '₹0',
        candidateTiersEvaluated: candidatesEvaluated,
      };
    }

    // Evaluate Tier 1 (Small Local Model) for routine, low-risk work
    const tier1Candidates = this.registry.listModels().filter((m) => m.tier === 'tier_1_local_slm');
    let selectedTier1Candidate: ModelProfile | null = null;

    // Check installed candidates matching requirements
    for (const c of tier1Candidates) {
      if (installedModels.some(m => m === c.modelId)) {
        const meetsCaps = (ctx.requiredCapabilities || []).every((req) =>
          c.capabilities.includes(req as any) ||
          (req === 'tool_calling' && c.supportsToolCalling) ||
          (req === 'json_schema' && c.supportsJsonSchema)
        );
        if (meetsCaps) {
          selectedTier1Candidate = c;
          break;
        }
      }
    }

    const tier1Available = localHealth && !!selectedTier1Candidate;

    candidatesEvaluated.push({
      tier: 'tier_1_local_slm',
      evaluated: true,
      available: tier1Available,
      rejectReason: !localHealth
        ? 'Local inference engine is unreachable.'
        : !selectedTier1Candidate
        ? 'Tier 1 SLM candidate is not installed in local runtime (tier_unavailable).'
        : undefined,
    });

    if (tier1Available && selectedTier1Candidate) {
      return {
        selectedTier: 'tier_1_local_slm',
        adapterName: this.localAdapter!.name,
        modelId: selectedTier1Candidate.modelId,
        reason: 'Routine task routed to compact Tier 1 local model.',
        requiresOwnerApproval: false,
        estimatedCost: '₹0 (Local)',
        candidateTiersEvaluated: candidatesEvaluated,
      };
    }

    // Fallback: If local SLM unavailable and deterministic tools cannot solve it, fallback safely to deterministic adapter for tests or Tier 4
    return {
      selectedTier: 'tier_0_deterministic',
      adapterName: this.deterministicFallback.name,
      reason: 'Local models unreachable/uninstalled; falling back to deterministic local mock adapter.',
      requiresOwnerApproval: false,
      estimatedCost: '₹0',
      fallbackPath: 'tier_4_owner_human',
      candidateTiersEvaluated: candidatesEvaluated,
    };
  }
}
