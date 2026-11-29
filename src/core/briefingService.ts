import type { CalendarService } from './calendarService';
import type { FinanceService } from './financeService';
import type { ReminderService } from './reminderService';
import type { TaskRepository } from './repositories';

export type BriefingType =
  | 'morning'
  | 'evening'
  | 'today_tasks'
  | 'weekly'
  | 'deadlines'
  | 'finance'
  | 'alerts';

export interface PersonalBriefing {
  type: BriefingType;
  generatedAt: string;
  timezone: string;
  verifiedFacts: string[];
  recommendations: string[];
}

export class BriefingService {
  constructor(
    private readonly calendar: CalendarService,
    private readonly reminders: ReminderService,
    private readonly finance: FinanceService,
    private readonly tasks: TaskRepository,
  ) {}

  async generate(type: BriefingType = 'morning', timezone = 'Asia/Kolkata'): Promise<PersonalBriefing> {
    const events = this.calendar.listEvents();
    const conflicts = this.calendar.detectConflicts();
    const pendingReminders = this.reminders.list().filter((r) => r.status === 'pending');
    const allTasks = await this.tasks.list();
    const pendingTasks = allTasks.filter((t) => t.status === 'pending' || t.status === 'in_progress');
    const financeSummary = this.finance.getApprovedSummary();

    const verifiedFacts: string[] = [
      `Calendar events tracked: ${events.length} (conflicts: ${conflicts.length}).`,
      `Pending reminders: ${pendingReminders.length}.`,
      `Active/pending tasks: ${pendingTasks.length}.`,
      `Approved finance summary: Income ₹${(financeSummary.totalIncomePaise / 100).toFixed(2)}, Expense ₹${(financeSummary.totalExpensePaise / 100).toFixed(2)}.`,
    ];

    const recommendations: string[] = [...financeSummary.recommendations];
    if (conflicts.length > 0) {
      recommendations.push(`Resolve ${conflicts.length} calendar schedule conflict(s).`);
    }
    if (pendingTasks.length > 0) {
      recommendations.push(`Focus on top priority task: "${pendingTasks[0].title}".`);
    }

    return {
      type,
      generatedAt: new Date().toISOString(),
      timezone,
      verifiedFacts,
      recommendations,
    };
  }
}
