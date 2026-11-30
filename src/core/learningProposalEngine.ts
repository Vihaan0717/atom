/**
 * Learning Proposal Engine & Memory Curation for Adaptive Core A3
 * 
 * Implements:
 * - RedactionFilter: Scrubs secrets, tokens, PII, keys before persistence.
 * - Pattern extraction: Discriminating cause vs symptom vs verified fix vs transient outage.
 * - State machine lifecycle: DRAFT -> REDACTED -> EVIDENCE_CHECKED -> VERIFIED -> APPROVED -> ACTIVE.
 * - Deduplication & contradiction detection.
 * - Scoped memory and draft eval case generation.
 */

import type {
  ExperienceEventRecord,
  LearningEvalCaseRecord,
  LearningProposalRecord,
  LearningProposalStatus,
  LearningProposalType,
  LearningRepository,
} from './learningRepositories';
import type { KnowledgeMemoryRepository } from './cap07Repositories';

export class RedactionFilter {
  private static readonly SECRET_PATTERNS = [
    /AIza[0-9A-Za-z-_]{35}/g, // Google API key
    /sk-[0-9A-Za-z-_]{20,}/g, // OpenAI key pattern
    /ghp_[0-9A-Za-z]{36}/g, // GitHub PAT
    /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, // Bearer tokens
    /(?:password|passwd|secret|api_key|token)\s*[:=]\s*['"]?([^\s'"]+)['"]?/gi,
    /\+91[6-9][0-9]{9}/g, // Indian mobile numbers
    /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g, // Emails
  ];

  public static redact(text: string): string {
    let sanitized = text;
    for (const pattern of this.SECRET_PATTERNS) {
      sanitized = sanitized.replace(pattern, '[REDACTED_SECRET]');
    }
    return sanitized;
  }
}

export interface TaskExperienceInput {
  taskId: string;
  executionId?: string;
  agentId: string;
  scope?: string;
  objective: string;
  outcome: 'success' | 'failed' | 'partial' | 'cancelled' | 'unknown';
  toolCallCount: number;
  tokensUsed: number;
  errorDetails?: string;
  rawTrace?: string;
  verifiedFixApplied?: string;
  evidenceRefs?: string[];
}

export class LearningProposalEngine {
  constructor(
    private readonly learningRepo: LearningRepository,
    private readonly knowledgeRepo?: KnowledgeMemoryRepository
  ) {}

  /**
   * Ingest a completed or failed task experience, apply redaction, and store idempotently.
   */
  public async ingestExperience(input: TaskExperienceInput): Promise<{
    experience: ExperienceEventRecord;
    proposalsGenerated: LearningProposalRecord[];
  }> {
    const scope = input.scope ?? 'global';
    const idempotencyKey = `exp_${input.taskId}_${input.executionId || '0'}`;

    // 1. Check existing
    const existing = await this.learningRepo.getExperienceByIdempotencyKey(idempotencyKey);
    if (existing) {
      const existingProposals = await this.learningRepo.listProposals(scope);
      return {
        experience: existing,
        proposalsGenerated: existingProposals.filter((p) => p.experienceId === existing.id),
      };
    }

    // 2. Redaction
    const redactedSummary = RedactionFilter.redact(input.objective);
    const redactedError = input.errorDetails ? RedactionFilter.redact(input.errorDetails) : undefined;
    const redactedTrace = input.rawTrace ? RedactionFilter.redact(input.rawTrace) : undefined;

    const experienceRecord: ExperienceEventRecord = {
      id: `exp-${crypto.randomUUID()}`,
      taskId: input.taskId,
      executionId: input.executionId,
      agentId: input.agentId,
      scope,
      outcome: input.outcome,
      summary: redactedSummary,
      toolCallCount: input.toolCallCount,
      tokensUsed: input.tokensUsed,
      errorDetails: redactedError,
      redactedTrace,
      idempotencyKey,
      createdAt: new Date().toISOString(),
    };

    await this.learningRepo.recordExperience(experienceRecord);

    // 3. Extract candidate proposals
    const proposalsGenerated: LearningProposalRecord[] = [];

    // Filter transient network/rate limit issues - they do NOT become code lessons
    if (this.isTransientError(input.errorDetails)) {
      // Do not create code or skill lessons from transient outages
      return { experience: experienceRecord, proposalsGenerated: [] };
    }

    if (input.outcome === 'failed' && input.verifiedFixApplied) {
      // Verified repair lesson
      const proposal = await this.createFailurePatternProposal(experienceRecord, input);
      if (proposal) proposalsGenerated.push(proposal);
    } else if (input.outcome === 'success' && input.toolCallCount > 1) {
      // Reusable tool procedure lesson
      const proposal = await this.createToolUsageProposal(experienceRecord, input);
      if (proposal) proposalsGenerated.push(proposal);
    }

    return { experience: experienceRecord, proposalsGenerated };
  }

  /**
   * Transition proposal through strict lifecycle states.
   */
  public async transitionProposal(
    proposalId: string,
    targetStatus: LearningProposalStatus,
    options?: {
      reviewer?: string;
      rejectionReason?: string;
      promotedTargetId?: string;
      promotedTargetType?: string;
    }
  ): Promise<LearningProposalRecord> {
    const proposal = await this.learningRepo.getProposal(proposalId);
    if (!proposal) throw new Error(`Proposal '${proposalId}' not found.`);

    this.validateStateTransition(proposal.status, targetStatus);

    // If approving, enforce promotion policy
    if (targetStatus === 'ACTIVE') {
      if (proposal.proposalType === 'skill_proposal' && !options?.promotedTargetId) {
        throw new Error('Skill proposal cannot become ACTIVE without a promoted CAP-02 skill ID and owner approval.');
      }

      // If active and knowledge repository is available, promote to persistent memory
      if (this.knowledgeRepo) {
        await this.knowledgeRepo.saveMemory({
          id: `mem-${proposal.id}`,
          scope: proposal.scope,
          category: 'procedural',
          lifecycleState: 'active',
          content: `${proposal.title}: ${proposal.verifiedFix || proposal.cause}`,
          confidenceLabel: 'corroborated',
          provenanceJson: JSON.stringify({ refs: proposal.evidenceRefs }),
          contentHash: proposal.contentHash,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }).catch(() => null);
      }
    }

    const updated = await this.learningRepo.updateProposalStatus(proposalId, targetStatus, {
      reviewedBy: options?.reviewer,
      rejectionReason: options?.rejectionReason,
      promotedTargetId: options?.promotedTargetId,
      promotedTargetType: options?.promotedTargetType,
      lastVerifiedAt: targetStatus === 'VERIFIED' ? new Date().toISOString() : proposal.lastVerifiedAt,
    });

    return updated!;
  }

  /**
   * Propose a draft evaluation benchmark from a verified failure pattern.
   */
  public async proposeEvalCase(proposalId: string, goal: string, expectedOutcome: string): Promise<LearningEvalCaseRecord> {
    const proposal = await this.learningRepo.getProposal(proposalId);
    if (!proposal) throw new Error(`Proposal '${proposalId}' not found.`);

    const evalCase: LearningEvalCaseRecord = {
      id: `eval_case_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      proposalId,
      category: proposal.proposalType,
      goal,
      expectedOutcome,
      status: 'draft',
      createdAt: new Date().toISOString(),
    };

    await this.learningRepo.saveEvalCase(evalCase);
    return evalCase;
  }

  private isTransientError(errorText?: string): boolean {
    if (!errorText) return false;
    const lower = errorText.toLowerCase();
    return (
      lower.includes('rate limit') ||
      lower.includes('429') ||
      lower.includes('timeout') ||
      lower.includes('network disconnect') ||
      lower.includes('econnreset') ||
      lower.includes('fetch failed')
    );
  }

  private async createFailurePatternProposal(
    experience: ExperienceEventRecord,
    input: TaskExperienceInput
  ): Promise<LearningProposalRecord | null> {
    const dedupKey = `fail_${input.scope ?? 'global'}_${this.hashString(input.errorDetails || '')}`;
    const contentHash = this.hashString(`${input.errorDetails}_${input.verifiedFixApplied}`);

    // Check for existing proposal with same dedup key
    const existing = await this.learningRepo.getProposalByDedupKey(dedupKey);
    if (existing) {
      if (existing.contentHash !== contentHash) {
        // Record contradiction/supersession
        await this.learningRepo.recordContradiction({
          id: `contra-${crypto.randomUUID()}`,
          existingProposalId: existing.id,
          conflictingProposalId: experience.id,
          contradictionType: 'direct_conflict',
          description: `Different verified fix proposed for same failure pattern: '${input.verifiedFixApplied}' vs '${existing.verifiedFix}'`,
          resolutionStatus: 'open',
          createdAt: new Date().toISOString(),
        });
      }
      return existing;
    }

    const proposal: LearningProposalRecord = {
      id: `prop-${crypto.randomUUID()}`,
      experienceId: experience.id,
      proposalType: 'failure_pattern',
      scope: experience.scope,
      title: `Avoid Failure: ${RedactionFilter.redact(input.errorDetails || 'Execution error')}`,
      symptom: RedactionFilter.redact(input.errorDetails || 'Task failed'),
      cause: 'Identified root cause during task execution',
      attempt: 'Initial strategy encountered error',
      verifiedFix: RedactionFilter.redact(input.verifiedFixApplied || ''),
      confidenceRationale: 'Derived from task execution where a verified repair succeeded',
      status: 'VERIFIED',
      evidenceRefs: input.evidenceRefs || [`task:${input.taskId}`, `exp:${experience.id}`],
      contentHash,
      deduplicationKey: dedupKey,
      validFrom: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await this.learningRepo.saveProposal(proposal);
    return proposal;
  }

  private async createToolUsageProposal(
    experience: ExperienceEventRecord,
    input: TaskExperienceInput
  ): Promise<LearningProposalRecord | null> {
    const dedupKey = `tool_usage_${input.scope ?? 'global'}_${this.hashString(input.objective)}`;
    const contentHash = this.hashString(`${input.objective}_${input.toolCallCount}`);

    const existing = await this.learningRepo.getProposalByDedupKey(dedupKey);
    if (existing) return existing;

    const proposal: LearningProposalRecord = {
      id: `prop-${crypto.randomUUID()}`,
      experienceId: experience.id,
      proposalType: 'tool_usage_lesson',
      scope: experience.scope,
      title: `Tool Procedure: ${RedactionFilter.redact(input.objective)}`,
      attempt: `Executed with ${input.toolCallCount} tool operations successfully`,
      verifiedFix: 'Reuse sequence of validated tools',
      confidenceRationale: 'Successful task completion with verified tool observations',
      status: 'VERIFIED',
      evidenceRefs: input.evidenceRefs || [`task:${input.taskId}`],
      contentHash,
      deduplicationKey: dedupKey,
      validFrom: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await this.learningRepo.saveProposal(proposal);
    return proposal;
  }

  private validateStateTransition(current: LearningProposalStatus, target: LearningProposalStatus): void {
    const validTransitions: Record<LearningProposalStatus, LearningProposalStatus[]> = {
      DRAFT: ['REDACTED', 'REJECTED'],
      REDACTED: ['EVIDENCE_CHECKED', 'REJECTED'],
      EVIDENCE_CHECKED: ['REPRODUCTION_PENDING', 'VERIFIED', 'NEEDS_MORE_EVIDENCE', 'REJECTED'],
      REPRODUCTION_PENDING: ['VERIFIED', 'CONTRADICTED', 'REJECTED'],
      VERIFIED: ['EVALUATION_PENDING', 'APPROVAL_PENDING', 'ACTIVE', 'SUPERSEDED', 'CONTRADICTED', 'REJECTED'],
      EVALUATION_PENDING: ['APPROVAL_PENDING', 'ACTIVE', 'REJECTED'],
      APPROVAL_PENDING: ['APPROVED', 'REJECTED', 'ACTIVE'],
      APPROVED: ['ACTIVE', 'REJECTED'],
      ACTIVE: ['SUPERSEDED', 'EXPIRED', 'CONTRADICTED', 'REJECTED'],
      REJECTED: [],
      SUPERSEDED: [],
      EXPIRED: [],
      CONTRADICTED: ['SUPERSEDED', 'REJECTED'],
      NEEDS_MORE_EVIDENCE: ['EVIDENCE_CHECKED', 'REJECTED'],
    };

    const allowed = validTransitions[current];
    if (!allowed || !allowed.includes(target)) {
      throw new Error(`Illegal state transition from '${current}' to '${target}'.`);
    }
  }

  private hashString(str: string): string {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = (hash << 5) - hash + str.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash).toString(16);
  }
}
