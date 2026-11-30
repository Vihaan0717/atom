/**
 * Milestone A1: Adaptive Runtime Integration & Task State Machine Test Suite
 */
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { AIProviderAdapter } from '../src/core/aiAdapter';
import {
  AgentRuntimeCoordinator,
  InMemoryTaskLifecycleRepository,
} from '../src/core/agentRuntimeCoordinator';
import {
  D1TaskLifecycleRepository,
  D1ToolExecutionRepository,
  InMemoryToolExecutionRepository,
} from '../src/core/cap03Repositories';
import { ReactToolEngine } from '../src/core/reactToolEngine';
import { Cap03ToolRegistry } from '../src/core/toolRegistry';
import { SecurityGateway } from '../src/core/securityGateway';
import type { AIRequest, AIResponse } from '../src/core/types';
import { handleRequest, type Env } from '../src/worker/index';

import m0001 from '../migrations/0001_initial.sql?raw';
import m0002 from '../migrations/0002_phase2_core.sql?raw';
import m0003 from '../migrations/0003_phase4_personal.sql?raw';
import m0004 from '../migrations/0004_phase5_swarm.sql?raw';
import m0005 from '../migrations/0005_phase8_growth.sql?raw';
import m0006 from '../migrations/0006_cap02_skills_quota.sql?raw';
import m0007 from '../migrations/0007_cap03_tool_execution.sql?raw';
import m0008 from '../migrations/0008_cap04_browser_observation.sql?raw';
import m0009 from '../migrations/0009_cap06_evaluation.sql?raw';
import m0010 from '../migrations/0010_cap07_memory_knowledge.sql?raw';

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
        return {
          results,
          success: true,
          meta: {
            duration: 0,
            changes: 0,
            last_row_id: 0,
            served_by: 'sqlite',
            size_after: 0,
            rows_read: results.length,
            rows_written: 0,
            changed_db: false,
          },
        };
      },
      async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const info = raw.prepare(sql).run(...(bound as never[]));
        return {
          results: [] as T[],
          success: true,
          meta: {
            duration: 0,
            changes: Number(info.changes),
            last_row_id: Number(info.lastInsertRowid),
            served_by: 'sqlite',
            size_after: 0,
            rows_read: 0,
            rows_written: Number(info.changes),
            changed_db: Number(info.changes) > 0,
          },
        };
      },
    };
    return stmt as unknown as D1PreparedStatement;
  };

  const db = {
    prepare: (sql: string) => wrapPrepared(sql),
    exec: async (sql: string) => {
      raw.exec(sql);
      return { results: [], success: true, meta: {} } as unknown as D1ExecResult;
    },
    dump: async () => new ArrayBuffer(0),
    batch: async (stmts: D1PreparedStatement[]) => {
      const results = [];
      for (const s of stmts) results.push(await s.run());
      return results;
    },
  } as unknown as D1Database;

  return { db, raw };
}

function applyMigrations(raw: DatabaseSync) {
  for (const sql of [m0001, m0002, m0003, m0004, m0005, m0006, m0007, m0008, m0009, m0010]) {
    const adapted = sql
      .replace(
        /CREATE VIRTUAL TABLE.*?USING fts5\([^)]+\);/gs,
        `CREATE TABLE IF NOT EXISTS knowledge_chunks_fts (chunk_id TEXT, scope TEXT, heading_path TEXT, text_content TEXT);`,
      )
      .replace(/INSERT INTO knowledge_chunks_fts.*?;/gs, '');
    try {
      raw.exec(adapted);
    } catch {
      // Ignore idempotency
    }
  }
}

function makeMockAI(content: string, paused = false): AIProviderAdapter {
  return {
    name: 'mock',
    async generate(_req: AIRequest): Promise<AIResponse> {
      return {
        provider: 'mock',
        content,
        functionCalls: [],
        tokensUsed: 15,
        pausedForQuota: paused,
      };
    },
    async generateStructured<T>(_req: AIRequest) {
      return { data: null as T | null, raw: { provider: 'mock' as const, content, tokensUsed: 15, pausedForQuota: paused } };
    },
    async healthCheck() {
      return { ok: true, provider: 'mock' as const, latencyMs: 1 };
    },
  };
}

describe('Milestone A1: Adaptive Runtime Coordinator & Task State Machine', () => {
  it('A1-01: transitions through state machine lifecycle from RECEIVED to COMPLETED', async () => {
    const lifecycleRepo = new InMemoryTaskLifecycleRepository();
    const toolExecRepo = new InMemoryToolExecutionRepository();
    const reactEngine = new ReactToolEngine(
      makeMockAI('Operation verified and finished.'),
      new Cap03ToolRegistry(),
      new SecurityGateway(),
      toolExecRepo,
    );
    const coordinator = new AgentRuntimeCoordinator(reactEngine, lifecycleRepo);

    // Submit task
    const submitted = await coordinator.submitTask({
      taskId: 'task-a1-flow',
      agentId: 'developer',
      objective: 'Refactor UI components',
      preconditions: ['Git branch clean'],
      acceptanceCriteria: ['Tests green'],
    });

    expect(submitted.state).toBe('PLANNED');
    expect(submitted.preconditions).toContain('Git branch clean');

    // Execute task
    const { record, result } = await coordinator.executeTask('task-a1-flow');
    expect(record.state).toBe('COMPLETED');
    expect(record.finalOutput).toBe('Operation verified and finished.');
    expect(result?.execution.status).toBe('completed');
  });

  it('A1-02: transitions to RETRYING and ESCALATING when budget or execution fails', async () => {
    const lifecycleRepo = new InMemoryTaskLifecycleRepository();
    const toolExecRepo = new InMemoryToolExecutionRepository();
    // AI paused for quota forces budget_exhausted
    const reactEngine = new ReactToolEngine(
      makeMockAI('Quota exceeded', true),
      new Cap03ToolRegistry(),
      new SecurityGateway(),
      toolExecRepo,
    );
    const coordinator = new AgentRuntimeCoordinator(reactEngine, lifecycleRepo);

    await coordinator.submitTask({
      taskId: 'task-retry-escalate',
      agentId: 'research',
      objective: 'Perform web analysis',
      maxRetries: 1,
    });

    // Attempt 1 -> retryCount becomes 1, state RETRYING
    const attempt1 = await coordinator.executeTask('task-retry-escalate');
    expect(attempt1.record.state).toBe('RETRYING');
    expect(attempt1.record.retryCount).toBe(1);

    // Attempt 2 -> exceeds maxRetries (1), state ESCALATING
    const attempt2 = await coordinator.executeTask('task-retry-escalate');
    expect(attempt2.record.state).toBe('ESCALATING');
    expect(attempt2.record.errorDetails).toContain('Escalating to stronger tier');
  });

  it('A1-03: supports cancellation cleanly and prevents re-execution', async () => {
    const lifecycleRepo = new InMemoryTaskLifecycleRepository();
    const toolExecRepo = new InMemoryToolExecutionRepository();
    const reactEngine = new ReactToolEngine(
      makeMockAI('Done'),
      new Cap03ToolRegistry(),
      new SecurityGateway(),
      toolExecRepo,
    );
    const coordinator = new AgentRuntimeCoordinator(reactEngine, lifecycleRepo);

    await coordinator.submitTask({
      taskId: 'task-cancel-test',
      agentId: 'analyst',
      objective: 'Long financial run',
    });

    const cancelled = await coordinator.cancelTask('task-cancel-test', 'User requested abort');
    expect(cancelled?.state).toBe('CANCELLED');
    expect(cancelled?.errorDetails).toBe('User requested abort');

    // Attempt to execute cancelled task should be no-op
    const reExec = await coordinator.executeTask('task-cancel-test');
    expect(reExec.record.state).toBe('CANCELLED');
  });

  it('A1-04: persists lifecycle records to D1 and recovers across instances', async () => {
    const { db, raw } = createSqliteD1();
    applyMigrations(raw);

    const d1LifecycleRepo = new D1TaskLifecycleRepository(db);
    const toolExecRepo = new D1ToolExecutionRepository(db);
    const reactEngine = new ReactToolEngine(
      makeMockAI('D1 state confirmed.'),
      new Cap03ToolRegistry(),
      new SecurityGateway(),
      toolExecRepo,
    );
    const coordinator1 = new AgentRuntimeCoordinator(reactEngine, d1LifecycleRepo);

    await coordinator1.submitTask({
      taskId: 'task-d1-persist',
      agentId: 'developer',
      objective: 'Verify D1 persistence',
    });

    const executed = await coordinator1.executeTask('task-d1-persist');
    expect(executed.record.state).toBe('COMPLETED');

    // Simulate restart with fresh repository instance reading the same D1 DB
    const d1LifecycleRepo2 = new D1TaskLifecycleRepository(db);
    const recovered = await d1LifecycleRepo2.getRecord('task-d1-persist');
    expect(recovered).not.toBeNull();
    expect(recovered?.state).toBe('COMPLETED');
    expect(recovered?.objective).toBe('Verify D1 persistence');
    expect(recovered?.finalOutput).toBe('D1 state confirmed.');
  });

  it('A1-05: Worker API routes /api/runtime/tasks support task lifecycle operations', async () => {
    const { db, raw } = createSqliteD1();
    applyMigrations(raw);
    const env: Env = { DB: db, AUTH_MODE: 'development' };

    // 1. POST /api/runtime/tasks with autoExecute=true
    const submitReq = new Request('http://localhost/api/runtime/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-aegis-dev-user': 'local-owner' },
      body: JSON.stringify({
        taskId: 'task-worker-api',
        agentId: 'jarvis',
        objective: 'Test worker runtime endpoint',
        autoExecute: true,
      }),
    });
    const submitRes = await handleRequest(submitReq, env);
    expect(submitRes.status).toBe(201);
    const submitData = (await submitRes.json()) as { record: { state: string; taskId: string } };
    expect(submitData.record.taskId).toBe('task-worker-api');
    expect(submitData.record.state).toBe('COMPLETED');

    // 2. GET /api/runtime/tasks/:id
    const getReq = new Request('http://localhost/api/runtime/tasks/task-worker-api', {
      method: 'GET',
      headers: { 'x-aegis-dev-user': 'local-owner' },
    });
    const getRes = await handleRequest(getReq, env);
    expect(getRes.status).toBe(200);
    const getData = (await getRes.json()) as { record: { state: string } };
    expect(getData.record.state).toBe('COMPLETED');

    // 3. POST /api/runtime/tasks/:id/cancel
    const cancelReq = new Request('http://localhost/api/runtime/tasks/task-worker-api/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-aegis-dev-user': 'local-owner' },
      body: JSON.stringify({ reason: 'Test cancellation' }),
    });
    const cancelRes = await handleRequest(cancelReq, env);
    expect(cancelRes.status).toBe(200);
    const cancelData = (await cancelRes.json()) as { record: { state: string } };
    expect(cancelData.record.state).toBe('CANCELLED');
  });
});
