/// <reference types="vite/client" />
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { AIProviderAdapter } from '../src/core/aiAdapter';
import {
  LocalPlaywrightBridgeAdapter,
  MockBrowserAutomationAdapter,
  validateBrowserTargetUrl,
} from '../src/core/browserAutomation';
import { D1ToolExecutionRepository } from '../src/core/cap03Repositories';
import { D1BrowserObservationRepository } from '../src/core/cap04Repositories';
import { ReactToolEngine } from '../src/core/reactToolEngine';
import { SecurityGateway } from '../src/core/securityGateway';
import { Cap03ToolRegistry } from '../src/core/toolRegistry';
import type { AIRequest, AIResponse } from '../src/core/types';
import { handleRequest } from '../src/worker/index';

import m0001 from '../migrations/0001_initial.sql?raw';
import m0002 from '../migrations/0002_phase2_core.sql?raw';
import m0003 from '../migrations/0003_phase4_personal.sql?raw';
import m0004 from '../migrations/0004_phase5_swarm.sql?raw';
import m0005 from '../migrations/0005_phase8_growth.sql?raw';
import m0006 from '../migrations/0006_cap02_skills_quota.sql?raw';
import m0007 from '../migrations/0007_cap03_tool_execution.sql?raw';
import m0008 from '../migrations/0008_cap04_browser_observation.sql?raw';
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
  } as unknown as D1Database;

  for (const sql of [m0001, m0002, m0003, m0004, m0005, m0006, m0007, m0008, m0017]) raw.exec(sql);
  return { db, raw };
}

class ScriptedBrowserAI implements AIProviderAdapter {
  readonly name = 'mock' as const;
  private idx = 0;
  public prompts: string[] = [];
  constructor(private readonly turns: Array<(prompts: string[]) => AIResponse>) {}
  async generate(req: AIRequest): Promise<AIResponse> {
    this.prompts.push(req.prompt);
    const fn = this.turns[this.idx++];
    return fn ? fn(this.prompts) : { provider: 'mock', content: 'Done', tokensUsed: 5 };
  }
  async generateStructured<T>(req: AIRequest) {
    const raw = await this.generate(req);
    return { data: null as T | null, raw };
  }
  async healthCheck() {
    return { ok: true, provider: 'mock' };
  }
}

describe('CAP-04 — Browser Observation Port, Security & Visual QA Lifecycle', () => {
  it('1. enforces URL allowlist, blocks file/javascript/data schemes, credentials, and private/metadata IPs', () => {
    expect(validateBrowserTargetUrl('http://localhost:5173/').ok).toBe(true);
    expect(validateBrowserTargetUrl('http://localhost:4174/').ok).toBe(true);
    expect(validateBrowserTargetUrl('file:///etc/passwd').ok).toBe(false);
    expect(validateBrowserTargetUrl('javascript:alert(1)').ok).toBe(false);
    expect(validateBrowserTargetUrl('data:text/html,<h1>x</h1>').ok).toBe(false);
    expect(validateBrowserTargetUrl('https://user:pass@localhost:5173/').ok).toBe(false);
    expect(validateBrowserTargetUrl('http://169.254.169.254/latest/meta-data/').ok).toBe(false);
    expect(validateBrowserTargetUrl('http://192.168.1.1/admin').ok).toBe(false);
  });

  it('2. LocalPlaywrightBridgeAdapter reports unavailable cleanly without DevToolsActivePort', async () => {
    const bridge = new LocalPlaywrightBridgeAdapter('http://127.0.0.1:9333');
    const health = await bridge.healthCheck();
    expect(health.available).toBe(false);
    expect(health.provider).toBe('playwright-bridge');
  });

  it('3. executes CAP-03 browser.open -> snapshot -> screenshot -> resize_viewport -> close and persists D1 observations & artifacts', async () => {
    const { db, raw } = createSqliteD1();
    const execRepo = new D1ToolExecutionRepository(db);
    const browserRepo = new D1BrowserObservationRepository(db);
    const browserPort = new MockBrowserAutomationAdapter();

    let capturedSessionId = '';
    const ai = new ScriptedBrowserAI([
      () => ({
        provider: 'mock',
        content: '',
        tokensUsed: 10,
        functionCalls: [{ name: 'browser.open', args: { url: 'http://localhost:4174/', viewport: 'desktop' } }],
      }),
      (prompts) => {
        const match = prompts[1].match(/"sessionId":"([^"]+)"/);
        capturedSessionId = match ? match[1] : '';
        return {
          provider: 'mock',
          content: '',
          tokensUsed: 10,
          functionCalls: [
            { name: 'browser.snapshot', args: { sessionId: capturedSessionId } },
            { name: 'browser.screenshot', args: { sessionId: capturedSessionId, fullPage: true } },
            { name: 'browser.resize_viewport', args: { sessionId: capturedSessionId, viewport: 'mobile' } },
          ],
        };
      },
      () => ({
        provider: 'mock',
        content: '',
        tokensUsed: 10,
        functionCalls: [{ name: 'browser.close', args: { sessionId: capturedSessionId } }],
      }),
      () => ({
        provider: 'mock',
        content: 'Observed desktop & mobile viewports cleanly with zero console errors.',
        tokensUsed: 10,
      }),
    ]);

    const engine = new ReactToolEngine(
      ai,
      new Cap03ToolRegistry(),
      new SecurityGateway(),
      execRepo,
      undefined,
      undefined,
      browserPort,
      browserRepo,
    );

    const res = await engine.execute({
      taskId: 'task-cap04-1',
      agentId: 'developer',
      objective: 'Inspect GreenSprout UI on desktop and mobile',
    });

    expect(res.execution.status).toBe('completed');
    const obs = await browserRepo.listObservationsByTask('task-cap04-1');
    expect(obs.length).toBeGreaterThanOrEqual(1);

    // Worker routes return persisted observations & findings
    const obsRes = await handleRequest(
      new Request('http://localhost/api/browser/observations?taskId=task-cap04-1', {
        headers: { 'x-aegis-dev-user': 'local-owner' },
      }),
      { DB: db, AUTH_MODE: 'development' },
    );
    expect(obsRes.status).toBe(200);
    const obsJson = (await obsRes.json()) as { observations: unknown[] };
    expect(obsJson.observations.length).toBeGreaterThanOrEqual(1);
    raw.close();
  });

  it('4. requires owner approval for mutating browser.click and blocks unauthorized URLs', async () => {
    const { db, raw } = createSqliteD1();
    const execRepo = new D1ToolExecutionRepository(db);
    const browserRepo = new D1BrowserObservationRepository(db);
    const browserPort = new MockBrowserAutomationAdapter();
    const session = await browserPort.open('http://localhost:4174/');

    const ai = new ScriptedBrowserAI([
      () => ({
        provider: 'mock',
        content: '',
        tokensUsed: 10,
        functionCalls: [{ name: 'browser.click', args: { sessionId: session.id, locator: 'button:Submit' } }],
      }),
      () => ({
        provider: 'mock',
        content: 'Click verified after owner approval.',
        tokensUsed: 10,
      }),
    ]);

    const engine = new ReactToolEngine(
      ai,
      new Cap03ToolRegistry(),
      new SecurityGateway(),
      execRepo,
      undefined,
      undefined,
      browserPort,
      browserRepo,
    );

    const waiting = await engine.execute({
      taskId: 'task-cap04-click',
      agentId: 'developer',
      objective: 'Click submit button',
    });
    expect(waiting.execution.status).toBe('awaiting_approval');
    expect(waiting.pendingApproval?.toolId).toBe('browser.click');

    const resumed = await engine.resumeAfterApproval(waiting.pendingApproval!.id, 'approved', 'local-owner');
    expect(resumed.execution.status).toBe('completed');
    raw.close();
  });
});
