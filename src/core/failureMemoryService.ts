import type { SecurityGateway } from './securityGateway';
import type { AgentId } from './types';

export type FailureCategory =
  | 'MODEL_GENERATION_FAILURE'
  | 'API_CONNECTIVITY_FAILURE'
  | 'RATE_LIMIT_FAILURE'
  | 'PROVIDER_QUOTA_EXHAUSTION'
  | 'BUILD_FAILURE'
  | 'TEST_FAILURE'
  | 'SECURITY_VIOLATION'
  | 'DATA_PERSISTENCE_FAILURE'
  | 'UNKNOWN';

export type FailureStatus =
  | 'OBSERVED'
  | 'CAUSE_PROPOSED'
  | 'CAUSE_VERIFIED'
  | 'PREVENTION_APPROVED'
  | 'DISPUTED';

export type RiskLevel = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL' | 'INSUFFICIENT_DATA';

export type PreventionOutcomeType =
  | 'PREVENTION_APPLIED'
  | 'PREVENTION_NOT_APPLIED'
  | 'FAILURE_PREVENTED_CONFIRMED'
  | 'FAILURE_RECURRED'
  | 'FALSE_POSITIVE';

export interface FailureRecord {
  failureId: string;
  taskId: string;
  agentId: AgentId;
  failureCategory: FailureCategory;
  failureDescription: string;
  affectedComponent: string;
  suspectedRootCauses: string[];
  verifiedRootCauses: string[];
  preventiveStrategies: string[];
  evidenceReferences: string[];
  status: FailureStatus;
  reviewedBy?: AgentId;
  createdAt: string;
}

export interface FailureRiskAssessment {
  assessmentId: string;
  taskId: string;
  agentId: AgentId;
  riskLevel: RiskLevel;
  matchedFailureIds: string[];
  recommendedPreventiveChecks: string[];
  createdAt: string;
}

export interface PreventionOutcomeRecord {
  id: string;
  assessmentId: string;
  taskId: string;
  outcome: PreventionOutcomeType;
  recordedAt: string;
}

export class FailureMemoryService {
  private failures: FailureRecord[] = [];
  private outcomes: PreventionOutcomeRecord[] = [];

  constructor(private readonly gateway: SecurityGateway) {}

  recordFailure(input: {
    taskId: string;
    agentId: AgentId;
    failureCategory: FailureCategory;
    failureDescription: string;
    affectedComponent: string;
    evidenceReferences: string[];
  }): FailureRecord {
    const rec: FailureRecord = {
      failureId: `fail-${crypto.randomUUID()}`,
      ...input,
      suspectedRootCauses: [],
      verifiedRootCauses: [],
      preventiveStrategies: [],
      status: 'OBSERVED',
      createdAt: new Date().toISOString(),
    };
    this.failures.unshift(rec);
    return rec;
  }

  proposeCauseAndPrevention(failureId: string, suspectedCause: string, preventiveStrategy: string): FailureRecord {
    const rec = this.failures.find((f) => f.failureId === failureId);
    if (!rec) throw new Error('Failure record not found.');
    rec.suspectedRootCauses.push(suspectedCause);
    rec.preventiveStrategies.push(preventiveStrategy);
    rec.status = 'CAUSE_PROPOSED';
    return rec;
  }

  verifyCauseAndApprovePrevention(failureId: string, callingAgent: AgentId): FailureRecord {
    if (callingAgent !== 'auditor') {
      throw new Error(`Security policy forbids '${callingAgent}' from verifying root causes; Auditor required.`);
    }
    const perm = this.gateway.checkPermission('auditor', 'audit:write', `failure.${failureId}`);
    if (!perm.allowed) throw new Error(perm.reason);

    const rec = this.failures.find((f) => f.failureId === failureId);
    if (!rec) throw new Error('Failure record not found.');
    rec.verifiedRootCauses = [...rec.suspectedRootCauses];
    rec.status = 'PREVENTION_APPROVED';
    rec.reviewedBy = 'auditor';
    return rec;
  }

  predictFailureRisk(
    taskId: string,
    agentId: AgentId,
    category: FailureCategory,
    affectedComponent: string,
  ): FailureRiskAssessment {
    const matches = this.failures.filter(
      (f) => f.failureCategory === category && f.affectedComponent === affectedComponent && f.status === 'PREVENTION_APPROVED',
    );

    if (matches.length === 0) {
      return {
        assessmentId: `risk-${crypto.randomUUID()}`,
        taskId,
        agentId,
        riskLevel: 'INSUFFICIENT_DATA',
        matchedFailureIds: [],
        recommendedPreventiveChecks: [],
        createdAt: new Date().toISOString(),
      };
    }

    const checks = Array.from(new Set(matches.flatMap((m) => m.preventiveStrategies)));
    return {
      assessmentId: `risk-${crypto.randomUUID()}`,
      taskId,
      agentId,
      riskLevel: matches.length >= 2 ? 'HIGH' : 'MODERATE',
      matchedFailureIds: matches.map((m) => m.failureId),
      recommendedPreventiveChecks: checks,
      createdAt: new Date().toISOString(),
    };
  }

  recordOutcome(assessmentId: string, taskId: string, outcome: PreventionOutcomeType): PreventionOutcomeRecord {
    const rec: PreventionOutcomeRecord = {
      id: `out-${crypto.randomUUID()}`,
      assessmentId,
      taskId,
      outcome,
      recordedAt: new Date().toISOString(),
    };
    this.outcomes.unshift(rec);
    return rec;
  }

  listFailures(): FailureRecord[] {
    return [...this.failures];
  }

  listOutcomes(): PreventionOutcomeRecord[] {
    return [...this.outcomes];
  }

  detectRecurringPatterns(): Array<{
    category: FailureCategory;
    affectedComponent: string;
    matchedFailureIds: string[];
    count: number;
  }> {
    const groups = new Map<string, { category: FailureCategory; affectedComponent: string; ids: string[] }>();
    for (const f of this.failures) {
      const key = `${f.failureCategory}::${f.affectedComponent}`;
      const g = groups.get(key) ?? { category: f.failureCategory, affectedComponent: f.affectedComponent, ids: [] };
      g.ids.push(f.failureId);
      groups.set(key, g);
    }
    return Array.from(groups.values())
      .filter((g) => g.ids.length >= 2)
      .map((g) => ({
        category: g.category,
        affectedComponent: g.affectedComponent,
        matchedFailureIds: g.ids,
        count: g.ids.length,
      }));
  }
}
