import type { QuotaGuard } from './aiAdapter';
import type { SecurityGateway } from './securityGateway';

export interface ScheduledJobRecord {
  id: string;
  name: string;
  cron: string;
  status: 'active' | 'paused';
  lastRunAt?: string;
  lastOutcome?: string;
}

export interface OperationalSummary {
  totalJobs: number;
  activeJobs: number;
  quotaStatus: 'ok' | 'exhausted';
  tokensUsed: number;
  tokenBudget: number;
  generatedAt: string;
}

/**
 * Automation (Agent 07) — Scheduled Execution & Operations.
 * Uses idempotency keys so repeated cron triggers do not duplicate effects.
 */
export class AutomationService {
  private jobs: ScheduledJobRecord[] = [
    {
      id: 'job-daily-health',
      name: 'Daily Project Health Check',
      cron: '0 8 * * *',
      status: 'active',
    },
  ];
  private executedWindows = new Set<string>();

  constructor(
    private readonly gateway: SecurityGateway,
    private readonly quotaGuard: QuotaGuard,
  ) {}

  listJobs(): ScheduledJobRecord[] {
    return [...this.jobs];
  }

  createJob(name: string, cron: string): ScheduledJobRecord {
    const perm = this.gateway.checkPermission('automation', 'usage:read', 'automation.create_job');
    if (!perm.allowed) throw new Error(perm.reason);

    const job: ScheduledJobRecord = {
      id: `job-${crypto.randomUUID()}`,
      name,
      cron,
      status: 'active',
    };
    this.jobs.unshift(job);
    return job;
  }

  runJobIdempotent(jobId: string, windowKey: string): { executed: boolean; job?: ScheduledJobRecord } {
    const dedupKey = `${jobId}:${windowKey}`;
    if (this.executedWindows.has(dedupKey)) {
      return { executed: false };
    }

    const job = this.jobs.find((j) => j.id === jobId);
    if (!job || job.status !== 'active') {
      return { executed: false };
    }

    this.executedWindows.add(dedupKey);
    job.lastRunAt = new Date().toISOString();
    job.lastOutcome = 'ok';
    return { executed: true, job };
  }

  getOperationalSummary(): OperationalSummary {
    const usage = this.quotaGuard.getSnapshot();
    return {
      totalJobs: this.jobs.length,
      activeJobs: this.jobs.filter((j) => j.status === 'active').length,
      quotaStatus: usage.status,
      tokensUsed: usage.tokensUsed,
      tokenBudget: usage.tokenBudget,
      generatedAt: new Date().toISOString(),
    };
  }

  async getOperationalSummaryAsync(): Promise<OperationalSummary> {
    const usage = await this.quotaGuard.getSnapshotAsync();
    return {
      totalJobs: this.jobs.length,
      activeJobs: this.jobs.filter((j) => j.status === 'active').length,
      quotaStatus: usage.status,
      tokensUsed: usage.tokensUsed,
      tokenBudget: usage.tokenBudget,
      generatedAt: new Date().toISOString(),
    };
  }
}
