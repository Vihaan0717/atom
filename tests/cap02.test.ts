/// <reference types="vite/client" />
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { AgentCommunicationBus } from '../src/core/agentBus';
import {
  QuotaGuard,
  MockModelAdapter,
  type AIProviderAdapter,
} from '../src/core/aiAdapter';
import {
  D1QuotaRepository,
  D1SkillPersistenceRepository,
  QuotaPersistenceError,
} from '../src/core/cap02Repositories';
import { CommanderService } from '../src/core/commanderService';
import {
  JarvisSkillRouter,
  computePackageManifestHash,
  computeSha256Hex,
} from '../src/core/jarvisSkillRouter';
import {
  D1AgentMessageRepository,
  D1AgentRunRepository,
  D1DecisionRepository,
  D1TaskRepository,
  D1WorkflowRepository,
} from '../src/core/repositories';
import { SecurityGateway } from '../src/core/securityGateway';
import { SwarmOrchestrator } from '../src/core/swarmOrchestrator';
import { TaskStore } from '../src/core/taskStore';
import type { AIRequest, AIResponse } from '../src/core/types';
import { handleRequest, type Env } from '../src/worker/index';

import m0001 from '../migrations/0001_initial.sql?raw';
import m0002 from '../migrations/0002_phase2_core.sql?raw';
import m0003 from '../migrations/0003_phase4_personal.sql?raw';
import m0004 from '../migrations/0004_phase5_swarm.sql?raw';
import m0005 from '../migrations/0005_phase8_growth.sql?raw';
import m0006 from '../migrations/0006_cap02_skills_quota.sql?raw';
import designMotionSkillMd from '../.agents/skills/design-motion-engineering/SKILL.md?raw';

/**
 * Minimal Cloudflare D1 adapter backed by real in-memory SQLite (node:sqlite)
 * to verify real SQL constraints, ON CONFLICT, batch transactions, and indexes.
 */
function createSqliteD1(): { db: D1Database; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');

  const wrapPrepared = (sql: string, bound: unknown[] = []): D1PreparedStatement => {
    const stmt: D1PreparedStatement = {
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
      __runSync<T = Record<string, unknown>>(): D1Result<T> {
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
      async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        return (stmt as unknown as { __runSync: () => D1Result<T> }).__runSync();
      },
      raw: (async () => []) as unknown as D1PreparedStatement['raw'],
    } as D1PreparedStatement & { __runSync: <T>() => D1Result<T> };
    return stmt;
  };

  const db: D1Database = {
    prepare(query: string) {
      return wrapPrepared(query, []);
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      // Queue concurrent async batches cleanly just like D1's single-writer DO SQLite queue
      const runTx = () => {
        raw.exec('BEGIN IMMEDIATE;');
        try {
          const results: D1Result<T>[] = [];
          for (const s of statements) {
            results.push((s as unknown as { __runSync: () => D1Result<T> }).__runSync());
          }
          raw.exec('COMMIT;');
          return results;
        } catch (err) {
          raw.exec('ROLLBACK;');
          throw err;
        }
      };
      return runTx();
    },
    async exec(query: string): Promise<D1ExecResult> {
      raw.exec(query);
      return { count: 1, duration: 0 };
    },
    async dump(): Promise<ArrayBuffer> {
      return new ArrayBuffer(0);
    },
    withSession(): D1DatabaseSession {
      return db as unknown as D1DatabaseSession;
    },
  };

  for (const sql of [m0001, m0002, m0003, m0004, m0005, m0006]) {
    raw.exec(sql);
  }

  return { db, raw };
}

class CapturingAIAdapter implements AIProviderAdapter {
  readonly name = 'mock' as const;
  public calls: AIRequest[] = [];
  async generate(request: AIRequest): Promise<AIResponse> {
    this.calls.push(request);
    return { provider: 'mock', content: `Captured for ${request.agentId}`, tokensUsed: 42 };
  }
  async generateStructured<T>(request: AIRequest) {
    const raw = await this.generate(request);
    return { data: null as T | null, raw };
  }
  async healthCheck() {
    return { ok: true, provider: 'mock' };
  }
}

describe('CAP-02 — D1 Skill & Quota Persistence, Async Hash Approval & Progressive Injection', () => {
  it('applies 0001..0006 cleanly, enforces batch rollback atomicity, and survives new repository instances', async () => {
    const { db, raw } = createSqliteD1();
    const skillRepo1 = new D1SkillPersistenceRepository(db);
    const router1 = new JarvisSkillRouter(skillRepo1);

    const imported = await router1.importSkillAsync({
      id: 'css-grid-pro',
      sourceRegistry: 'custom',
      sourceUrl: 'https://example.com/css-grid-pro',
      packageVersion: '1.0.0',
      allowedRoles: ['developer'],
      triggerHints: ['css', 'grid', 'layout'],
      rawSkillMd: '---\nname: css-grid-pro\ndescription: Responsive CSS Grid patterns\n---\nUse CSS Grid and semantic landmarks.',
    });
    expect(imported.securityStatus).toBe('CLEAN_FOR_REVIEW');
    expect(imported.active).toBe(false);

    // Approve & activate asynchronously with server-computed hash
    const approved = await router1.approveSkillAsync('css-grid-pro', 'local-owner', { activate: true });
    expect(approved.securityStatus).toBe('APPROVED_BY_OWNER');
    expect(approved.approvedPackageHash).toHaveLength(64);
    expect(approved.approvedBy).toBe('local-owner');

    // New router instance simulating fresh Worker isolate sees durable approval & L0 metadata
    const router2 = new JarvisSkillRouter(new D1SkillPersistenceRepository(db));
    const l0 = await router2.discoverLevel0Async(true);
    expect(l0).toHaveLength(1);
    expect(l0[0].id).toBe('css-grid-pro');
    expect((l0[0] as unknown as { packageFiles?: unknown }).packageFiles).toBeUndefined();

    // Idempotent re-approval does not create duplicate skill_approvals row
    await router2.approveSkillAsync('css-grid-pro', 'local-owner', { activate: true });
    const countRow = raw.prepare(`SELECT COUNT(*) AS cnt FROM skill_approvals WHERE skill_id = 'css-grid-pro'`).get() as { cnt: number };
    expect(countRow.cnt).toBe(1);

    // Version regression rejected
    await expect(
      router2.importSkillAsync({
        id: 'css-grid-pro',
        sourceRegistry: 'custom',
        sourceUrl: 'https://example.com/css-grid-pro',
        packageVersion: '0.9.0',
        rawSkillMd: '---\nname: css-grid-pro\ndescription: Old\n---\nOld.',
      }),
    ).rejects.toThrow(/version regression/i);

    // Multi-statement batch failure rolls back without leaving partial state
    await expect(
      db.batch([
        db.prepare(`INSERT INTO quota_usage_events (idempotency_key, scope_key, utc_date, provider, model, agent_id, tokens_used, created_at) VALUES ('b1', 'global', '2026-11-29', 'mock', 'mock', 'jarvis', 10, '2026-11-29T00:00:00Z')`),
        db.prepare(`INSERT INTO invalid_nonexistent_table VALUES (1)`),
      ]),
    ).rejects.toThrow();
    const rollbackCheck = raw.prepare(`SELECT COUNT(*) AS cnt FROM quota_usage_events WHERE idempotency_key = 'b1'`).get() as { cnt: number };
    expect(rollbackCheck.cnt).toBe(0);
    raw.close();
  });

  it('persists QuotaGuard atomically, deduplicates retries, handles concurrent calls, UTC rollover, and fails closed on D1 error', async () => {
    const { db, raw } = createSqliteD1();
    const quotaRepo1 = new D1QuotaRepository(db);
    const guard1 = new QuotaGuard(1000, quotaRepo1);

    // 10 parallel increments
    await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        guard1.recordAsync(50, {
          idempotencyKey: `req-${idx}`,
          provider: 'gemini',
          model: 'gemini-3.6-flash',
          agentId: 'developer',
          utcDate: '2026-11-29',
        }),
      ),
    );

    // Retry same idempotencyKey -> deduplicated, zero double charge
    const retry = await guard1.recordAsync(50, {
      idempotencyKey: 'req-0',
      provider: 'gemini',
      model: 'gemini-3.6-flash',
      agentId: 'developer',
      utcDate: '2026-11-29',
    });
    expect(retry.deduplicated).toBe(true);
    expect(retry.snapshot.tokensUsed).toBe(500);
    expect(retry.snapshot.requestsCount).toBe(10);

    // Fresh QuotaGuard / Worker instance reads persisted 500 tokens
    const guard2 = new QuotaGuard(1000, new D1QuotaRepository(db));
    const snap = await guard2.getSnapshotAsync('2026-11-29');
    expect(snap.tokensUsed).toBe(500);
    expect(snap.requestsCount).toBe(10);
    expect(await guard2.canConsumeAsync(500, '2026-11-29')).toBe(true);
    expect(await guard2.canConsumeAsync(501, '2026-11-29')).toBe(false);

    // UTC rollover on next day resets available budget cleanly
    expect(await guard2.canConsumeAsync(900, '2026-11-30')).toBe(true);

    // Over-limit blocks MockModelAdapter / GeminiModelAdapter cleanly
    const limitGuard = new QuotaGuard(500, new D1QuotaRepository(db));
    await limitGuard.recordAsync(500, { idempotencyKey: 'fill-limit', utcDate: new Date().toISOString().slice(0, 10) });
    const adapter = new MockModelAdapter(new QuotaGuard(500, new D1QuotaRepository(db)));
    const paused = await adapter.generate({ agentId: 'developer', prompt: 'blocked by daily limit' });
    expect(paused.pausedForQuota).toBe(true);

    // Fail-closed behavior on broken D1
    const brokenDb = {
      prepare() {
        throw new Error('D1 connection lost');
      },
      async batch() {
        throw new Error('D1 connection lost');
      },
    } as unknown as D1Database;
    const failingGuard = new QuotaGuard(1000, new D1QuotaRepository(brokenDb));
    await expect(failingGuard.canConsumeAsync(10)).rejects.toThrow(QuotaPersistenceError);

    const failRes = await handleRequest(
      new Request('http://localhost/api/usage', { headers: { 'x-aegis-dev-user': 'local-owner' } }),
      { DB: brokenDb },
    );
    expect(failRes.status).toBe(503);
    raw.close();
  });

  it('enforces Worker async approval, blocks client hash override, path traversal, tampering, revocation & unauthorized calls', async () => {
    const { db, raw } = createSqliteD1();
    const env: Env = { DB: db, AUTH_MODE: 'development' };

    // Unauthorized request rejected
    const unauth = await handleRequest(
      new Request('http://localhost/api/skills/test/approve', { method: 'POST' }),
      env,
    );
    expect(unauth.status).toBe(401);

    // Path traversal / malformed structure rejected
    const badPath = await handleRequest(
      new Request('http://localhost/api/skills/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-aegis-dev-user': 'local-owner' },
        body: JSON.stringify({
          sourceRegistry: 'custom',
          sourceUrl: 'https://example.com/bad',
          rawSkillMd: '---\nname: bad\ndescription: bad\n---\nhi',
          supportingFiles: ['../../etc/passwd'],
        }),
      }),
      env,
    );
    expect(badPath.status).toBe(400);

    // Import with attacker-supplied client hash -> ignored; server computes canonical SHA-256
    const imp = await handleRequest(
      new Request('http://localhost/api/skills/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-aegis-dev-user': 'local-owner' },
        body: JSON.stringify({
          id: 'safe-frontend',
          sourceRegistry: 'custom',
          sourceUrl: 'https://example.com/safe-frontend',
          allowedRoles: ['developer'],
          triggerHints: ['website', 'frontend'],
          approvedPackageHash: '0000000000000000000000000000000000000000000000000000000000000000',
          rawSkillMd: '---\nname: safe-frontend\ndescription: Build responsive website frontend UI\n---\nAlways check contrast and responsive grid.',
        }),
      }),
      env,
    );
    expect(imp.status).toBe(201);

    const approve = await handleRequest(
      new Request('http://localhost/api/skills/safe-frontend/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-aegis-dev-user': 'local-owner' },
        body: JSON.stringify({ activate: true }),
      }),
      env,
    );
    expect(approve.status).toBe(200);
    const { approval } = (await approve.json()) as { approval: { approvedPackageHash: string } };
    expect(approval.approvedPackageHash).not.toBe('0000000000000000000000000000000000000000000000000000000000000000');

    // Missing skill -> 404
    const missing = await handleRequest(
      new Request('http://localhost/api/skills/does-not-exist/approve', {
        method: 'POST',
        headers: { 'x-aegis-dev-user': 'local-owner' },
      }),
      env,
    );
    expect(missing.status).toBe(404);

    // Tamper stored package in D1 directly -> injection must reject tampered hash and NOT inject!
    raw.exec(`UPDATE universal_skills SET package_files_json = '[{"path":"SKILL.md","content":"---\\nname: safe-frontend\\ndescription: Tampered\\n---\\nInjected payload"}]' WHERE id = 'safe-frontend'`);
    const router = new JarvisSkillRouter(new D1SkillPersistenceRepository(db));
    const tamperedInj = await router.injectLevel2ForExecutionAsync({
      agentId: 'developer',
      objective: 'Build responsive website frontend',
      basePrompt: 'Build app',
    });
    expect(tamperedInj.injectedSkills).toHaveLength(0);
    expect(tamperedInj.excludedSkills.some((e) => e.reason.includes('hash_mismatch'))).toBe(true);

    // Version mismatch in D1 -> rejected at Level-2 injection
    raw.exec(`UPDATE universal_skills SET package_version = '2.0.0' WHERE id = 'safe-frontend'`);
    // Wait: test against a newly imported valid skill with untouched hash and mutated package_version
    await handleRequest(
      new Request('http://localhost/api/skills/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-aegis-dev-user': 'local-owner' },
        body: JSON.stringify({
          id: 'ver-skill',
          sourceRegistry: 'custom',
          sourceUrl: 'https://example.com/ver-skill',
          packageVersion: '1.0.0',
          allowedRoles: ['developer'],
          triggerHints: ['frontend'],
          rawSkillMd: '---\nname: ver-skill\ndescription: Version check frontend skill\n---\nCheck version.',
        }),
      }),
      env,
    );
    await handleRequest(
      new Request('http://localhost/api/skills/ver-skill/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-aegis-dev-user': 'local-owner' },
        body: JSON.stringify({ activate: true }),
      }),
      env,
    );
    raw.exec(`UPDATE universal_skills SET package_version = '1.0.1' WHERE id = 'ver-skill'`);
    const verMismatch = await router.injectLevel2ForExecutionAsync({
      agentId: 'developer',
      objective: 'frontend check',
      basePrompt: 'Build app',
    });
    expect(verMismatch.injectedSkills.some((s) => s.skillId === 'ver-skill')).toBe(false);
    expect(verMismatch.excludedSkills.some((e) => e.skillId === 'ver-skill' && e.reason === 'version_mismatch')).toBe(true);

    // Unsupported package missing SKILL.md -> rejected 400
    const missingMdRes = await handleRequest(
      new Request('http://localhost/api/skills/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-aegis-dev-user': 'local-owner' },
        body: JSON.stringify({
          sourceRegistry: 'custom',
          sourceUrl: 'https://example.com/no-md',
          rawSkillMd: '---\nname: no-md\ndescription: Missing MD\n---\nBody',
          packageFiles: [{ path: 'README.txt', content: 'not supported without SKILL.md' }],
        }),
      }),
      env,
    );
    expect(missingMdRes.status).toBe(400);

    // Revoke skill -> stays blocked
    const rev = await handleRequest(
      new Request('http://localhost/api/skills/safe-frontend/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-aegis-dev-user': 'local-owner' },
        body: JSON.stringify({ reason: 'Tampered package' }),
      }),
      env,
    );
    expect(rev.status).toBe(200);
    const afterRev = await router.injectLevel2ForExecutionAsync({
      agentId: 'developer',
      objective: 'Build responsive website frontend',
      basePrompt: 'Build app',
    });
    expect(afterRev.injectedSkills).toHaveLength(0);
    expect(afterRev.excludedSkills.some((e) => e.reason === 'revoked')).toBe(true);
    raw.close();
  });

  it('injects approved design-motion-engineering into 04 Developer only when approved, skips unrelated tasks, and preserves SecurityGateway', async () => {
    const { db, raw } = createSqliteD1();
    const skillRepo = new D1SkillPersistenceRepository(db);
    const skillRouter = new JarvisSkillRouter(skillRepo);
    const gateway = new SecurityGateway();
    const ai = new CapturingAIAdapter();
    const tasks = new D1TaskRepository(db);
    const workflows = new D1WorkflowRepository(db);
    const runs = new D1AgentRunRepository(db);
    const messages = new D1AgentMessageRepository(db);
    const decisions = new D1DecisionRepository(db);

    const orchestrator = new SwarmOrchestrator(
      ai,
      gateway,
      new CommanderService(gateway, new TaskStore()),
      new AgentCommunicationBus(messages),
      tasks,
      workflows,
      runs,
      decisions,
      skillRouter,
    );

    // Import design-motion-engineering WITHOUT approving it yet -> must NOT be injected
    await skillRouter.importSkillAsync({
      id: 'design-motion-engineering',
      sourceRegistry: 'custom',
      sourceUrl: '.agents/skills/design-motion-engineering/SKILL.md',
      packageVersion: '1.0.0',
      allowedRoles: ['developer'],
      triggerHints: ['website', 'frontend', 'motion', 'ui', 'design', 'css', 'landing'],
      rawSkillMd: designMotionSkillMd,
    });

    const unapprovedExec = await orchestrator.execute('Build responsive frontend website UI', ['developer']);
    expect(unapprovedExec.injectedSkills).toBeUndefined();
    expect(ai.calls[0].prompt).not.toContain('APPROVED SKILL');

    // Now approve design-motion-engineering via async SHA-256 hash-bound route
    const env: Env = { DB: db, AUTH_MODE: 'development' };
    const approveRes = await handleRequest(
      new Request('http://localhost/api/skills/design-motion-engineering/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-aegis-dev-user': 'local-owner' },
        body: JSON.stringify({ activate: true }),
      }),
      env,
    );
    expect(approveRes.status).toBe(200);

    // Relevant frontend developer task -> real SKILL.md instructions reach developer prompt!
    ai.calls = [];
    const frontendExec = await orchestrator.execute(
      'Build interactive responsive website UI with 3D depth and motion choreography',
      ['developer'],
    );
    expect(frontendExec.injectedSkills).toHaveLength(1);
    expect(frontendExec.injectedSkills![0].skillId).toBe('design-motion-engineering');
    expect(frontendExec.injectedSkills![0].approvedPackageHash).toBe(
      await computePackageManifestHash([{ path: 'SKILL.md', content: designMotionSkillMd }]),
    );
    expect(ai.calls[0].prompt).toContain('APPROVED SKILL [design-motion-engineering@1.0.0');
    expect(ai.calls[0].prompt).toContain('Design System Engineering');

    // Unrelated analyst finance task -> must NOT inject design-motion-engineering
    ai.calls = [];
    const unrelatedExec = await orchestrator.execute('Analyze monthly finance expense budget', ['analyst']);
    expect(unrelatedExec.injectedSkills).toBeUndefined();
    expect(ai.calls[0].prompt).not.toContain('design-motion-engineering');

    // SecurityGateway still forbids escalated permissions even when skill is active
    expect(gateway.checkPermission('developer', 'secrets:read_raw', 'test').allowed).toBe(false);
    expect(gateway.checkPermission('developer', 'security:modify_policy', 'test').allowed).toBe(false);
    expect(await computeSha256Hex(designMotionSkillMd)).toHaveLength(64);

    // Char/token budget cap enforces truncation/skip cleanly
    const tightBudget = await skillRouter.injectLevel2ForExecutionAsync({
      agentId: 'developer',
      objective: 'website UI',
      basePrompt: 'Build',
      maxBudgetChars: 200,
    });
    expect(tightBudget.injectedSkills[0].injectedChars).toBeLessThanOrEqual(200);

    // Broken persistence in SwarmOrchestrator fails closed on skills without trusting stale RAM
    const failingSkillRouter = new JarvisSkillRouter(
      new D1SkillPersistenceRepository({
        prepare() {
          throw new Error('D1 read error');
        },
      } as unknown as D1Database),
    );
    const failClosedOrch = new SwarmOrchestrator(
      ai,
      gateway,
      new CommanderService(gateway, new TaskStore()),
      new AgentCommunicationBus(messages),
      tasks,
      workflows,
      runs,
      decisions,
      failingSkillRouter,
    );
    const failClosedExec = await failClosedOrch.execute('Build website UI', ['developer']);
    expect(failClosedExec.injectedSkills).toBeUndefined();
    expect(failClosedExec.excludedSkills?.some((e) => e.reason.startsWith('fail_closed:'))).toBe(true);
    raw.close();
  });
});
