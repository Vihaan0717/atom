import type { SecurityGateway } from './securityGateway';

export interface ReminderRecord {
  id: string;
  title: string;
  dueAtIso: string;
  timezone: string;
  recurrence: 'none' | 'daily' | 'weekly';
  priority: 'low' | 'normal' | 'high';
  status: 'pending' | 'completed' | 'snoozed' | 'cancelled';
}

/**
 * Native AEGIS Reminder Engine (Asia/Kolkata default).
 */
export class ReminderService {
  private reminders: ReminderRecord[] = [];
  private executedWindows = new Set<string>();

  constructor(private readonly gateway: SecurityGateway) {}

  create(input: {
    title: string;
    dueAtIso: string;
    timezone?: string;
    recurrence?: 'none' | 'daily' | 'weekly';
    priority?: 'low' | 'normal' | 'high';
  }): ReminderRecord {
    const perm = this.gateway.checkPermission('jarvis', 'tasks:write', 'reminder.create');
    if (!perm.allowed) throw new Error(perm.reason);

    const record: ReminderRecord = {
      id: `rem-${crypto.randomUUID()}`,
      title: input.title,
      dueAtIso: input.dueAtIso,
      timezone: input.timezone ?? 'Asia/Kolkata',
      recurrence: input.recurrence ?? 'none',
      priority: input.priority ?? 'normal',
      status: 'pending',
    };
    this.reminders.unshift(record);
    return record;
  }

  parseNaturalLanguage(text: string): ReminderRecord {
    const lower = text.toLowerCase();
    const recurrence: ReminderRecord['recurrence'] = lower.includes('every sunday') || lower.includes('weekly')
      ? 'weekly'
      : lower.includes('every day') || lower.includes('daily')
        ? 'daily'
        : 'none';

    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    tomorrow.setHours(9, 0, 0, 0);

    return this.create({
      title: text.replace(/^remind me\s*/i, '').trim() || text,
      dueAtIso: tomorrow.toISOString(),
      recurrence,
    });
  }

  list(): ReminderRecord[] {
    return [...this.reminders];
  }

  complete(id: string): ReminderRecord | null {
    const r = this.reminders.find((i) => i.id === id);
    if (!r) return null;
    r.status = 'completed';
    return r;
  }

  snooze(id: string, minutes = 30): ReminderRecord | null {
    const r = this.reminders.find((i) => i.id === id);
    if (!r) return null;
    r.status = 'snoozed';
    r.dueAtIso = new Date(Date.parse(r.dueAtIso) + minutes * 60_000).toISOString();
    return r;
  }

  cancel(id: string): ReminderRecord | null {
    const r = this.reminders.find((i) => i.id === id);
    if (!r) return null;
    r.status = 'cancelled';
    return r;
  }

  evaluateDue(nowIso: string): ReminderRecord[] {
    const triggered: ReminderRecord[] = [];
    for (const r of this.reminders) {
      if (r.status !== 'pending' && r.status !== 'snoozed') continue;
      if (r.dueAtIso <= nowIso) {
        const key = `${r.id}:${r.dueAtIso}`;
        if (!this.executedWindows.has(key)) {
          this.executedWindows.add(key);
          triggered.push(r);
        }
      }
    }
    return triggered;
  }
}
