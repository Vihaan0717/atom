export type ScheduleStatus = 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'CANCELLED';
export type ResearchJobStatus = 'QUEUED' | 'CLAIMED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';

export interface ResearchSchedule {
  scheduleId: string;
  researchTopic: string;
  frequency: 'daily' | 'weekly';
  timezone: string;
  maxJobsPerExecution: number;
  status: ScheduleStatus;
  createdAt: string;
}

export interface ResearchJob {
  jobId: string;
  scheduleId: string;
  topic: string;
  idempotencyKey: string;
  status: ResearchJobStatus;
  attemptCount: number;
  maxAttempts: number;
  createdAt: string;
}

export class ResearchSchedulerService {
  private schedules: ResearchSchedule[] = [];
  private jobs: ResearchJob[] = [];
  private seenKeys = new Set<string>();

  createSchedule(input: {
    researchTopic: string;
    frequency?: 'daily' | 'weekly';
    timezone?: string;
    activate?: boolean;
  }): ResearchSchedule {
    const rec: ResearchSchedule = {
      scheduleId: `rsch-${crypto.randomUUID()}`,
      researchTopic: input.researchTopic,
      frequency: input.frequency ?? 'weekly',
      timezone: input.timezone ?? 'Asia/Kolkata',
      maxJobsPerExecution: 1,
      status: input.activate ? 'ACTIVE' : 'DRAFT',
      createdAt: new Date().toISOString(),
    };
    this.schedules.unshift(rec);
    return rec;
  }

  pauseSchedule(scheduleId: string): ResearchSchedule | null {
    const s = this.schedules.find((i) => i.scheduleId === scheduleId);
    if (!s) return null;
    s.status = 'PAUSED';
    return s;
  }

  resumeSchedule(scheduleId: string): ResearchSchedule | null {
    const s = this.schedules.find((i) => i.scheduleId === scheduleId);
    if (!s) return null;
    s.status = 'ACTIVE';
    return s;
  }

  cancelSchedule(scheduleId: string): ResearchSchedule | null {
    const s = this.schedules.find((i) => i.scheduleId === scheduleId);
    if (!s) return null;
    s.status = 'CANCELLED';
    return s;
  }

  triggerDueJobs(windowKey: string): ResearchJob[] {
    const created: ResearchJob[] = [];
    for (const s of this.schedules) {
      if (s.status !== 'ACTIVE') continue;
      const idempotencyKey = `${s.scheduleId}:${windowKey}`;
      if (this.seenKeys.has(idempotencyKey)) continue;

      this.seenKeys.add(idempotencyKey);
      const job: ResearchJob = {
        jobId: `rjob-${crypto.randomUUID()}`,
        scheduleId: s.scheduleId,
        topic: s.researchTopic,
        idempotencyKey,
        status: 'QUEUED',
        attemptCount: 0,
        maxAttempts: 3,
        createdAt: new Date().toISOString(),
      };
      this.jobs.unshift(job);
      created.push(job);
    }
    return created;
  }

  listSchedules(): ResearchSchedule[] {
    return [...this.schedules];
  }

  listJobs(): ResearchJob[] {
    return [...this.jobs];
  }
}
