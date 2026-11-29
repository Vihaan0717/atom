import type {
  EvalCase,
  EvalDataset,
  EvalFinding,
  EvalGraderResult,
  EvalRun,
  EvalTrial,
  ImprovementProposal,
} from './evaluationEngine';

export interface EvaluationRepository {
  saveDataset(dataset: EvalDataset): Promise<void>;
  listDatasets(): Promise<EvalDataset[]>;
  saveCase(evalCase: EvalCase): Promise<void>;
  listCases(datasetId: string, version: string): Promise<EvalCase[]>;
  saveRun(run: EvalRun): Promise<void>;
  getRun(runId: string): Promise<EvalRun | null>;
  saveTrial(trial: EvalTrial): Promise<void>;
  listTrials(runId: string): Promise<EvalTrial[]>;
  saveGraderResult(result: EvalGraderResult): Promise<void>;
  listGraderResults(trialId: string): Promise<EvalGraderResult[]>;
  saveFinding(finding: EvalFinding): Promise<void>;
  listFindings(runId: string): Promise<EvalFinding[]>;
  saveProposal(proposal: ImprovementProposal): Promise<void>;
  getProposal(id: string): Promise<ImprovementProposal | null>;
  listProposals(): Promise<ImprovementProposal[]>;
}

export class InMemoryEvaluationRepository implements EvaluationRepository {
  private datasets = new Map<string, EvalDataset>();
  private cases = new Map<string, EvalCase>();
  private runs = new Map<string, EvalRun>();
  private trials = new Map<string, EvalTrial>();
  private graderResults = new Map<string, EvalGraderResult>();
  private findings = new Map<string, EvalFinding>();
  private proposals = new Map<string, ImprovementProposal>();

  async saveDataset(dataset: EvalDataset): Promise<void> { this.datasets.set(dataset.id, dataset); }
  async listDatasets(): Promise<EvalDataset[]> { return Array.from(this.datasets.values()); }
  async saveCase(evalCase: EvalCase): Promise<void> { this.cases.set(evalCase.id, evalCase); }
  async listCases(datasetId: string, version: string): Promise<EvalCase[]> {
    return Array.from(this.cases.values()).filter((c) => c.datasetId === datasetId && c.datasetVersion === version);
  }
  async saveRun(run: EvalRun): Promise<void> { this.runs.set(run.id, run); }
  async getRun(runId: string): Promise<EvalRun | null> { return this.runs.get(runId) ?? null; }
  async saveTrial(trial: EvalTrial): Promise<void> { this.trials.set(trial.id, trial); }
  async listTrials(runId: string): Promise<EvalTrial[]> {
    return Array.from(this.trials.values()).filter((t) => t.runId === runId);
  }
  async saveGraderResult(result: EvalGraderResult): Promise<void> { this.graderResults.set(result.id, result); }
  async listGraderResults(trialId: string): Promise<EvalGraderResult[]> {
    return Array.from(this.graderResults.values()).filter((g) => g.trialId === trialId);
  }
  async saveFinding(finding: EvalFinding): Promise<void> { this.findings.set(finding.id, finding); }
  async listFindings(runId: string): Promise<EvalFinding[]> {
    return Array.from(this.findings.values()).filter((f) => f.runId === runId);
  }
  async saveProposal(proposal: ImprovementProposal): Promise<void> { this.proposals.set(proposal.id, proposal); }
  async getProposal(id: string): Promise<ImprovementProposal | null> { return this.proposals.get(id) ?? null; }
  async listProposals(): Promise<ImprovementProposal[]> { return Array.from(this.proposals.values()); }
}

export class D1EvaluationRepository implements EvaluationRepository {
  constructor(private readonly db: D1Database) {}

  async saveDataset(dataset: EvalDataset): Promise<void> {
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO eval_datasets (id, name, version, category, content_hash, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(dataset.id, dataset.name, dataset.version, dataset.category, dataset.contentHash, dataset.status, dataset.createdAt)
      .run();
  }

  async listDatasets(): Promise<EvalDataset[]> {
    const res = await this.db.prepare(`SELECT * FROM eval_datasets ORDER BY created_at DESC`).all();
    return (res.results ?? []).map((r: Record<string, unknown>) => ({
      id: String(r.id),
      name: String(r.name),
      version: String(r.version),
      category: String(r.category),
      contentHash: String(r.content_hash),
      status: String(r.status) as EvalDataset['status'],
      createdAt: String(r.created_at),
    }));
  }

  async saveCase(evalCase: EvalCase): Promise<void> {
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO eval_cases (id, dataset_id, dataset_version, category, difficulty, provenance, spec_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        evalCase.id,
        evalCase.datasetId,
        evalCase.datasetVersion,
        evalCase.category,
        evalCase.difficulty,
        evalCase.provenance,
        JSON.stringify(evalCase),
        new Date().toISOString(),
      )
      .run();
  }

  async listCases(datasetId: string, version: string): Promise<EvalCase[]> {
    const res = await this.db
      .prepare(`SELECT spec_json FROM eval_cases WHERE dataset_id = ? AND dataset_version = ?`)
      .bind(datasetId, version)
      .all();
    return (res.results ?? []).map((r: Record<string, unknown>) => JSON.parse(String(r.spec_json)) as EvalCase);
  }

  async saveRun(run: EvalRun): Promise<void> {
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO eval_runs (id, dataset_id, dataset_version, environment, status, passed_count, failed_count, total_count, started_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        run.id,
        run.datasetId,
        run.datasetVersion,
        run.environment,
        run.status,
        run.passedCount,
        run.failedCount,
        run.totalCount,
        run.startedAt,
        run.completedAt ?? null,
      )
      .run();
  }

  async getRun(runId: string): Promise<EvalRun | null> {
    const r = await this.db.prepare(`SELECT * FROM eval_runs WHERE id = ?`).bind(runId).first<Record<string, unknown>>();
    if (!r) return null;
    return {
      id: String(r.id),
      datasetId: String(r.dataset_id),
      datasetVersion: String(r.dataset_version),
      environment: String(r.environment),
      status: String(r.status) as EvalRun['status'],
      passedCount: Number(r.passed_count),
      failedCount: Number(r.failed_count),
      totalCount: Number(r.total_count),
      startedAt: String(r.started_at),
      completedAt: r.completed_at ? String(r.completed_at) : undefined,
    };
  }

  async saveTrial(trial: EvalTrial): Promise<void> {
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO eval_trials (id, run_id, case_id, status, trace_id, elapsed_ms, tokens_used, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(trial.id, trial.runId, trial.caseId, trial.status, trial.traceId ?? null, trial.elapsedMs, trial.tokensUsed ?? null, trial.createdAt)
      .run();
  }

  async listTrials(runId: string): Promise<EvalTrial[]> {
    const res = await this.db.prepare(`SELECT * FROM eval_trials WHERE run_id = ?`).bind(runId).all();
    return (res.results ?? []).map((r: Record<string, unknown>) => ({
      id: String(r.id),
      runId: String(r.run_id),
      caseId: String(r.case_id),
      status: String(r.status) as EvalTrial['status'],
      traceId: r.trace_id ? String(r.trace_id) : undefined,
      elapsedMs: Number(r.elapsed_ms),
      tokensUsed: r.tokens_used !== null && r.tokens_used !== undefined ? Number(r.tokens_used) : undefined,
      createdAt: String(r.created_at),
    }));
  }

  async saveGraderResult(result: EvalGraderResult): Promise<void> {
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO eval_grader_results (id, trial_id, grader_name, grader_version, outcome, score, evidence_refs_json, rationale, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        result.id,
        result.trialId,
        result.graderName,
        result.graderVersion,
        result.outcome,
        result.score ?? null,
        JSON.stringify(result.evidenceRefs),
        result.rationale,
        result.createdAt,
      )
      .run();
  }

  async listGraderResults(trialId: string): Promise<EvalGraderResult[]> {
    const res = await this.db.prepare(`SELECT * FROM eval_grader_results WHERE trial_id = ?`).bind(trialId).all();
    return (res.results ?? []).map((r: Record<string, unknown>) => ({
      id: String(r.id),
      trialId: String(r.trial_id),
      graderName: String(r.grader_name),
      graderVersion: String(r.grader_version),
      outcome: String(r.outcome) as EvalGraderResult['outcome'],
      score: r.score !== null && r.score !== undefined ? Number(r.score) : null,
      evidenceRefs: JSON.parse(String(r.evidence_refs_json)) as string[],
      rationale: String(r.rationale),
      createdAt: String(r.created_at),
    }));
  }

  async saveFinding(finding: EvalFinding): Promise<void> {
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO eval_findings (id, run_id, case_id, severity, category, summary, triage_state, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(finding.id, finding.runId, finding.caseId, finding.severity, finding.category, finding.summary, finding.triageState, finding.createdAt)
      .run();
  }

  async listFindings(runId: string): Promise<EvalFinding[]> {
    const res = await this.db.prepare(`SELECT * FROM eval_findings WHERE run_id = ?`).bind(runId).all();
    return (res.results ?? []).map((r: Record<string, unknown>) => ({
      id: String(r.id),
      runId: String(r.run_id),
      caseId: String(r.case_id),
      severity: String(r.severity) as EvalFinding['severity'],
      category: String(r.category),
      summary: String(r.summary),
      triageState: String(r.triage_state) as EvalFinding['triageState'],
      createdAt: String(r.created_at),
    }));
  }

  async saveProposal(proposal: ImprovementProposal): Promise<void> {
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO improvement_proposals (id, finding_id, target_type, target_id, hypothesis, baseline_hash, candidate_hash, approval_status, reviewed_by, rollback_ref, created_at, reviewed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        proposal.id,
        proposal.findingId ?? null,
        proposal.targetType,
        proposal.targetId,
        proposal.hypothesis,
        proposal.baselineHash,
        proposal.candidateHash ?? null,
        proposal.approvalStatus,
        proposal.reviewedBy ?? null,
        proposal.rollbackRef ?? null,
        proposal.createdAt,
        proposal.reviewedAt ?? null,
      )
      .run();
  }

  async getProposal(id: string): Promise<ImprovementProposal | null> {
    const r = await this.db.prepare(`SELECT * FROM improvement_proposals WHERE id = ?`).bind(id).first<Record<string, unknown>>();
    if (!r) return null;
    return {
      id: String(r.id),
      findingId: r.finding_id ? String(r.finding_id) : undefined,
      targetType: String(r.target_type) as ImprovementProposal['targetType'],
      targetId: String(r.target_id),
      hypothesis: String(r.hypothesis),
      baselineHash: String(r.baseline_hash),
      candidateHash: r.candidate_hash ? String(r.candidate_hash) : undefined,
      approvalStatus: String(r.approval_status) as ImprovementProposal['approvalStatus'],
      reviewedBy: r.reviewed_by ? String(r.reviewed_by) : undefined,
      rollbackRef: r.rollback_ref ? String(r.rollback_ref) : undefined,
      createdAt: String(r.created_at),
      reviewedAt: r.reviewed_at ? String(r.reviewed_at) : undefined,
    };
  }

  async listProposals(): Promise<ImprovementProposal[]> {
    const res = await this.db.prepare(`SELECT * FROM improvement_proposals ORDER BY created_at DESC`).all();
    return (res.results ?? []).map((r: Record<string, unknown>) => ({
      id: String(r.id),
      findingId: r.finding_id ? String(r.finding_id) : undefined,
      targetType: String(r.target_type) as ImprovementProposal['targetType'],
      targetId: String(r.target_id),
      hypothesis: String(r.hypothesis),
      baselineHash: String(r.baseline_hash),
      candidateHash: r.candidate_hash ? String(r.candidate_hash) : undefined,
      approvalStatus: String(r.approval_status) as ImprovementProposal['approvalStatus'],
      reviewedBy: r.reviewed_by ? String(r.reviewed_by) : undefined,
      rollbackRef: r.rollback_ref ? String(r.rollback_ref) : undefined,
      createdAt: String(r.created_at),
      reviewedAt: r.reviewed_at ? String(r.reviewed_at) : undefined,
    }));
  }
}
