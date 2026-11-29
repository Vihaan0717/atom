import type { AgentId } from './types';

export interface EvaluationCohort {
  cohortId: string;
  agentId: AgentId;
  periodLabel: string;
  sampleSize: number;
  successRate: number;
  recurrenceRate: number;
  evaluationMode: 'DETERMINISTIC_BENCHMARK' | 'MOCK_MODEL' | 'LIVE_MODEL';
  recordedAt: string;
}

export interface CohortComparison {
  baselineCohortId: string;
  laterCohortId: string;
  successRateDelta: number;
  recurrenceRateDelta: number;
  uncertaintyNote: string;
}

export class LongTermLearningEvaluationService {
  private cohorts: EvaluationCohort[] = [];

  recordCohort(input: Omit<EvaluationCohort, 'cohortId' | 'recordedAt'>): EvaluationCohort {
    const rec: EvaluationCohort = {
      ...input,
      cohortId: `coh-${crypto.randomUUID()}`,
      recordedAt: new Date().toISOString(),
    };
    this.cohorts.unshift(rec);
    return rec;
  }

  compareCohorts(baselineId: string, laterId: string): CohortComparison {
    const base = this.cohorts.find((c) => c.cohortId === baselineId);
    const later = this.cohorts.find((c) => c.cohortId === laterId);
    if (!base || !later) throw new Error('Cohort not found.');

    const uncertaintyNote =
      base.sampleSize < 5 || later.sampleSize < 5
        ? 'Small sample size (<5); do not infer causal improvement without larger matched trials.'
        : 'Sample size >= 5; compare under matched task complexity.';

    return {
      baselineCohortId: baselineId,
      laterCohortId: laterId,
      successRateDelta: Number((later.successRate - base.successRate).toFixed(4)),
      recurrenceRateDelta: Number((later.recurrenceRate - base.recurrenceRate).toFixed(4)),
      uncertaintyNote,
    };
  }

  generatePeriodicReport(period: 'daily' | 'weekly' | 'monthly') {
    return {
      period,
      totalCohorts: this.cohorts.length,
      generatedAt: new Date().toISOString(),
      cohorts: [...this.cohorts],
    };
  }
}
