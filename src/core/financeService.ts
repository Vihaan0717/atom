import type { SecurityGateway } from './securityGateway';
import type { AgentId } from './types';

export interface FinanceTransaction {
  id: string;
  type: 'income' | 'expense';
  amountPaise: number;
  category: string;
  description: string;
  occurredOn: string;
  fingerprint: string;
}

export interface BudgetRecord {
  category: string;
  allocatedPaise: number;
}

export interface FinanceSummary {
  totalIncomePaise: number;
  totalExpensePaise: number;
  balancePaise: number;
  byCategory: Record<string, { spentPaise: number; allocatedPaise?: number; overBudget: boolean }>;
  recommendations: string[];
}

/**
 * Finance Guardian (Analyst Agent 05).
 * Uses deterministic integer minor units (paise) and enforces strict data isolation.
 */
export class FinanceService {
  private transactions: FinanceTransaction[] = [];
  private budgets = new Map<string, number>();

  constructor(private readonly gateway: SecurityGateway) {}

  private assertAnalystAccess(agentId: AgentId, resource: string): void {
    const perm = this.gateway.checkPermission(agentId, 'finance:read_isolated', resource);
    if (!perm.allowed) {
      throw new Error(perm.reason);
    }
  }

  addTransaction(
    agentId: AgentId,
    input: {
      type: 'income' | 'expense';
      amountPaise: number;
      category: string;
      description: string;
      occurredOn: string;
    },
  ): { added: boolean; transaction: FinanceTransaction } {
    this.assertAnalystAccess(agentId, 'finance.add');
    if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
      throw new Error('Amount must be a positive integer in minor units (paise).');
    }

    const fingerprint = `${input.type}:${input.amountPaise}:${input.category}:${input.occurredOn}:${input.description}`;
    const existing = this.transactions.find((t) => t.fingerprint === fingerprint);
    if (existing) {
      return { added: false, transaction: existing };
    }

    const tx: FinanceTransaction = {
      id: `tx-${crypto.randomUUID()}`,
      ...input,
      fingerprint,
    };
    this.transactions.unshift(tx);
    return { added: true, transaction: tx };
  }

  importCsv(agentId: AgentId, csvText: string): { imported: number; duplicates: number } {
    this.assertAnalystAccess(agentId, 'finance.csv_import');
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    let imported = 0;
    let duplicates = 0;

    for (const line of lines) {
      if (line.toLowerCase().startsWith('type,')) continue;
      const [type, amountStr, category, occurredOn, description] = line.split(',').map((s) => s.trim());
      if ((type !== 'income' && type !== 'expense') || !/^\d+$/.test(amountStr) || !/^\d{4}-\d{2}-\d{2}$/.test(occurredOn)) {
        throw new Error(`Invalid CSV row: '${line}'`);
      }
      const res = this.addTransaction(agentId, {
        type,
        amountPaise: Number(amountStr),
        category: category || 'general',
        description: description || 'CSV Import',
        occurredOn,
      });
      if (res.added) imported++;
      else duplicates++;
    }

    return { imported, duplicates };
  }

  setBudget(agentId: AgentId, category: string, allocatedPaise: number): void {
    this.assertAnalystAccess(agentId, 'finance.budget');
    if (!Number.isInteger(allocatedPaise) || allocatedPaise < 0) {
      throw new Error('Budget must be a non-negative integer in paise.');
    }
    this.budgets.set(category, allocatedPaise);
  }

  listTransactions(agentId: AgentId): FinanceTransaction[] {
    this.assertAnalystAccess(agentId, 'finance.list');
    return [...this.transactions];
  }

  /**
   * Approved summary for JARVIS — never exposes raw transaction descriptions/account details.
   */
  getApprovedSummary(): FinanceSummary {
    let totalIncomePaise = 0;
    let totalExpensePaise = 0;
    const byCategory: FinanceSummary['byCategory'] = {};

    for (const tx of this.transactions) {
      if (tx.type === 'income') {
        totalIncomePaise += tx.amountPaise;
      } else {
        totalExpensePaise += tx.amountPaise;
        if (!byCategory[tx.category]) {
          byCategory[tx.category] = { spentPaise: 0, overBudget: false };
        }
        byCategory[tx.category].spentPaise += tx.amountPaise;
      }
    }

    const recommendations: string[] = [];
    for (const [cat, allocated] of this.budgets.entries()) {
      if (!byCategory[cat]) {
        byCategory[cat] = { spentPaise: 0, allocatedPaise: allocated, overBudget: false };
      } else {
        byCategory[cat].allocatedPaise = allocated;
        byCategory[cat].overBudget = byCategory[cat].spentPaise > allocated;
        if (byCategory[cat].overBudget) {
          recommendations.push(`Category '${cat}' exceeded budget (${byCategory[cat].spentPaise} > ${allocated} paise).`);
        }
      }
    }

    return {
      totalIncomePaise,
      totalExpensePaise,
      balancePaise: totalIncomePaise - totalExpensePaise,
      byCategory,
      recommendations,
    };
  }
}
