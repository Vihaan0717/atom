/**
 * Learning Repositories for Adaptive Core A3 (D1 / SQLite & In-Memory)
 */

export interface ExperienceEventRecord {
  id: string;
  taskId: string;
  executionId?: string;
  agentId: string;
  scope: string;
  outcome: 'success' | 'failed' | 'partial' | 'cancelled' | 'unknown';
  summary: string;
  toolCallCount: number;
  tokensUsed: number;
  errorDetails?: string;
  redactedTrace?: string;
  idempotencyKey: string;
  createdAt: string;
}

export type LearningProposalType =
  | 'success_lesson'
  | 'failure_pattern'
  | 'tool_usage_lesson'
  | 'design_lesson'
  | 'environment_fact'
  | 'skill_proposal'
  | 'eval_case_proposal'
  | 'deprecated_or_contradicted';

export type LearningProposalStatus =
  | 'DRAFT'
  | 'REDACTED'
  | 'EVIDENCE_CHECKED'
  | 'REPRODUCTION_PENDING'
  | 'VERIFIED'
  | 'EVALUATION_PENDING'
  | 'APPROVAL_PENDING'
  | 'APPROVED'
  | 'ACTIVE'
  | 'REJECTED'
  | 'SUPERSEDED'
  | 'EXPIRED'
  | 'CONTRADICTED'
  | 'NEEDS_MORE_EVIDENCE';

export interface LearningProposalRecord {
  id: string;
  experienceId?: string;
  proposalType: LearningProposalType;
  scope: string;
  title: string;
  cause?: string;
  symptom?: string;
  attempt?: string;
  verifiedFix?: string;
  confidenceRationale: string;
  status: LearningProposalStatus;
  evidenceRefs: string[];
  contentHash: string;
  deduplicationKey: string;
  promotedTargetId?: string;
  promotedTargetType?: string;
  reviewedBy?: string;
  rejectionReason?: string;
  validFrom: string;
  validUntil?: string;
  lastVerifiedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LearningContradictionRecord {
  id: string;
  existingProposalId: string;
  conflictingProposalId: string;
  contradictionType: 'direct_conflict' | 'stale_supersession' | 'environment_divergence';
  description: string;
  resolutionStatus: 'open' | 'superseded' | 'retained' | 'both_valid_scoped';
  resolvedAt?: string;
  createdAt: string;
}

export interface LearningEvalCaseRecord {
  id: string;
  proposalId: string;
  category: string;
  goal: string;
  expectedOutcome: string;
  status: 'draft' | 'approved' | 'rejected';
  createdAt: string;
}

export interface LearningRepository {
  recordExperience(event: ExperienceEventRecord): Promise<ExperienceEventRecord>;
  getExperienceByIdempotencyKey(key: string): Promise<ExperienceEventRecord | null>;
  saveProposal(proposal: LearningProposalRecord): Promise<void>;
  getProposal(id: string): Promise<LearningProposalRecord | null>;
  getProposalByDedupKey(key: string): Promise<LearningProposalRecord | null>;
  listProposals(scope?: string, status?: LearningProposalStatus): Promise<LearningProposalRecord[]>;
  updateProposalStatus(id: string, status: LearningProposalStatus, details?: Partial<LearningProposalRecord>): Promise<LearningProposalRecord | null>;
  recordContradiction(record: LearningContradictionRecord): Promise<void>;
  listContradictions(proposalId?: string): Promise<LearningContradictionRecord[]>;
  saveEvalCase(record: LearningEvalCaseRecord): Promise<void>;
  listEvalCases(status?: string): Promise<LearningEvalCaseRecord[]>;
  deleteExperiencesByTask(taskId: string): Promise<boolean>;
}

export class D1LearningRepository implements LearningRepository {
  constructor(private readonly db: any) {}

  async recordExperience(event: ExperienceEventRecord): Promise<ExperienceEventRecord> {
    await this.db
      .prepare(
        `INSERT OR IGNORE INTO learning_experience_events
         (id, task_id, execution_id, agent_id, scope, outcome, summary, tool_call_count, tokens_used, error_details, redacted_trace, idempotency_key, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        event.id,
        event.taskId,
        event.executionId || null,
        event.agentId,
        event.scope,
        event.outcome,
        event.summary,
        event.toolCallCount,
        event.tokensUsed,
        event.errorDetails || null,
        event.redactedTrace || null,
        event.idempotencyKey,
        event.createdAt
      )
      .run();

    return event;
  }

  async getExperienceByIdempotencyKey(key: string): Promise<ExperienceEventRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM learning_experience_events WHERE idempotency_key = ?`)
      .bind(key)
      .first();
    if (!row) return null;
    return this.mapExperienceRow(row);
  }

  async saveProposal(proposal: LearningProposalRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO learning_proposals
         (id, experience_id, proposal_type, scope, title, cause, symptom, attempt, verified_fix, confidence_rationale, status, evidence_refs, content_hash, deduplication_key, promoted_target_id, promoted_target_type, reviewed_by, rejection_reason, valid_from, valid_until, last_verified_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        proposal.id,
        proposal.experienceId || null,
        proposal.proposalType,
        proposal.scope,
        proposal.title,
        proposal.cause || null,
        proposal.symptom || null,
        proposal.attempt || null,
        proposal.verifiedFix || null,
        proposal.confidenceRationale,
        proposal.status,
        JSON.stringify(proposal.evidenceRefs),
        proposal.contentHash,
        proposal.deduplicationKey,
        proposal.promotedTargetId || null,
        proposal.promotedTargetType || null,
        proposal.reviewedBy || null,
        proposal.rejectionReason || null,
        proposal.validFrom,
        proposal.validUntil || null,
        proposal.lastVerifiedAt || null,
        proposal.createdAt,
        proposal.updatedAt
      )
      .run();
  }

  async getProposal(id: string): Promise<LearningProposalRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM learning_proposals WHERE id = ?`)
      .bind(id)
      .first();
    if (!row) return null;
    return this.mapProposalRow(row);
  }

  async getProposalByDedupKey(key: string): Promise<LearningProposalRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM learning_proposals WHERE deduplication_key = ?`)
      .bind(key)
      .first();
    if (!row) return null;
    return this.mapProposalRow(row);
  }

  async listProposals(scope?: string, status?: LearningProposalStatus): Promise<LearningProposalRecord[]> {
    let query = `SELECT * FROM learning_proposals WHERE 1=1`;
    const params: any[] = [];
    if (scope) {
      query += ` AND scope = ?`;
      params.push(scope);
    }
    if (status) {
      query += ` AND status = ?`;
      params.push(status);
    }
    query += ` ORDER BY created_at DESC`;

    const stmt = this.db.prepare(query);
    const { results } = await (params.length > 0 ? stmt.bind(...params) : stmt).all();
    return (results || []).map((r: any) => this.mapProposalRow(r));
  }

  async updateProposalStatus(
    id: string,
    status: LearningProposalStatus,
    details?: Partial<LearningProposalRecord>
  ): Promise<LearningProposalRecord | null> {
    const existing = await this.getProposal(id);
    if (!existing) return null;

    const updated: LearningProposalRecord = {
      ...existing,
      ...details,
      status,
      updatedAt: new Date().toISOString(),
    };
    await this.saveProposal(updated);
    return updated;
  }

  async recordContradiction(record: LearningContradictionRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO learning_contradictions (id, existing_proposal_id, conflicting_proposal_id, contradiction_type, description, resolution_status, resolved_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        record.id,
        record.existingProposalId,
        record.conflictingProposalId,
        record.contradictionType,
        record.description,
        record.resolutionStatus,
        record.resolvedAt || null,
        record.createdAt
      )
      .run();
  }

  async listContradictions(proposalId?: string): Promise<LearningContradictionRecord[]> {
    let query = `SELECT * FROM learning_contradictions`;
    const params: any[] = [];
    if (proposalId) {
      query += ` WHERE existing_proposal_id = ? OR conflicting_proposal_id = ?`;
      params.push(proposalId, proposalId);
    }
    const stmt = this.db.prepare(query);
    const { results } = await (params.length > 0 ? stmt.bind(...params) : stmt).all();
    return (results || []).map((r: any) => ({
      id: r.id,
      existingProposalId: r.existing_proposal_id,
      conflictingProposalId: r.conflicting_proposal_id,
      contradictionType: r.contradiction_type,
      description: r.description,
      resolutionStatus: r.resolution_status,
      resolvedAt: r.resolved_at || undefined,
      createdAt: r.created_at,
    }));
  }

  async saveEvalCase(record: LearningEvalCaseRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO learning_eval_cases (id, proposal_id, category, goal, expected_outcome, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(record.id, record.proposalId, record.category, record.goal, record.expectedOutcome, record.status, record.createdAt)
      .run();
  }

  async listEvalCases(status?: string): Promise<LearningEvalCaseRecord[]> {
    let query = `SELECT * FROM learning_eval_cases`;
    const params: any[] = [];
    if (status) {
      query += ` WHERE status = ?`;
      params.push(status);
    }
    const stmt = this.db.prepare(query);
    const { results } = await (params.length > 0 ? stmt.bind(...params) : stmt).all();
    return (results || []).map((r: any) => ({
      id: r.id,
      proposalId: r.proposal_id,
      category: r.category,
      goal: r.goal,
      expectedOutcome: r.expected_outcome,
      status: r.status,
      createdAt: r.created_at,
    }));
  }

  async deleteExperiencesByTask(taskId: string): Promise<boolean> {
    await this.db.prepare(`DELETE FROM learning_experience_events WHERE task_id = ?`).bind(taskId).run();
    return true;
  }

  private mapExperienceRow(r: any): ExperienceEventRecord {
    return {
      id: r.id,
      taskId: r.task_id,
      executionId: r.execution_id || undefined,
      agentId: r.agent_id,
      scope: r.scope,
      outcome: r.outcome,
      summary: r.summary,
      toolCallCount: r.tool_call_count,
      tokensUsed: r.tokens_used,
      errorDetails: r.error_details || undefined,
      redactedTrace: r.redacted_trace || undefined,
      idempotencyKey: r.idempotency_key,
      createdAt: r.created_at,
    };
  }

  private mapProposalRow(r: any): LearningProposalRecord {
    let evidenceRefs: string[] = [];
    try {
      evidenceRefs = JSON.parse(r.evidence_refs || '[]');
    } catch {
      evidenceRefs = [];
    }

    return {
      id: r.id,
      experienceId: r.experience_id || undefined,
      proposalType: r.proposal_type,
      scope: r.scope,
      title: r.title,
      cause: r.cause || undefined,
      symptom: r.symptom || undefined,
      attempt: r.attempt || undefined,
      verifiedFix: r.verified_fix || undefined,
      confidenceRationale: r.confidence_rationale,
      status: r.status,
      evidenceRefs,
      contentHash: r.content_hash,
      deduplicationKey: r.deduplication_key,
      promotedTargetId: r.promoted_target_id || undefined,
      promotedTargetType: r.promoted_target_type || undefined,
      reviewedBy: r.reviewed_by || undefined,
      rejectionReason: r.rejection_reason || undefined,
      validFrom: r.valid_from,
      validUntil: r.valid_until || undefined,
      lastVerifiedAt: r.last_verified_at || undefined,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }
}

export class InMemoryLearningRepository implements LearningRepository {
  private experiences = new Map<string, ExperienceEventRecord>();
  private proposals = new Map<string, LearningProposalRecord>();
  private contradictions = new Map<string, LearningContradictionRecord>();
  private evalCases = new Map<string, LearningEvalCaseRecord>();

  async recordExperience(event: ExperienceEventRecord): Promise<ExperienceEventRecord> {
    const existing = await this.getExperienceByIdempotencyKey(event.idempotencyKey);
    if (existing) return existing;
    this.experiences.set(event.id, event);
    return event;
  }

  async getExperienceByIdempotencyKey(key: string): Promise<ExperienceEventRecord | null> {
    for (const exp of this.experiences.values()) {
      if (exp.idempotencyKey === key) return exp;
    }
    return null;
  }

  async saveProposal(proposal: LearningProposalRecord): Promise<void> {
    this.proposals.set(proposal.id, proposal);
  }

  async getProposal(id: string): Promise<LearningProposalRecord | null> {
    return this.proposals.get(id) ?? null;
  }

  async getProposalByDedupKey(key: string): Promise<LearningProposalRecord | null> {
    for (const p of this.proposals.values()) {
      if (p.deduplicationKey === key) return p;
    }
    return null;
  }

  async listProposals(scope?: string, status?: LearningProposalStatus): Promise<LearningProposalRecord[]> {
    return Array.from(this.proposals.values()).filter((p) => {
      if (scope && p.scope !== scope) return false;
      if (status && p.status !== status) return false;
      return true;
    });
  }

  async updateProposalStatus(
    id: string,
    status: LearningProposalStatus,
    details?: Partial<LearningProposalRecord>
  ): Promise<LearningProposalRecord | null> {
    const p = this.proposals.get(id);
    if (!p) return null;
    const updated = {
      ...p,
      ...details,
      status,
      updatedAt: new Date().toISOString(),
    };
    this.proposals.set(id, updated);
    return updated;
  }

  async recordContradiction(record: LearningContradictionRecord): Promise<void> {
    this.contradictions.set(record.id, record);
  }

  async listContradictions(proposalId?: string): Promise<LearningContradictionRecord[]> {
    return Array.from(this.contradictions.values()).filter((c) => {
      if (!proposalId) return true;
      return c.existingProposalId === proposalId || c.conflictingProposalId === proposalId;
    });
  }

  async saveEvalCase(record: LearningEvalCaseRecord): Promise<void> {
    this.evalCases.set(record.id, record);
  }

  async listEvalCases(status?: string): Promise<LearningEvalCaseRecord[]> {
    return Array.from(this.evalCases.values()).filter((c) => {
      if (status && c.status !== status) return false;
      return true;
    });
  }

  async deleteExperiencesByTask(taskId: string): Promise<boolean> {
    let deleted = false;
    for (const [id, exp] of this.experiences.entries()) {
      if (exp.taskId === taskId) {
        this.experiences.delete(id);
        deleted = true;
      }
    }
    return deleted;
  }
}
