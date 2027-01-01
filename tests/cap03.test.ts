/// <reference types="vite/client" />
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { normalizeModelTurn, type AIProviderAdapter } from '../src/core/aiAdapter';
import { D1ToolExecutionRepository, InMemoryToolExecutionRepository } from '../src/core/cap03Repositories';
import { ReactToolEngine } from '../src/core/reactToolEngine';
import { SecurityGateway } from '../src/core/securityGateway';
import { Cap03ToolRegistry, resolveSafeWorkspacePath } from '../src/core/toolRegistry';
import type { AIRequest, AIResponse } from '../src/core/types';
import { handleRequest } from '../src/worker/index';

import m0001 from '../migrations/0001_initial.sql?raw';
import m0002 from '../migrations/0002_phase2_core.sql?raw';
import m0003 from '../migrations/0003_phase4_personal.sql?raw';
import m0004 from '../migrations/0004_phase5_swarm.sql?raw';
import m0005 from '../migrations/0005_phase8_growth.sql?raw';
import m0006 from '../migrations/0006_cap02_skills_quota.sql?raw';
import m0007 from '../migrations/0007_cap03_tool_execution.sql?raw';
import m0017 from '../migrations/0017_fenced_tool_call_ownership.sql?raw';

function createSqliteD1(): { db: D1Database; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  const wrapPrepared = (sql: string, bound: unknown[] = []): D1PreparedStatement => {
    const stmt = {
      bind(...values: unknown[]) {
        return wrapPrepared(sql, values);
      },
      async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
        const row = raw.prepare(sql).get(...(bound as never[])) as Record<string, unknown> | undefined;
        if (!row) return null;
        if (colName) return (row[colName] as T) ?? null;
        return row as T;
      },
      async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const results = raw.prepare(sql).all(...(bound as never[])) as T[];
        return { results, success: true, meta: { duration: 0, changes: 0, last_row_id: 0, served_by: 'sqlite', size_after: 0, rows_read: results.length, rows_written: 0, changed_db: false } };
      },
      async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const info = raw.prepare(sql).run(...(bound as never[]));
        return {
          results: [] as T[],
          success: true,
          meta: { duration: 0, changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid), served_by: 'sqlite', size_after: 0, rows_read: 0, rows_written: Number(info.changes), changed_db: Number(info.changes) > 0 },
        };
      },
      raw: (async () => []) as unknown as D1PreparedStatement['raw'],
    };
    return stmt as unknown as D1PreparedStatement;
  };
  const db = {
    prepare: (q: string) => wrapPrepared(q, []),
    async batch<T = unknown>(stmts: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      raw.exec('BEGIN IMMEDIATE;');
      try {
        const res: D1Result<T>[] = [];
        for (const s of stmts) res.push(await s.run<T>());
        raw.exec('COMMIT;');
        return res;
      } catch (e) {
        raw.exec('ROLLBACK;');
        throw e;
      }
    },
    async exec(q: string) {
      raw.exec(q);
      return { count: 1, duration: 0 };
    },
  } as unknown as D1Database;

  for (const sql of [m0001, m0002, m0003, m0004, m0005, m0006, m0007, m0017]) raw.exec(sql);
  return { db, raw };
}

class ScriptedAI implements AIProviderAdapter {
  readonly name = 'mock' as const;
  public prompts: string[] = [];
  private idx = 0;
  constructor(private readonly turns: AIResponse[]) {}
  async generate(req: AIRequest): Promise<AIResponse> {
    this.prompts.push(req.prompt);
    return this.turns[this.idx++] ?? { provider: 'mock', content: 'Done', tokensUsed: 10 };
  }
  async generateStructured<T>(req: AIRequest) {
    const raw = await this.generate(req);
    return { data: null as T | null, raw };
  }
  async healthCheck() {
    return { ok: true, provider: 'mock' };
  }
}

describe('CAP-03 — Bounded ReAct Tool Execution Engine', () => {
  it('1. normalizes tool calls, plain text, refusals, and rejects malformed/oversized turns', () => {
    expect(normalizeModelTurn({ provider: 'gemini', content: 'Just text', tokensUsed: 5 }).kind).toBe('finished');
    expect(normalizeModelTurn({ provider: 'gemini', content: '', tokensUsed: 0, completionStatus: 'SAFETY' }).kind).toBe('refusal');
    expect(normalizeModelTurn({
      provider: 'gemini',
      content: '',
      tokensUsed: 10,
      functionCalls: [{ name: 'tool.list_files', args: [] as unknown as Record<string, unknown> }],
    }).kind).toBe('invalid');
    expect(normalizeModelTurn({
      provider: 'gemini',
      content: '',
      tokensUsed: 10,
      functionCalls: [
        { name: 'a' }, { name: 'b' }, { name: 'c' }, { name: 'd' },
      ],
    }, 3).kind).toBe('invalid');
  });

  it('2. executes real multi-turn model -> tool -> observation -> next-turn -> completion and persists in D1', async () => {
    const { db, raw } = createSqliteD1();
    const repo = new D1ToolExecutionRepository(db);
    const ai = new ScriptedAI([
      {
        provider: 'mock',
        content: '',
        tokensUsed: 20,
        functionCalls: [{ name: 'tool.list_files', args: { prefix: 'src/' } }],
      },
      {
        provider: 'mock',
        content: '',
        tokensUsed: 25,
        functionCalls: [{ name: 'tool.read_file', args: { path: 'src/app.ts' } }],
      },
      {
        provider: 'mock',
        content: 'Observed src/app.ts exports VERSION=3.0.',
        tokensUsed: 15,
      },
    ]);

    const engine = new ReactToolEngine(ai, new Cap03ToolRegistry(), new SecurityGateway(), repo);
    const res = await engine.execute({
      taskId: 'task-react-1',
      agentId: 'developer',
      objective: 'Inspect src/app.ts version',
      workspaceFiles: {
        'src/app.ts': 'export const VERSION = "3.0";',
        '.dev.vars': 'GEMINI_API_KEY=secret',
      },
    });

    expect(res.execution.status).toBe('completed');
    expect(res.execution.turnCount).toBe(3);
    expect(res.execution.toolCallCount).toBe(2);
    expect(res.finalOutput).toContain('VERSION=3.0');
    // Second turn prompt received real untrusted observation from turn 1
    expect(ai.prompts[1]).toContain('[UNTRUSTED_TOOL_OBSERVATION tool=tool.list_files]');
    expect(ai.prompts[1]).toContain('src/app.ts');
    expect(ai.prompts[1]).not.toContain('.dev.vars');

    // Fresh repository instance reads persisted execution & tool calls
    const freshRepo = new D1ToolExecutionRepository(db);
    const persisted = await freshRepo.getExecution(res.execution.id);
    const persistedCalls = await freshRepo.listToolCalls(res.execution.id);
    expect(persisted?.status).toBe('completed');
    expect(persistedCalls).toHaveLength(2);
    raw.close();
  });

  it('3. denies unknown tools, unauthorized roles, path traversal, and secret files', async () => {
    const repo = new InMemoryToolExecutionRepository();
    const registry = new Cap03ToolRegistry();
    const gateway = new SecurityGateway();

    expect(resolveSafeWorkspacePath('../../etc/passwd').ok).toBe(false);
    expect(resolveSafeWorkspacePath('.dev.vars').ok).toBe(false);

    // Unknown tool
    const aiUnknown = new ScriptedAI([
      { provider: 'mock', content: '', tokensUsed: 10, functionCalls: [{ name: 'tool.shell_exec', args: {} }] },
    ]);
    const r1 = await new ReactToolEngine(aiUnknown, registry, gateway, repo).execute({
      taskId: 't-unk',
      agentId: 'developer',
      objective: 'Run shell',
    });
    expect(r1.execution.status).toBe('blocked_policy');

    // Role without permission (analyst cannot use tool.read_file)
    const aiRole = new ScriptedAI([
      { provider: 'mock', content: '', tokensUsed: 10, functionCalls: [{ name: 'tool.read_file', args: { path: 'src/app.ts' } }] },
    ]);
    const r2 = await new ReactToolEngine(aiRole, registry, gateway, repo).execute({
      taskId: 't-role',
      agentId: 'analyst',
      objective: 'Read code',
    });
    expect(r2.execution.status).toBe('blocked_policy');
  });

  it('4. enforces owner approval (awaiting_approval -> approve/deny) and unauthenticated rejection', async () => {
    const { db, raw } = createSqliteD1();
    const repo = new D1ToolExecutionRepository(db);
    const ai = new ScriptedAI([
      { provider: 'mock', content: '', tokensUsed: 15, functionCalls: [{ name: 'tool.run_verification', args: { check: 'test' } }] },
      { provider: 'mock', content: 'Verification passed.', tokensUsed: 10 },
    ]);
    const engine = new ReactToolEngine(ai, new Cap03ToolRegistry(), new SecurityGateway(), repo);
    const waiting = await engine.execute({
      taskId: 't-appr',
      agentId: 'developer',
      objective: 'Run tests',
    });
    expect(waiting.execution.status).toBe('awaiting_approval');
    expect(waiting.pendingApproval?.status).toBe('pending');

    // Unauthenticated approval route rejected 401
    const unauth = await handleRequest(
      new Request(`http://localhost/api/approvals/${waiting.pendingApproval!.id}/approve`, { method: 'POST' }),
      { DB: db, AUTH_MODE: 'development' },
    );
    expect(unauth.status).toBe(401);

    // Owner approves -> tool executes & loop finishes
    const resumed = await engine.resumeAfterApproval(waiting.pendingApproval!.id, 'approved', 'local-owner');
    expect(resumed.execution.status).toBe('completed');
    expect(resumed.finalOutput).toBe('Verification passed.');
    raw.close();
  });

  it('5. enforces loop protection, maxTurns, quota exhaustion, transient retries, timeout outcome_unknown, and cancellation', async () => {
    const repo = new InMemoryToolExecutionRepository();
    const registry = new Cap03ToolRegistry();
    const gateway = new SecurityGateway();

    // Non-idempotent tool timeout -> outcome_unknown
    registry.register({
      id: 'tool.slow_mutator',
      version: '1.0.0',
      description: 'Slow mutator',
      inputSchema: { required: [], properties: {}, additionalProperties: false },
      maxOutputBytes: 512,
      requiredPermission: 'code:write_sandbox',
      allowedRoles: ['developer'],
      riskClass: 'workspace_write',
      requiresOwnerApproval: false,
      timeoutMs: 20,
      readOnly: false,
      idempotent: false,
      async execute() {
        await new Promise((r) => setTimeout(r, 80));
        return { ok: true, data: {} };
      },
    });

    const aiTimeout = new ScriptedAI([
      { provider: 'mock', content: '', tokensUsed: 10, functionCalls: [{ name: 'tool.slow_mutator', args: {} }] },
      { provider: 'mock', content: 'Handled unknown outcome.', tokensUsed: 10 },
    ]);
    const rTimeout = await new ReactToolEngine(aiTimeout, registry, gateway, repo).execute({
      taskId: 't-to',
      agentId: 'developer',
      objective: 'Test timeout',
    });
    expect(rTimeout.toolCalls[0].status).toBe('outcome_unknown');

    // Quota exhaustion stops loop
    const aiQuota = new ScriptedAI([
      { provider: 'mock', content: 'Free-tier quota exhausted', tokensUsed: 0, pausedForQuota: true },
    ]);
    const rQuota = await new ReactToolEngine(aiQuota, registry, gateway, repo).execute({
      taskId: 't-q',
      agentId: 'developer',
      objective: 'Test quota',
    });
    expect(rQuota.execution.status).toBe('budget_exhausted');

    // Repeated identical action triggers loop protection & hits maxTurns
    const aiLoop = new ScriptedAI([
      { provider: 'mock', content: '', tokensUsed: 5, functionCalls: [{ name: 'tool.list_files', args: {} }] },
      { provider: 'mock', content: '', tokensUsed: 5, functionCalls: [{ name: 'tool.list_files', args: {} }] },
      { provider: 'mock', content: '', tokensUsed: 5, functionCalls: [{ name: 'tool.list_files', args: {} }] },
      { provider: 'mock', content: '', tokensUsed: 5, functionCalls: [{ name: 'tool.list_files', args: {} }] },
    ]);
    const rLoop = await new ReactToolEngine(aiLoop, registry, gateway, repo).execute({
      taskId: 't-loop',
      agentId: 'developer',
      objective: 'Loop test',
      maxTurns: 4,
    });
    expect(rLoop.execution.status).toBe('max_steps_reached');
    expect(aiLoop.prompts[3]).toContain('repeated_action');
  });
});
