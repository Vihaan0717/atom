import { describe, expect, it, vi } from 'vitest';
import {
  computeBackoffDelayMs,
  D1MessageLifecycleStore,
  InMemoryMessageLifecycleStore,
  MessageLifecycleManager,
} from '../src/core/messageLifecycle';
import { AgentCommunicationBus } from '../src/core/agentBus';
import { InMemoryAgentMessageRepository } from '../src/core/repositories';

describe('Milestone 02.1 — Inter-Agent Message Lifecycle & Delivery Reliability', () => {
  it('computes bounded exponential backoff delays', () => {
    expect(computeBackoffDelayMs(1, 100, 500)).toBe(100);
    expect(computeBackoffDelayMs(2, 100, 500)).toBe(200);
    expect(computeBackoffDelayMs(3, 100, 500)).toBe(400);
    expect(computeBackoffDelayMs(4, 100, 500)).toBe(500);
  });

  it('transitions queued -> dispatched -> retry -> dead_lettered after maxRetries', async () => {
    const store = new InMemoryMessageLifecycleStore();
    const mgr = new MessageLifecycleManager(store, 100, 500);
    const t0 = 1_000_000;

    await mgr.enqueue({
      messageId: 'msg-1',
      idempotencyKey: 'idem-1',
      senderAgent: 'commander',
      receiverAgent: 'developer',
      deadlineAtMs: t0 + 60_000,
      maxRetries: 2,
      nowMs: t0,
    });

    await mgr.markDispatched('msg-1', t0 + 10);
    const retry1 = await mgr.recordFailure('msg-1', 'NETWORK_TIMEOUT', t0 + 20);
    expect(retry1.state).toBe('queued');
    expect(retry1.nextAttemptAtMs).toBe(t0 + 20 + 100);

    await mgr.markDispatched('msg-1', t0 + 150);
    const dead = await mgr.recordFailure('msg-1', 'NETWORK_TIMEOUT', t0 + 160);
    expect(dead.state).toBe('dead_lettered');
    expect((await store.listDeadLetters()).map((d) => d.messageId)).toEqual(['msg-1']);
  });

  it('recovers pending messages across separate manager instances and expires past-deadline ones', async () => {
    const store = new InMemoryMessageLifecycleStore();
    const mgr1 = new MessageLifecycleManager(store);
    const t0 = 2_000_000;

    await mgr1.enqueue({
      messageId: 'msg-live',
      idempotencyKey: 'idem-live',
      senderAgent: 'jarvis',
      receiverAgent: 'research',
      deadlineAtMs: t0 + 10_000,
      nowMs: t0,
    });
    await mgr1.enqueue({
      messageId: 'msg-old',
      idempotencyKey: 'idem-old',
      senderAgent: 'jarvis',
      receiverAgent: 'analyst',
      deadlineAtMs: t0 + 500,
      nowMs: t0,
    });

    const mgr2 = new MessageLifecycleManager(store);
    const recovered = await mgr2.recoverPending(t0 + 1_000);
    expect(recovered.ready.map((r) => r.messageId)).toEqual(['msg-live']);
    expect(recovered.expired.map((r) => r.messageId)).toEqual(['msg-old']);
  });

  it('executes specialist work exactly once under duplicate delivery', async () => {
    const store = new InMemoryMessageLifecycleStore();
    const mgr1 = new MessageLifecycleManager(store);
    const mgr2 = new MessageLifecycleManager(store);
    const specialistFn = vi.fn().mockResolvedValue('done');

    const [r1, r2] = await Promise.all([
      mgr1.executeIdempotently('idem-exec-1', 'developer', specialistFn),
      mgr2.executeIdempotently('idem-exec-1', 'developer', specialistFn),
    ]);

    expect(specialistFn).toHaveBeenCalledTimes(1);
    expect([r1.executed, r2.executed].filter(Boolean).length).toBe(1);

    // Duplicate delivery after completion is also blocked
    const r3 = await mgr1.executeIdempotently('idem-exec-1', 'developer', specialistFn);
    expect(r3.executed).toBe(false);
    expect(specialistFn).toHaveBeenCalledTimes(1);
  });

  it('allows retry when specialist throws after acquiring claim and recovers expired leases', async () => {
    const store = new InMemoryMessageLifecycleStore();
    const mgr = new MessageLifecycleManager(store);
    const t0 = 3_000_000;

    // 1. Throw after acquiring claim -> transitions to 'failed', retry succeeds
    const flaky = vi
      .fn()
      .mockRejectedValueOnce(new Error('TRANSIENT_FAILURE'))
      .mockResolvedValueOnce('recovered');

    await expect(
      mgr.executeIdempotently('idem-flaky', 'developer', flaky, { leaseOwner: 'w1', nowMs: t0 })
    ).rejects.toThrow('TRANSIENT_FAILURE');

    const retry = await mgr.executeIdempotently('idem-flaky', 'developer', flaky, {
      leaseOwner: 'w2',
      nowMs: t0 + 10,
    });
    expect(retry).toEqual({ executed: true, result: 'recovered' });

    // 2. Abandoned lease expires -> second worker takes over
    const claimed = await store.claimExecution('idem-lease', 'research', 'dead-worker', t0, 1000);
    expect(claimed).toBe(true);
    const blockedBeforeExpiry = await store.claimExecution('idem-lease', 'research', 'live-worker', t0 + 500, 1000);
    expect(blockedBeforeExpiry).toBe(false);
    const takenOverAfterExpiry = await store.claimExecution('idem-lease', 'research', 'live-worker', t0 + 1500, 1000);
    expect(takenOverAfterExpiry).toBe(true);
  });

  it('enforces valid state transitions and redriveDeadLetter', async () => {
    const store = new InMemoryMessageLifecycleStore();
    const mgr = new MessageLifecycleManager(store);
    const t0 = 4_000_000;

    await mgr.enqueue({
      messageId: 'msg-trans',
      idempotencyKey: 'idem-trans',
      senderAgent: 'jarvis',
      receiverAgent: 'analyst',
      deadlineAtMs: t0 + 10_000,
      maxRetries: 1,
      nowMs: t0,
    });
    await mgr.markDispatched('msg-trans', t0 + 10);
    await mgr.markAcknowledged('msg-trans', t0 + 20);
    await expect(mgr.markDispatched('msg-trans', t0 + 30)).rejects.toThrow(/Invalid lifecycle transition/);

    await mgr.enqueue({
      messageId: 'msg-dlq',
      idempotencyKey: 'idem-dlq',
      senderAgent: 'jarvis',
      receiverAgent: 'analyst',
      deadlineAtMs: t0 + 10_000,
      maxRetries: 1,
      nowMs: t0,
    });
    await mgr.markDispatched('msg-dlq', t0 + 10);
    await mgr.recordFailure('msg-dlq', 'ERR', t0 + 20);
    await expect(mgr.markDispatched('msg-dlq', t0 + 30)).rejects.toThrow(/Invalid lifecycle transition/);
    await expect(mgr.markAcknowledged('msg-dlq', t0 + 30)).rejects.toThrow(/Invalid lifecycle transition/);

    const redriven = await mgr.redriveDeadLetter('msg-dlq', t0 + 40);
    expect(redriven.state).toBe('queued');
  });

  it('persists lifecycle & concurrent recovery across D1MessageLifecycleStore instances on SQLite', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const { DatabaseSync } = await import('node:sqlite');

    const db = new DatabaseSync(':memory:');
    db.exec(readFileSync(resolve(process.cwd(), 'migrations/0016_message_lifecycle.sql'), 'utf8'));

    const sqliteD1 = {
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            return {
              async run() {
                const info = db.prepare(sql).run(...(args as never[]));
                return { meta: { changes: Number(info.changes ?? 0) } };
              },
              async all() {
                return { results: db.prepare(sql).all(...(args as never[])) };
              },
            };
          },
          async all() {
            return { results: db.prepare(sql).all() };
          },
        };
      },
    } as unknown as D1Database;

    const store1 = new D1MessageLifecycleStore(sqliteD1);
    const mgr1 = new MessageLifecycleManager(store1);
    const t0 = 5_000_000;

    await mgr1.enqueue({
      messageId: 'msg-d1-1',
      idempotencyKey: 'idem-d1-1',
      senderAgent: 'commander',
      receiverAgent: 'developer',
      deadlineAtMs: t0 + 60_000,
      nowMs: t0,
    });

    const store2 = new D1MessageLifecycleStore(sqliteD1);
    const store3 = new D1MessageLifecycleStore(sqliteD1);
    const mgr2 = new MessageLifecycleManager(store2);
    const mgr3 = new MessageLifecycleManager(store3);

    const [rec2, rec3] = await Promise.all([
      mgr2.recoverPending(t0 + 100, 'worker-A', 30_000),
      mgr3.recoverPending(t0 + 100, 'worker-B', 30_000),
    ]);
    expect(rec2.ready.length + rec3.ready.length).toBe(1);

    // AgentCommunicationBus integration tracks queued -> dispatched
    const bus = new AgentCommunicationBus(new InMemoryAgentMessageRepository(), mgr2);
    const dispatched = await bus.dispatch({
      messageId: 'msg-bus-1',
      taskId: 'task-bus-1',
      workflowId: 'wf-bus-1',
      senderAgent: 'commander',
      receiverAgent: 'developer',
      messageType: 'task.assigned',
      payload: { step: 1 },
    });
    expect(dispatched.saved).toBe(true);
    const persisted = await store3.get('msg-bus-1');
    expect(persisted?.state).toBe('dispatched');
    db.close();
  });

  it('enforces D1 execution-claim concurrency, lease takeover, and stale-owner rejection on SQLite', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const { DatabaseSync } = await import('node:sqlite');

    const db = new DatabaseSync(':memory:');
    db.exec(readFileSync(resolve(process.cwd(), 'migrations/0016_message_lifecycle.sql'), 'utf8'));

    const sqliteD1 = {
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            return {
              async run() {
                const info = db.prepare(sql).run(...(args as never[]));
                return { meta: { changes: Number(info.changes ?? 0) } };
              },
              async all() {
                return { results: db.prepare(sql).all(...(args as never[])) };
              },
            };
          },
          async all() {
            return { results: db.prepare(sql).all() };
          },
        };
      },
    } as unknown as D1Database;

    const s1 = new D1MessageLifecycleStore(sqliteD1);
    const s2 = new D1MessageLifecycleStore(sqliteD1);
    const t0 = 6_000_000;

    // Concurrent claimExecution from separate D1 store instances
    const [c1, c2] = await Promise.all([
      s1.claimExecution('idem-d1-claim', 'developer', 'worker-1', t0, 1000),
      s2.claimExecution('idem-d1-claim', 'developer', 'worker-2', t0, 1000),
    ]);
    expect([c1, c2].filter(Boolean).length).toBe(1);

    // Expired lease allows takeover by worker-new
    const takenOver = await s2.claimExecution('idem-d1-claim', 'developer', 'worker-new', t0 + 1500, 1000);
    expect(takenOver).toBe(true);

    // Old lease owner cannot complete or fail after takeover
    await s1.completeExecution('idem-d1-claim', 'developer', 'worker-1', t0 + 1600);
    await s1.failExecution('idem-d1-claim', 'developer', 'worker-2', t0 + 1600);
    const rowAfterStale = db
      .prepare("SELECT status, lease_owner FROM execution_claims WHERE claim_key = 'developer:idem-d1-claim'")
      .get() as { status: string; lease_owner: string };
    expect(rowAfterStale.status).toBe('claimed');
    expect(rowAfterStale.lease_owner).toBe('worker-new');

    // New owner completes -> cannot be reclaimed
    await s2.completeExecution('idem-d1-claim', 'developer', 'worker-new', t0 + 1700);
    expect(await s1.claimExecution('idem-d1-claim', 'developer', 'worker-3', t0 + 5000, 1000)).toBe(false);
    db.close();
  });

  it('reconciles AgentCommunicationBus partial dispatch failure on retry and runs bounded scheduled recovery', async () => {
    const store = new InMemoryMessageLifecycleStore();
    const mgr = new MessageLifecycleManager(store);
    const bus = new AgentCommunicationBus(new InMemoryAgentMessageRepository(), mgr);

    const markSpy = vi.spyOn(mgr, 'markDispatched').mockRejectedValueOnce(new Error('TRANSIENT_DISPATCH_ERR'));
    await expect(
      bus.dispatch({
        messageId: 'msg-reconcile-1',
        taskId: 'task-r1',
        workflowId: 'wf-r1',
        senderAgent: 'commander',
        receiverAgent: 'developer',
        messageType: 'task.assigned',
        payload: { step: 1 },
        idempotencyKey: 'idem-reconcile-1',
      })
    ).rejects.toThrow('TRANSIENT_DISPATCH_ERR');
    markSpy.mockRestore();

    // Retry reconciles lifecycle to dispatched
    const retry = await bus.dispatch({
      messageId: 'msg-reconcile-1',
      taskId: 'task-r1',
      workflowId: 'wf-r1',
      senderAgent: 'commander',
      receiverAgent: 'developer',
      messageType: 'task.assigned',
      payload: { step: 1 },
      idempotencyKey: 'idem-reconcile-1',
    });
    expect(retry.saved).toBe(false);
    expect((await mgr.get('msg-reconcile-1'))?.state).toBe('dispatched');

    // Scheduled recovery fails closed in production without DB
    const { runScheduledLifecycleRecovery } = await import('../src/worker/index');
    await expect(runScheduledLifecycleRecovery({ AEGIS_ENV: 'production' })).rejects.toThrow(/BLOCKED_CONFIGURATION/);
  });

  it('enforces batch limit at D1 claim time, renews active leases, and rejects stale-owner renewal', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const { DatabaseSync } = await import('node:sqlite');

    const db = new DatabaseSync(':memory:');
    db.exec(readFileSync(resolve(process.cwd(), 'migrations/0016_message_lifecycle.sql'), 'utf8'));

    const sqliteD1 = {
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            return {
              async run() {
                const info = db.prepare(sql).run(...(args as never[]));
                return { meta: { changes: Number(info.changes ?? 0) } };
              },
              async all() {
                return { results: db.prepare(sql).all(...(args as never[])) };
              },
            };
          },
          async all() {
            return { results: db.prepare(sql).all() };
          },
        };
      },
    } as unknown as D1Database;

    const store = new D1MessageLifecycleStore(sqliteD1);
    const mgr = new MessageLifecycleManager(store);
    const t0 = 7_000_000;

    // 25 eligible records -> batch limit 20 claims only 20, leaving 5 unleased
    for (let i = 0; i < 25; i++) {
      await mgr.enqueue({
        messageId: `msg-batch-${i}`,
        idempotencyKey: `idem-batch-${i}`,
        senderAgent: 'commander',
        receiverAgent: 'developer',
        deadlineAtMs: t0 + 60_000,
        nowMs: t0,
      });
    }

    const redelivered: string[] = [];
    const batchRes = await mgr.runRecoveryBatch(t0 + 100, 'worker-batch', 20, async (rec) => {
      redelivered.push(rec.messageId);
    });
    expect(batchRes.redispatched).toBe(20);
    expect(redelivered.length).toBe(20);

    const unleasedRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM message_lifecycle WHERE lease_owner IS NULL')
      .get() as { cnt: number };
    expect(unleasedRow.cnt).toBe(5);

    // Lease renewal succeeds for current owner, fails for stale owner after takeover
    expect(await store.claimExecution('idem-renew', 'developer', 'owner-1', t0, 1000)).toBe(true);
    expect(await store.renewExecution('idem-renew', 'developer', 'owner-1', t0 + 500, 1000)).toBe(true);
    expect(await store.claimExecution('idem-renew', 'developer', 'owner-2', t0 + 2000, 1000)).toBe(true);
    expect(await store.renewExecution('idem-renew', 'developer', 'owner-1', t0 + 2100, 1000)).toBe(false);
    db.close();
  });

  it('aborts and throws LEASE_LOST when heartbeat renewal fails after lease takeover', async () => {
    const store = new InMemoryMessageLifecycleStore();
    const mgr = new MessageLifecycleManager(store);
    const t0 = 8_000_000;

    let notifyLost!: () => void;
    const lostPromise = new Promise<void>((r) => {
      notifyLost = r;
    });
    const reasons: string[] = [];

    // Force renewal to fail (simulating takeover)
    vi.spyOn(store, 'renewExecution').mockResolvedValue(false);

    await expect(
      mgr.executeIdempotently(
        'idem-lost',
        'developer',
        async (signal) => {
          await lostPromise;
          expect(signal.aborted).toBe(true);
          return 'should-not-succeed';
        },
        {
          leaseOwner: 'stale-owner',
          nowMs: t0,
          leaseDurationMs: 150,
          heartbeatIntervalMs: 20,
          onLeaseLost: (reason) => {
            reasons.push(reason);
            notifyLost();
          },
        }
      )
    ).rejects.toThrow(/LEASE_LOST/);

    expect(reasons.length).toBe(1);
  });

  it('reconciles completed execution claims to acknowledged without repeating work on scheduled recovery', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const { DatabaseSync } = await import('node:sqlite');
    const { runScheduledLifecycleRecovery } = await import('../src/worker/index');

    const db = new DatabaseSync(':memory:');
    db.exec(readFileSync(resolve(process.cwd(), 'migrations/0016_message_lifecycle.sql'), 'utf8'));

    const sqliteD1 = {
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            return {
              async run() {
                const info = db.prepare(sql).run(...(args as never[]));
                return { meta: { changes: Number(info.changes ?? 0) } };
              },
              async all() {
                return { results: db.prepare(sql).all(...(args as never[])) };
              },
            };
          },
          async all() {
            return { results: db.prepare(sql).all() };
          },
        };
      },
    } as unknown as D1Database;

    const store = new D1MessageLifecycleStore(sqliteD1);
    const mgr = new MessageLifecycleManager(store);
    const t0 = 9_000_000;

    // Simulate execution completing and claiming 'completed', then crashing before markAcknowledged
    await mgr.enqueue({
      messageId: 'msg-crash-ack',
      idempotencyKey: 'idem-crash-ack',
      senderAgent: 'commander',
      receiverAgent: 'developer',
      deadlineAtMs: t0 + 60_000,
      nowMs: t0,
    });
    await mgr.markDispatched('msg-crash-ack', t0 + 10);
    await store.claimExecution('idem-crash-ack', 'developer', 'crashed-worker', t0 + 20, 10_000);
    await store.completeExecution('idem-crash-ack', 'developer', 'crashed-worker', t0 + 30);

    const onExecuteRecovered = vi.fn();
    const recRes = await runScheduledLifecycleRecovery(
      { AEGIS_ENV: 'development', DB: sqliteD1 },
      t0 + 100,
      20,
      onExecuteRecovered
    );

    expect(recRes.reconciled).toBe(1);
    expect(recRes.redispatched).toBe(0);
    expect(onExecuteRecovered).not.toHaveBeenCalled();
    expect((await store.get('msg-crash-ack'))?.state).toBe('acknowledged');
    db.close();
  });

  it('aborts GeminiModelAdapter fetch when caller AbortSignal aborts', async () => {
    const { GeminiModelAdapter } = await import('../src/core/aiAdapter');

    let capturedSignal: AbortSignal | undefined;
    let notifyFetch!: () => void;
    const fetchCalled = new Promise<void>((r) => {
      notifyFetch = r;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
        capturedSignal = init?.signal ?? undefined;
        notifyFetch();
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      })
    );

    const adapter = new GeminiModelAdapter(
      { apiKey: 'test-gemini-key', model: 'gemini-2.0-flash' },
      {
        canConsumeAsync: async () => ({ allowed: true, snapshot: { remaining: 50000 } }),
        recordUsageAsync: async () => ({}),
      } as never
    );
    const ac = new AbortController();
    const pending = adapter.generate({
      agentId: 'developer',
      prompt: 'Analyze code',
      signal: ac.signal,
    });

    await fetchCalled;
    ac.abort();
    await expect(pending).rejects.toMatchObject({
      details: {
        errorCode: 'REQUEST_CANCELLED',
        retryable: false,
      },
    });
    expect(capturedSignal?.aborted).toBe(true);
    vi.unstubAllGlobals();
  });

  it('fails closed in scheduled recovery when original message context is missing', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const { DatabaseSync } = await import('node:sqlite');
    const { runScheduledLifecycleRecovery } = await import('../src/worker/index');

    const db = new DatabaseSync(':memory:');
    db.exec(readFileSync(resolve(process.cwd(), 'migrations/0016_message_lifecycle.sql'), 'utf8'));
    db.exec(`CREATE TABLE IF NOT EXISTS agent_messages (
      id TEXT PRIMARY KEY, task_id TEXT NOT NULL, workflow_id TEXT NOT NULL,
      sender_agent TEXT NOT NULL, receiver_agent TEXT NOT NULL, message_type TEXT NOT NULL,
      payload_json TEXT NOT NULL, status TEXT NOT NULL, correlation_id TEXT NOT NULL,
      idempotency_key TEXT NOT NULL, created_at TEXT NOT NULL, delivered_at TEXT
    );`);

    const sqliteD1 = {
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            return {
              async run() {
                const info = db.prepare(sql).run(...(args as never[]));
                return { meta: { changes: Number(info.changes ?? 0) } };
              },
              async all() {
                return { results: db.prepare(sql).all(...(args as never[])) };
              },
              async first() {
                return db.prepare(sql).get(...(args as never[])) ?? null;
              },
            };
          },
          async all() {
            return { results: db.prepare(sql).all() };
          },
        };
      },
    } as unknown as D1Database;

    const store = new D1MessageLifecycleStore(sqliteD1);
    const mgr = new MessageLifecycleManager(store);
    const t0 = 10_000_000;

    await mgr.enqueue({
      messageId: 'msg-missing-ctx',
      idempotencyKey: 'idem-missing-ctx',
      senderAgent: 'commander',
      receiverAgent: 'developer',
      deadlineAtMs: t0 + 60_000,
      nowMs: t0,
    });

    const res = await runScheduledLifecycleRecovery({ AEGIS_ENV: 'development', DB: sqliteD1 }, t0 + 100, 20);
    expect(res.redispatched).toBe(0);
    expect(res.failed).toBe(1);
    expect((await store.get('msg-missing-ctx'))?.state).toBe('queued');
    db.close();
  });

  it('does not undo acknowledgement when runRecoveryBatch acknowledges a queued message', async () => {
    const store = new InMemoryMessageLifecycleStore();
    const mgr = new MessageLifecycleManager(store);
    const t0 = 11_000_000;

    await mgr.enqueue({
      messageId: 'msg-ack-in-batch',
      idempotencyKey: 'idem-ack-in-batch',
      senderAgent: 'commander',
      receiverAgent: 'developer',
      deadlineAtMs: t0 + 60_000,
      nowMs: t0,
    });

    const res = await mgr.runRecoveryBatch(t0 + 100, 'worker-ack', 20, async (rec) => {
      await mgr.markAcknowledged(rec.messageId, t0 + 110);
    });

    expect(res.redispatched).toBe(1);
    expect(res.failed).toBe(0);
    expect((await store.get('msg-ack-in-batch'))?.state).toBe('acknowledged');
  });

  it('never reopens an acknowledged record on recordFailure and aborts ReactToolEngine on signal', async () => {
    const store = new InMemoryMessageLifecycleStore();
    const mgr = new MessageLifecycleManager(store);
    const t0 = 12_000_000;

    await mgr.enqueue({
      messageId: 'msg-ack-immutable',
      idempotencyKey: 'idem-ack-immutable',
      senderAgent: 'commander',
      receiverAgent: 'developer',
      deadlineAtMs: t0 + 60_000,
      nowMs: t0,
    });
    await mgr.markDispatched('msg-ack-immutable', t0 + 10);
    await mgr.markAcknowledged('msg-ack-immutable', t0 + 20);
    const afterFail = await mgr.recordFailure('msg-ack-immutable', 'LATE_ERROR', t0 + 30);
    expect(afterFail.state).toBe('acknowledged');

    const { ReactToolEngine } = await import('../src/core/reactToolEngine');
    const ac = new AbortController();
    ac.abort();

    const execRecord = {
      id: 'exec-abort-1',
      taskId: 'task-abort-1',
      agentId: 'developer',
      status: 'running',
      turnCount: 0,
      toolCallCount: 0,
      tokensUsed: 0,
    };
    const mockRepo = {
      createExecution: vi.fn().mockResolvedValue(execRecord),
      getExecution: vi.fn().mockResolvedValue(execRecord),
      updateExecution: vi.fn().mockResolvedValue({ ...execRecord, status: 'cancelled' }),
      listToolCalls: vi.fn().mockResolvedValue([]),
    };
    const mockAi = { generate: vi.fn() };
    const engine = new ReactToolEngine(
      mockAi as never,
      { listForAgent: vi.fn().mockReturnValue([]) } as never,
      { checkPermission: vi.fn().mockReturnValue({ allowed: true }) } as never,
      mockRepo as never
    );

    const execRes = await engine.execute({
      taskId: 'task-abort-1',
      agentId: 'developer',
      objective: 'Should abort immediately',
      memoryEnabled: false,
      signal: ac.signal,
    });
    expect(execRes.execution.status).toBe('cancelled');
    expect(mockAi.generate).not.toHaveBeenCalled();
  });

  it('atomically prevents recordFailure from overwriting acknowledged state on SQLite', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const { DatabaseSync } = await import('node:sqlite');

    const db = new DatabaseSync(':memory:');
    db.exec(readFileSync(resolve(process.cwd(), 'migrations/0016_message_lifecycle.sql'), 'utf8'));

    const sqliteD1 = {
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            return {
              async run() {
                const info = db.prepare(sql).run(...(args as never[]));
                return { meta: { changes: Number(info.changes ?? 0) } };
              },
              async all() {
                return { results: db.prepare(sql).all(...(args as never[])) };
              },
            };
          },
          async all() {
            return { results: db.prepare(sql).all() };
          },
        };
      },
    } as unknown as D1Database;

    const store = new D1MessageLifecycleStore(sqliteD1);
    const mgr = new MessageLifecycleManager(store);
    const t0 = 13_000_000;

    await mgr.enqueue({
      messageId: 'msg-atomic-ack',
      idempotencyKey: 'idem-atomic-ack',
      senderAgent: 'commander',
      receiverAgent: 'developer',
      deadlineAtMs: t0 + 60_000,
      nowMs: t0,
    });
    await mgr.markDispatched('msg-atomic-ack', t0 + 10);
    await mgr.markAcknowledged('msg-atomic-ack', t0 + 20);

    const overwritten = await store.updateIfNotAcknowledged({
      messageId: 'msg-atomic-ack',
      idempotencyKey: 'idem-atomic-ack',
      senderAgent: 'commander',
      receiverAgent: 'developer',
      state: 'queued',
      attempts: 1,
      maxRetries: 3,
      nextAttemptAtMs: t0 + 100,
      deadlineAtMs: t0 + 60_000,
      lastError: 'RACE_ERR',
      updatedAt: new Date(t0 + 30).toISOString(),
    });
    expect(overwritten).toBe(false);
    expect((await store.get('msg-atomic-ack'))?.state).toBe('acknowledged');
    db.close();
  });

  it('passes AbortSignal through ToolExecutionContext, stops tool work, and records outcome_unknown', async () => {
    const { ReactToolEngine } = await import('../src/core/reactToolEngine');
    const ac = new AbortController();
    let toolStopped = false;
    let notifyToolStarted!: () => void;
    const toolStarted = new Promise<void>((r) => {
      notifyToolStarted = r;
    });

    const mockTool = {
      id: 'mock_browser_action',
      name: 'mock_browser_action',
      description: 'Mock tool',
      parameters: { type: 'object', properties: {} },
      inputSchema: { type: 'object', properties: {}, required: [] },
      allowedRoles: ['developer'],
      requiredPermission: 'read_only',
      timeoutMs: 5000,
      idempotent: false,
      execute: vi.fn().mockImplementation(async (_args: Record<string, unknown>, ctx: { signal?: AbortSignal }) => {
        notifyToolStarted();
        return new Promise((_resolve, reject) => {
          ctx.signal?.addEventListener(
            'abort',
            () => {
              toolStopped = true;
              reject(new Error('TOOL_INNER_ABORTED'));
            },
            { once: true }
          );
        });
      }),
    };

    const execRecord = {
      id: 'exec-tool-abort',
      taskId: 'task-tool-abort',
      agentId: 'developer',
      status: 'running',
      turnCount: 0,
      toolCallCount: 0,
      tokensUsed: 0,
    };
    const updateToolCall = vi.fn().mockResolvedValue({});
    const mockRepo = {
      createExecution: vi.fn().mockResolvedValue(execRecord),
      getExecution: vi.fn().mockResolvedValue(execRecord),
      updateExecution: vi.fn().mockResolvedValue({ ...execRecord, status: 'cancelled' }),
      recordToolCall: vi.fn().mockResolvedValue({ id: 'call-1' }),
      getToolCallByIdempotency: vi.fn().mockResolvedValue(null),
      updateToolCall,
      listToolCalls: vi.fn().mockResolvedValue([]),
    };
    const mockAi = {
      generate: vi.fn().mockResolvedValue({
        provider: 'mock',
        content: '',
        tokensUsed: 10,
        functionCalls: [{ name: 'mock_browser_action', args: {} }],
      }),
    };

    const engine = new ReactToolEngine(
      mockAi as never,
      {
        listForAgent: vi.fn().mockReturnValue([mockTool]),
        get: vi.fn().mockReturnValue(mockTool),
        getTool: vi.fn().mockReturnValue(mockTool),
        getById: vi.fn().mockReturnValue(mockTool),
      } as never,
      { checkPermission: vi.fn().mockReturnValue({ allowed: true }) } as never,
      mockRepo as never
    );

    const pending = engine.execute({
      taskId: 'task-tool-abort',
      agentId: 'developer',
      objective: 'Run tool',
      memoryEnabled: false,
      signal: ac.signal,
    });

    await toolStarted;
    ac.abort();
    await expect(pending).rejects.toThrow(/TOOL_ABORTED/);
    expect(toolStopped).toBe(true);
    expect(updateToolCall).toHaveBeenCalledWith(
      'call-1',
      expect.objectContaining({ status: 'outcome_unknown' })
    );
  });

  it('cleans up abort listeners when tool completes normally', async () => {
    const { ReactToolEngine } = await import('../src/core/reactToolEngine');
    const ac = new AbortController();
    const removeSpy = vi.spyOn(ac.signal, 'removeEventListener');

    const mockTool = {
      id: 'fast_tool',
      name: 'fast_tool',
      description: 'Fast tool',
      parameters: { type: 'object', properties: {} },
      inputSchema: { type: 'object', properties: {}, required: [] },
      allowedRoles: ['developer'],
      requiredPermission: 'read_only',
      timeoutMs: 5000,
      idempotent: true,
      execute: vi.fn().mockResolvedValue({ ok: true, output: { done: true } }),
    };

    const execRecord = {
      id: 'exec-fast',
      taskId: 'task-fast',
      agentId: 'developer',
      status: 'running',
      turnCount: 0,
      toolCallCount: 0,
      tokensUsed: 0,
    };
    const mockRepo = {
      createExecution: vi.fn().mockResolvedValue(execRecord),
      getExecution: vi.fn().mockResolvedValue(execRecord),
      updateExecution: vi.fn().mockResolvedValue({ ...execRecord, status: 'completed' }),
      recordToolCall: vi.fn().mockResolvedValue({ id: 'call-fast' }),
      getToolCallByIdempotency: vi.fn().mockResolvedValue(null),
      updateToolCall: vi.fn().mockResolvedValue({}),
      listToolCalls: vi.fn().mockResolvedValue([]),
    };
    const mockAi = {
      generate: vi
        .fn()
        .mockResolvedValueOnce({
          provider: 'mock',
          content: '',
          tokensUsed: 5,
          functionCalls: [{ name: 'fast_tool', args: {} }],
        })
        .mockResolvedValueOnce({
          provider: 'mock',
          content: 'Done.',
          tokensUsed: 5,
        }),
    };

    const engine = new ReactToolEngine(
      mockAi as never,
      {
        listForAgent: vi.fn().mockReturnValue([mockTool]),
        get: vi.fn().mockReturnValue(mockTool),
        getTool: vi.fn().mockReturnValue(mockTool),
        getById: vi.fn().mockReturnValue(mockTool),
      } as never,
      { checkPermission: vi.fn().mockReturnValue({ allowed: true }) } as never,
      mockRepo as never
    );

    const res = await engine.execute({
      taskId: 'task-fast',
      agentId: 'developer',
      objective: 'Run fast tool',
      memoryEnabled: false,
      signal: ac.signal,
    });
    expect(res.execution.status).toBe('completed');
    expect(removeSpy).toHaveBeenCalledWith('abort', expect.any(Function));
  });

  it('catches sync abort triggered inside tool.execute() before returning promise', async () => {
    const { ReactToolEngine } = await import('../src/core/reactToolEngine');
    const ac = new AbortController();
    let seenAbortedInTool = false;

    const syncAbortTool = {
      id: 'sync_abort_tool',
      name: 'sync_abort_tool',
      description: 'Aborts caller signal synchronously inside execute',
      idempotent: true,
      allowedRoles: ['developer'],
      requiredPermission: 'read_only' as const,
      inputSchema: { type: 'object' as const, properties: {}, required: [] },
      execute: (_args: Record<string, unknown>, ctx: { signal?: AbortSignal }) => {
        ac.abort();
        seenAbortedInTool = ctx.signal?.aborted === true;
        return new Promise<string>(() => {
          // Never resolves
        });
      },
    };

    const mockAi = {
      generate: vi.fn().mockResolvedValue({
        provider: 'mock',
        content: '',
        tokensUsed: 5,
        functionCalls: [{ name: 'sync_abort_tool', args: {} }],
      }),
    };

    const mockRegistry = {
      get: vi.fn().mockReturnValue(syncAbortTool),
      getTool: vi.fn().mockReturnValue(syncAbortTool),
      listForAgent: vi.fn().mockReturnValue([syncAbortTool]),
    };

    const mockGateway = {
      checkPermission: vi.fn().mockReturnValue({ allowed: true }),
    };

    const execRecord = {
      id: 'exec-sync-abort',
      taskId: 'task-sync-abort',
      agentId: 'developer',
      status: 'running',
      turnCount: 0,
      toolCallCount: 0,
      tokensUsed: 0,
    };
    const mockToolRepo = {
      createExecution: vi.fn().mockResolvedValue(execRecord),
      getExecution: vi.fn().mockResolvedValue(execRecord),
      updateExecution: vi.fn().mockResolvedValue({ ...execRecord, status: 'failed' }),
      recordToolCall: vi.fn().mockResolvedValue({ id: 'tc-sync-abort' }),
      updateToolCall: vi.fn().mockResolvedValue(undefined),
      getToolCallByIdempotency: vi.fn().mockResolvedValue(null),
      listToolCalls: vi.fn().mockResolvedValue([]),
    };

    const mockTaskRepo = {
      updateStatus: vi.fn().mockResolvedValue(undefined),
    };

    const engine = new ReactToolEngine(
      mockAi as never,
      mockRegistry as never,
      mockGateway as never,
      mockToolRepo as never,
      mockTaskRepo as never,
    );

    await expect(
      engine.execute({
        taskId: 'task-sync-abort',
        agentId: 'developer',
        objective: 'Run sync abort tool',
        memoryEnabled: false,
        signal: ac.signal,
      }),
    ).rejects.toThrow('TOOL_ABORTED');

    expect(seenAbortedInTool).toBe(true);
  });

  it('aborts ctx.signal when tool execution hits TOOL_TIMEOUT', async () => {
    const { ReactToolEngine } = await import('../src/core/reactToolEngine');
    let ctxSignalAborted = false;

    const slowTool = {
      id: 'slow_timeout_tool',
      name: 'slow_timeout_tool',
      description: 'Hangs until aborted by timeout',
      idempotent: true,
      allowedRoles: ['developer'],
      requiredPermission: 'read_only' as const,
      timeoutMs: 25,
      inputSchema: { type: 'object' as const, properties: {}, required: [] },
      execute: (_args: Record<string, unknown>, ctx: { signal?: AbortSignal }) => {
        return new Promise<string>((_resolve, reject) => {
          ctx.signal?.addEventListener(
            'abort',
            () => {
              ctxSignalAborted = true;
              reject(new Error('TOOL_TIMEOUT'));
            },
            { once: true },
          );
        });
      },
    };

    const mockAi = {
      generate: vi.fn().mockResolvedValue({
        provider: 'mock',
        content: '',
        tokensUsed: 5,
        functionCalls: [{ name: 'slow_timeout_tool', args: {} }],
      }),
    };

    const mockRegistry = {
      get: vi.fn().mockReturnValue(slowTool),
      getTool: vi.fn().mockReturnValue(slowTool),
      listForAgent: vi.fn().mockReturnValue([slowTool]),
    };

    const mockGateway = {
      checkPermission: vi.fn().mockReturnValue({ allowed: true }),
    };

    const execRecord = {
      id: 'exec-timeout',
      taskId: 'task-timeout',
      agentId: 'developer',
      status: 'running',
      turnCount: 0,
      toolCallCount: 0,
      tokensUsed: 0,
    };
    const mockToolRepo = {
      createExecution: vi.fn().mockResolvedValue(execRecord),
      getExecution: vi.fn().mockResolvedValue(execRecord),
      updateExecution: vi.fn().mockResolvedValue({ ...execRecord, status: 'failed' }),
      recordToolCall: vi.fn().mockResolvedValue({ id: 'tc-timeout' }),
      updateToolCall: vi.fn().mockResolvedValue(undefined),
      getToolCallByIdempotency: vi.fn().mockResolvedValue(null),
      listToolCalls: vi.fn().mockResolvedValue([]),
    };

    const mockTaskRepo = {
      updateStatus: vi.fn().mockResolvedValue(undefined),
    };

    const engine = new ReactToolEngine(
      mockAi as never,
      mockRegistry as never,
      mockGateway as never,
      mockToolRepo as never,
      mockTaskRepo as never,
    );

    const res = await engine.execute({
      taskId: 'task-timeout',
      agentId: 'developer',
      objective: 'Run slow timeout tool',
      memoryEnabled: false,
      maxTurns: 1,
    });

    expect(ctxSignalAborted).toBe(true);
    expect(res.execution.status).toBe('failed');
  });

  it('does not retry an idempotent tool after TOOL_TIMEOUT if it ignores ctx.signal and remains unsettled', async () => {
    const { ReactToolEngine } = await import('../src/core/reactToolEngine');
    let executeCount = 0;

    const ignoringTool = {
      id: 'ignoring_timeout_tool',
      name: 'ignoring_timeout_tool',
      description: 'Ignores ctx.signal and never settles',
      idempotent: true,
      allowedRoles: ['developer'],
      requiredPermission: 'read_only' as const,
      timeoutMs: 20,
      inputSchema: { type: 'object' as const, properties: {}, required: [] },
      execute: () => {
        executeCount += 1;
        return new Promise<never>(() => {
          // Intentionally ignores ctx.signal and never settles
        });
      },
    };

    const mockAi = {
      generate: vi
        .fn()
        .mockResolvedValueOnce({
          provider: 'mock',
          content: '',
          tokensUsed: 5,
          functionCalls: [{ name: 'ignoring_timeout_tool', args: {} }],
        })
        .mockResolvedValueOnce({
          provider: 'mock',
          content: '',
          tokensUsed: 5,
          functionCalls: [{ name: 'ignoring_timeout_tool', args: {} }],
        })
        .mockResolvedValueOnce({
          provider: 'mock',
          content: 'Done.',
          tokensUsed: 5,
        }),
    };

    const mockRegistry = {
      get: vi.fn().mockReturnValue(ignoringTool),
      getTool: vi.fn().mockReturnValue(ignoringTool),
      listForAgent: vi.fn().mockReturnValue([ignoringTool]),
    };

    const mockGateway = {
      checkPermission: vi.fn().mockReturnValue({ allowed: true }),
    };

    const execRecord = {
      id: 'exec-no-overlap',
      taskId: 'task-no-overlap',
      agentId: 'developer',
      status: 'running',
      turnCount: 0,
      toolCallCount: 0,
      tokensUsed: 0,
    };
    const updateToolCall = vi.fn().mockResolvedValue(undefined);
    const mockToolRepo = {
      createExecution: vi.fn().mockResolvedValue(execRecord),
      getExecution: vi.fn().mockResolvedValue(execRecord),
      updateExecution: vi.fn().mockResolvedValue({ ...execRecord, status: 'completed' }),
      recordToolCall: vi.fn().mockResolvedValue({ id: 'tc-no-overlap' }),
      updateToolCall,
      getToolCallByIdempotency: vi
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 'tc-no-overlap', status: 'outcome_unknown' }),
      listToolCalls: vi.fn().mockResolvedValue([]),
    };

    const mockTaskRepo = {
      updateStatus: vi.fn().mockResolvedValue(undefined),
    };

    const engine = new ReactToolEngine(
      mockAi as never,
      mockRegistry as never,
      mockGateway as never,
      mockToolRepo as never,
      mockTaskRepo as never,
    );

    await engine.execute({
      taskId: 'task-no-overlap',
      agentId: 'developer',
      objective: 'Run ignoring timeout tool',
      memoryEnabled: false,
      maxTurns: 3,
    });

    expect(executeCount).toBe(1);
    expect(updateToolCall).toHaveBeenCalledWith(
      'tc-no-overlap',
      expect.objectContaining({ status: 'outcome_unknown' }),
    );
  });

  it('records failed (not outcome_unknown) when aborted before tool.execute() starts', async () => {
    const { ReactToolEngine } = await import('../src/core/reactToolEngine');
    const ac = new AbortController();
    let executed = false;

    const tool = {
      id: 'prestart_abort_tool',
      name: 'prestart_abort_tool',
      description: 'Should not start if already aborted',
      idempotent: false,
      allowedRoles: ['developer'],
      requiredPermission: 'read_only' as const,
      timeoutMs: 5000,
      inputSchema: { type: 'object' as const, properties: {}, required: [] },
      execute: async () => {
        executed = true;
        return { ok: true, output: {} };
      },
    };

    const mockAi = {
      generate: vi.fn().mockResolvedValue({
        provider: 'mock',
        content: '',
        tokensUsed: 5,
        functionCalls: [{ name: 'prestart_abort_tool', args: {} }],
      }),
    };

    const mockRegistry = {
      get: vi.fn().mockReturnValue(tool),
      getTool: vi.fn().mockReturnValue(tool),
      listForAgent: vi.fn().mockReturnValue([tool]),
    };

    const mockGateway = {
      checkPermission: vi.fn().mockReturnValue({ allowed: true }),
    };

    const execRecord = {
      id: 'exec-prestart',
      taskId: 'task-prestart',
      agentId: 'developer',
      status: 'running',
      turnCount: 0,
      toolCallCount: 0,
      tokensUsed: 0,
    };
    const updateToolCall = vi.fn().mockResolvedValue(undefined);
    const mockToolRepo = {
      createExecution: vi.fn().mockResolvedValue(execRecord),
      getExecution: vi.fn().mockResolvedValue(execRecord),
      updateExecution: vi.fn().mockResolvedValue({ ...execRecord, status: 'cancelled' }),
      recordToolCall: vi.fn().mockImplementation(async () => {
        ac.abort();
        return { id: 'tc-prestart' };
      }),
      updateToolCall,
      getToolCallByIdempotency: vi.fn().mockResolvedValue(null),
      listToolCalls: vi.fn().mockResolvedValue([]),
    };

    const mockTaskRepo = {
      updateStatus: vi.fn().mockResolvedValue(undefined),
    };

    const engine = new ReactToolEngine(
      mockAi as never,
      mockRegistry as never,
      mockGateway as never,
      mockToolRepo as never,
      mockTaskRepo as never,
    );

    const res = await engine.execute({
      taskId: 'task-prestart',
      agentId: 'developer',
      objective: 'Run prestart abort tool',
      memoryEnabled: false,
      signal: ac.signal,
    });

    expect(executed).toBe(false);
    expect(res.execution.status).toBe('cancelled');
    expect(updateToolCall).toHaveBeenCalledWith(
      'tc-prestart',
      expect.objectContaining({ status: 'failed' }),
    );
  });

  it('enforces outcome_unknown idempotency lock inside InMemoryToolExecutionRepository.recordToolCall()', async () => {
    const { InMemoryToolExecutionRepository } = await import('../src/core/cap03Repositories');
    const repo = new InMemoryToolExecutionRepository();
    const now = new Date().toISOString();

    await repo.recordToolCall({
      id: 'tc-lock-1',
      executionId: 'exec-lock-1',
      turnNumber: 1,
      callId: 'call-1',
      toolId: 'some_tool',
      argsHash: 'hash-1',
      idempotencyKey: 'idem-lock-key',
      policyDecision: 'ALLOW',
      policyReason: 'ok',
      status: 'outcome_unknown',
      retryCount: 0,
      durationMs: 100,
      createdAt: now,
    });

    await expect(
      repo.recordToolCall({
        id: 'tc-lock-2',
        executionId: 'exec-lock-2',
        turnNumber: 1,
        callId: 'call-2',
        toolId: 'some_tool',
        argsHash: 'hash-1',
        idempotencyKey: 'idem-lock-key',
        policyDecision: 'ALLOW',
        policyReason: 'ok',
        status: 'pending',
        retryCount: 0,
        durationMs: 0,
        createdAt: now,
      }),
    ).rejects.toThrow('OUTCOME_UNKNOWN_LOCKED');
  });

  it('atomically allows only one concurrent recordToolCall() in InMemoryToolExecutionRepository', async () => {
    const { InMemoryToolExecutionRepository } = await import('../src/core/cap03Repositories');
    const repo = new InMemoryToolExecutionRepository();
    const now = new Date().toISOString();

    const makeCall = (id: string) => ({
      id,
      executionId: 'exec-race',
      turnNumber: 1,
      callId: id,
      toolId: 'some_tool',
      argsHash: 'hash-race',
      idempotencyKey: 'idem-race-key',
      policyDecision: 'ALLOW' as const,
      policyReason: 'ok',
      status: 'pending' as const,
      retryCount: 0,
      durationMs: 0,
      createdAt: now,
    });

    const results = await Promise.allSettled([
      repo.recordToolCall(makeCall('tc-race-1')),
      repo.recordToolCall(makeCall('tc-race-2')),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(String(rejected[0]?.reason)).toContain('TOOL_CALL_IN_FLIGHT');
  });

  it('atomically allows only one concurrent recordToolCall() in D1ToolExecutionRepository on SQLite', async () => {
    const { D1ToolExecutionRepository } = await import('../src/core/cap03Repositories');
    const { DatabaseSync } = await import('node:sqlite');
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec(`
      CREATE TABLE tool_calls (
        id TEXT PRIMARY KEY,
        execution_id TEXT NOT NULL,
        turn_number INTEGER NOT NULL,
        call_id TEXT NOT NULL,
        tool_id TEXT NOT NULL,
        args_hash TEXT NOT NULL,
        idempotency_key TEXT NOT NULL UNIQUE,
        policy_decision TEXT NOT NULL,
        policy_reason TEXT NOT NULL,
        status TEXT NOT NULL,
        retry_count INTEGER NOT NULL DEFAULT 0,
        observation_summary TEXT,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        completed_at TEXT,
        claim_owner TEXT,
        claimed_at TEXT,
        lease_expires_at TEXT,
        execution_started_at TEXT
      );
    `);

    const makeD1 = () => ({
      prepare: (sql: string) => ({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        bind: (...args: any[]) => ({
          run: async () => {
            const info = sqlite.prepare(sql).run(...args);
            return { meta: { changes: info.changes } };
          },
          first: async <T = unknown>() => (sqlite.prepare(sql).get(...args) as T | undefined) ?? null,
          all: async <T = unknown>() => ({ results: sqlite.prepare(sql).all(...args) as T[] }),
        }),
      }),
    });

    const repoA = new D1ToolExecutionRepository(makeD1() as never);
    const repoB = new D1ToolExecutionRepository(makeD1() as never);
    const now = new Date().toISOString();

    const makeCall = (id: string) => ({
      id,
      executionId: 'exec-d1-race',
      turnNumber: 1,
      callId: id,
      toolId: 'some_tool',
      argsHash: 'hash-d1',
      idempotencyKey: 'idem-d1-race-key',
      policyDecision: 'ALLOW' as const,
      policyReason: 'ok',
      status: 'pending' as const,
      retryCount: 0,
      durationMs: 0,
      createdAt: now,
    });

    const results = await Promise.allSettled([
      repoA.recordToolCall(makeCall('tc-d1-1')),
      repoB.recordToolCall(makeCall('tc-d1-2')),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(String(rejected[0]?.reason)).toContain('TOOL_CALL_IN_FLIGHT');
    sqlite.close();
  });

  it('blocks cross-turn re-execution end-to-end with real InMemoryToolExecutionRepository after TOOL_TIMEOUT', async () => {
    const { ReactToolEngine } = await import('../src/core/reactToolEngine');
    const { InMemoryToolExecutionRepository } = await import('../src/core/cap03Repositories');
    const repo = new InMemoryToolExecutionRepository();
    let executeCount = 0;

    const slowTool = {
      id: 'e2e_timeout_tool',
      name: 'e2e_timeout_tool',
      description: 'Times out without settling',
      idempotent: true,
      allowedRoles: ['developer'],
      requiredPermission: 'read_only' as const,
      timeoutMs: 20,
      inputSchema: { type: 'object' as const, properties: {}, required: [] },
      execute: () => {
        executeCount += 1;
        return new Promise<never>(() => {});
      },
    };

    const mockAi = {
      generate: vi
        .fn()
        .mockResolvedValueOnce({
          provider: 'mock',
          content: '',
          tokensUsed: 5,
          functionCalls: [{ name: 'e2e_timeout_tool', args: {} }],
        })
        .mockResolvedValueOnce({
          provider: 'mock',
          content: '',
          tokensUsed: 5,
          functionCalls: [{ name: 'e2e_timeout_tool', args: {} }],
        })
        .mockResolvedValueOnce({
          provider: 'mock',
          content: 'Done.',
          tokensUsed: 5,
        }),
    };

    const engine = new ReactToolEngine(
      mockAi as never,
      {
        get: vi.fn().mockReturnValue(slowTool),
        getTool: vi.fn().mockReturnValue(slowTool),
        listForAgent: vi.fn().mockReturnValue([slowTool]),
      } as never,
      { checkPermission: vi.fn().mockReturnValue({ allowed: true }) } as never,
      repo,
      { updateStatus: vi.fn().mockResolvedValue(undefined) } as never,
    );

    const res = await engine.execute({
      taskId: 'task-e2e-lock',
      agentId: 'developer',
      objective: 'Run e2e timeout lock',
      memoryEnabled: false,
      maxTurns: 3,
    });

    expect(executeCount).toBe(1);
    expect(res.execution.status).toBe('completed');
    expect(res.toolCalls).toHaveLength(1);
    expect(res.toolCalls[0]?.status).toBe('outcome_unknown');
  });

  it('blocks re-execution across separate engine.execute() runs for the same logical taskId + tool + args', async () => {
    const { ReactToolEngine } = await import('../src/core/reactToolEngine');
    const { InMemoryToolExecutionRepository } = await import('../src/core/cap03Repositories');
    const repo = new InMemoryToolExecutionRepository();
    let executeCount = 0;

    const slowTool = {
      id: 'cross_exec_timeout_tool',
      name: 'cross_exec_timeout_tool',
      description: 'Times out without settling',
      idempotent: true,
      allowedRoles: ['developer'],
      requiredPermission: 'read_only' as const,
      timeoutMs: 20,
      inputSchema: { type: 'object' as const, properties: {}, required: [] },
      execute: () => {
        executeCount += 1;
        return new Promise<never>(() => {});
      },
    };

    const makeAi = () => ({
      generate: vi
        .fn()
        .mockResolvedValueOnce({
          provider: 'mock',
          content: '',
          tokensUsed: 5,
          functionCalls: [{ name: 'cross_exec_timeout_tool', args: {} }],
        })
        .mockResolvedValueOnce({
          provider: 'mock',
          content: 'Done.',
          tokensUsed: 5,
        }),
    });

    const makeEngine = () =>
      new ReactToolEngine(
        makeAi() as never,
        {
          get: vi.fn().mockReturnValue(slowTool),
          getTool: vi.fn().mockReturnValue(slowTool),
          listForAgent: vi.fn().mockReturnValue([slowTool]),
        } as never,
        { checkPermission: vi.fn().mockReturnValue({ allowed: true }) } as never,
        repo,
        { updateStatus: vi.fn().mockResolvedValue(undefined) } as never,
      );

    await makeEngine().execute({
      taskId: 'task-cross-exec-lock',
      agentId: 'developer',
      objective: 'First execution times out',
      memoryEnabled: false,
      maxTurns: 2,
    });

    await makeEngine().execute({
      taskId: 'task-cross-exec-lock',
      agentId: 'developer',
      objective: 'Second execution must be blocked',
      memoryEnabled: false,
      maxTurns: 2,
    });

    expect(executeCount).toBe(1);
  });

  it('allows distinct operationId steps within the same taskId to execute independently', async () => {
    const { ReactToolEngine } = await import('../src/core/reactToolEngine');
    const { InMemoryToolExecutionRepository } = await import('../src/core/cap03Repositories');
    const repo = new InMemoryToolExecutionRepository();
    let executeCount = 0;

    const checkTool = {
      id: 'check_resource_tool',
      name: 'check_resource_tool',
      description: 'Checks resource state',
      idempotent: true,
      allowedRoles: ['developer'],
      requiredPermission: 'read_only' as const,
      timeoutMs: 5000,
      inputSchema: { type: 'object' as const, properties: {}, required: [] },
      execute: async () => {
        executeCount += 1;
        return { ok: true, output: { count: executeCount } };
      },
    };

    const makeEngine = () =>
      new ReactToolEngine(
        {
          generate: vi
            .fn()
            .mockResolvedValueOnce({
              provider: 'mock',
              content: '',
              tokensUsed: 5,
              functionCalls: [{ name: 'check_resource_tool', args: {} }],
            })
            .mockResolvedValueOnce({
              provider: 'mock',
              content: 'Done.',
              tokensUsed: 5,
            }),
        } as never,
        {
          get: vi.fn().mockReturnValue(checkTool),
          getTool: vi.fn().mockReturnValue(checkTool),
          listForAgent: vi.fn().mockReturnValue([checkTool]),
        } as never,
        { checkPermission: vi.fn().mockReturnValue({ allowed: true }) } as never,
        repo,
        { updateStatus: vi.fn().mockResolvedValue(undefined) } as never,
      );

    await makeEngine().execute({
      taskId: 'task-multi-step',
      operationId: 'step-1-check',
      agentId: 'developer',
      objective: 'Initial check',
      memoryEnabled: false,
      maxTurns: 2,
    });

    await makeEngine().execute({
      taskId: 'task-multi-step',
      operationId: 'step-3-recheck',
      agentId: 'developer',
      objective: 'Recheck after change',
      memoryEnabled: false,
      maxTurns: 2,
    });

    expect(executeCount).toBe(2);
  });

  it('preserves operationId across resumeAfterApproval() and rejects duplicate approval', async () => {
    const { ReactToolEngine } = await import('../src/core/reactToolEngine');
    const { InMemoryToolExecutionRepository } = await import('../src/core/cap03Repositories');
    const repo = new InMemoryToolExecutionRepository();
    let followUpKey = '';

    const approvalTool = {
      id: 'approval_op_tool',
      name: 'approval_op_tool',
      description: 'Requires owner approval',
      idempotent: true,
      requiresOwnerApproval: true,
      allowedRoles: ['developer'],
      requiredPermission: 'read_only' as const,
      timeoutMs: 5000,
      inputSchema: { type: 'object' as const, properties: {}, required: [] },
      execute: async () => ({ ok: true, output: { approved: true } }),
    };

    const followUpTool = {
      id: 'followup_op_tool',
      name: 'followup_op_tool',
      description: 'Runs after approval',
      idempotent: true,
      allowedRoles: ['developer'],
      requiredPermission: 'read_only' as const,
      timeoutMs: 5000,
      inputSchema: { type: 'object' as const, properties: {}, required: [] },
      execute: async () => ({ ok: true, output: { done: true } }),
    };

    const mockAi = {
      generate: vi
        .fn()
        .mockResolvedValueOnce({
          provider: 'mock',
          content: '',
          tokensUsed: 5,
          functionCalls: [{ name: 'approval_op_tool', args: {} }],
        })
        .mockResolvedValueOnce({
          provider: 'mock',
          content: '',
          tokensUsed: 5,
          functionCalls: [{ name: 'followup_op_tool', args: {} }],
        })
        .mockResolvedValueOnce({
          provider: 'mock',
          content: 'All done.',
          tokensUsed: 5,
        }),
    };

    const engine = new ReactToolEngine(
      mockAi as never,
      {
        get: (name: string) => (name === 'approval_op_tool' ? approvalTool : followUpTool),
        getTool: (name: string) => (name === 'approval_op_tool' ? approvalTool : followUpTool),
        listForAgent: () => [approvalTool, followUpTool],
      } as never,
      { checkPermission: vi.fn().mockReturnValue({ allowed: true }) } as never,
      repo,
      { updateStatus: vi.fn().mockResolvedValue(undefined) } as never,
    );

    const first = await engine.execute({
      taskId: 'task-approval-op',
      operationId: 'op-approval-1',
      agentId: 'developer',
      objective: 'Run approval then followup',
      memoryEnabled: false,
      maxTurns: 3,
    });

    expect(first.execution.status).toBe('awaiting_approval');
    expect(first.pendingApproval).toBeDefined();

    const resumed = await engine.resumeAfterApproval(
      first.pendingApproval!.id,
      'approved',
      'owner@example.com',
    );

    expect(resumed.execution.status).toBe('completed');
    const followUpCall = resumed.toolCalls.find((c) => c.toolId === 'followup_op_tool');
    followUpKey = followUpCall?.idempotencyKey ?? '';
    expect(followUpKey).toContain('task-approval-op:op-approval-1:followup_op_tool:');

    await expect(
      engine.resumeAfterApproval(first.pendingApproval!.id, 'approved', 'owner@example.com'),
    ).rejects.toThrow('already decided');
  });

  it('atomically allows only one concurrent resumeAfterApproval() to execute the approved tool', async () => {
    const { ReactToolEngine } = await import('../src/core/reactToolEngine');
    const { InMemoryToolExecutionRepository } = await import('../src/core/cap03Repositories');
    const repo = new InMemoryToolExecutionRepository();
    let approvedExecCount = 0;

    const approvalTool = {
      id: 'concurrent_approval_tool',
      name: 'concurrent_approval_tool',
      description: 'Requires owner approval',
      idempotent: false,
      requiresOwnerApproval: true,
      allowedRoles: ['developer'],
      requiredPermission: 'read_only' as const,
      timeoutMs: 5000,
      inputSchema: { type: 'object' as const, properties: {}, required: [] },
      execute: async () => {
        approvedExecCount += 1;
        return { ok: true, output: { approved: true } };
      },
    };

    const mockAi = {
      generate: vi
        .fn()
        .mockResolvedValueOnce({
          provider: 'mock',
          content: '',
          tokensUsed: 5,
          functionCalls: [{ name: 'concurrent_approval_tool', args: {} }],
        })
        .mockResolvedValue({
          provider: 'mock',
          content: 'Done.',
          tokensUsed: 5,
        }),
    };

    const engine = new ReactToolEngine(
      mockAi as never,
      {
        get: () => approvalTool,
        getTool: () => approvalTool,
        listForAgent: () => [approvalTool],
      } as never,
      { checkPermission: vi.fn().mockReturnValue({ allowed: true }) } as never,
      repo,
      { updateStatus: vi.fn().mockResolvedValue(undefined) } as never,
    );

    const first = await engine.execute({
      taskId: 'task-concurrent-approval',
      operationId: 'op-concurrent-1',
      agentId: 'developer',
      objective: 'Run concurrent approval test',
      memoryEnabled: false,
      maxTurns: 2,
    });

    const results = await Promise.allSettled([
      engine.resumeAfterApproval(first.pendingApproval!.id, 'approved', 'owner@example.com'),
      engine.resumeAfterApproval(first.pendingApproval!.id, 'approved', 'owner@example.com'),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(String(rejected[0]?.reason)).toContain('already decided');
    expect(approvedExecCount).toBe(1);
  });

  it('atomically allows only one concurrent D1ToolExecutionRepository.decideApproval() on SQLite', async () => {
    const { D1ToolExecutionRepository } = await import('../src/core/cap03Repositories');
    const { DatabaseSync } = await import('node:sqlite');
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec(`
      CREATE TABLE tool_approvals (
        id TEXT PRIMARY KEY,
        execution_id TEXT NOT NULL,
        tool_call_id TEXT NOT NULL,
        tool_id TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        args_json TEXT NOT NULL,
        status TEXT NOT NULL,
        decided_by TEXT,
        decided_at TEXT,
        reason TEXT,
        created_at TEXT NOT NULL
      );
    `);

    const makeD1 = () => ({
      prepare: (sql: string) => ({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        bind: (...args: any[]) => ({
          run: async () => {
            const info = sqlite.prepare(sql).run(...args);
            return { meta: { changes: info.changes } };
          },
          first: async <T = unknown>() => (sqlite.prepare(sql).get(...args) as T | undefined) ?? null,
          all: async <T = unknown>() => ({ results: sqlite.prepare(sql).all(...args) as T[] }),
        }),
      }),
    });

    const repoA = new D1ToolExecutionRepository(makeD1() as never);
    const repoB = new D1ToolExecutionRepository(makeD1() as never);

    await repoA.createApproval({
      id: 'appr-d1-race',
      executionId: 'exec-d1-appr',
      toolCallId: 'tc-d1-appr',
      toolId: 'some_tool',
      agentId: 'developer',
      argsJson: '{}',
      status: 'pending',
      createdAt: new Date().toISOString(),
    });

    const results = await Promise.allSettled([
      repoA.decideApproval('appr-d1-race', 'approved', 'owner@example.com'),
      repoB.decideApproval('appr-d1-race', 'approved', 'owner@example.com'),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(String(rejected[0]?.reason)).toContain('already decided');
    sqlite.close();
  });

  it('recovers resumeAfterApproval() if Worker crashed after decideApproval while toolCall is still pending', async () => {
    const { ReactToolEngine } = await import('../src/core/reactToolEngine');
    const { InMemoryToolExecutionRepository } = await import('../src/core/cap03Repositories');
    const repo = new InMemoryToolExecutionRepository();
    let execCount = 0;

    const tool = {
      id: 'crash_recovery_approval_tool',
      name: 'crash_recovery_approval_tool',
      description: 'Requires approval',
      idempotent: true,
      requiresOwnerApproval: true,
      allowedRoles: ['developer'],
      requiredPermission: 'read_only' as const,
      timeoutMs: 5000,
      inputSchema: { type: 'object' as const, properties: {}, required: [] },
      execute: async () => {
        execCount += 1;
        return { ok: true, output: { recovered: true } };
      },
    };

    const engine = new ReactToolEngine(
      {
        generate: vi
          .fn()
          .mockResolvedValueOnce({
            provider: 'mock',
            content: '',
            tokensUsed: 5,
            functionCalls: [{ name: 'crash_recovery_approval_tool', args: {} }],
          })
          .mockResolvedValueOnce({
            provider: 'mock',
            content: 'Done.',
            tokensUsed: 5,
          }),
      } as never,
      {
        get: () => tool,
        getTool: () => tool,
        listForAgent: () => [tool],
      } as never,
      { checkPermission: vi.fn().mockReturnValue({ allowed: true }) } as never,
      repo,
      { updateStatus: vi.fn().mockResolvedValue(undefined) } as never,
    );

    const first = await engine.execute({
      taskId: 'task-appr-crash',
      operationId: 'op-appr-crash',
      agentId: 'developer',
      objective: 'Run approval crash recovery',
      memoryEnabled: false,
      maxTurns: 2,
    });

    // Simulate crash right after decideApproval succeeded but before tool executed
    await repo.decideApproval(first.pendingApproval!.id, 'approved', 'owner@example.com');

    const recovered = await engine.resumeAfterApproval(
      first.pendingApproval!.id,
      'approved',
      'owner@example.com',
    );
    expect(recovered.execution.status).toBe('completed');
    expect(execCount).toBe(1);

    // Subsequent retry after completion is rejected
    await expect(
      engine.resumeAfterApproval(first.pendingApproval!.id, 'approved', 'owner@example.com'),
    ).rejects.toThrow('already decided');
  });

  it('atomically allows only one concurrent D1ToolExecutionRepository.claimToolCallForExecution() on SQLite', async () => {
    const { D1ToolExecutionRepository } = await import('../src/core/cap03Repositories');
    const { DatabaseSync } = await import('node:sqlite');
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec(`
      CREATE TABLE tool_calls (
        id TEXT PRIMARY KEY,
        execution_id TEXT NOT NULL,
        turn_number INTEGER NOT NULL,
        call_id TEXT NOT NULL,
        tool_id TEXT NOT NULL,
        args_hash TEXT NOT NULL,
        idempotency_key TEXT NOT NULL UNIQUE,
        policy_decision TEXT NOT NULL,
        policy_reason TEXT NOT NULL,
        status TEXT NOT NULL,
        retry_count INTEGER NOT NULL DEFAULT 0,
        observation_summary TEXT,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        completed_at TEXT,
        claim_owner TEXT,
        claimed_at TEXT,
        lease_expires_at TEXT,
        execution_started_at TEXT
      );
    `);

    const makeD1 = () => ({
      prepare: (sql: string) => ({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        bind: (...args: any[]) => ({
          run: async () => {
            const info = sqlite.prepare(sql).run(...args);
            return { meta: { changes: info.changes } };
          },
          first: async <T = unknown>() => (sqlite.prepare(sql).get(...args) as T | undefined) ?? null,
          all: async <T = unknown>() => ({ results: sqlite.prepare(sql).all(...args) as T[] }),
        }),
      }),
    });

    const repoA = new D1ToolExecutionRepository(makeD1() as never);
    const repoB = new D1ToolExecutionRepository(makeD1() as never);

    await repoA.recordToolCall({
      id: 'tc-claim-1',
      executionId: 'exec-claim-1',
      turnNumber: 1,
      callId: 'call-claim-1',
      toolId: 'some_tool',
      argsHash: 'hash-claim-1',
      idempotencyKey: 'idem-claim-key',
      policyDecision: 'AWAITING_APPROVAL',
      policyReason: 'Owner approval required',
      status: 'awaiting_approval',
      retryCount: 0,
      durationMs: 0,
      createdAt: new Date().toISOString(),
    });

    const [claimA, claimB] = await Promise.all([
      repoA.claimToolCallForExecution('tc-claim-1'),
      repoB.claimToolCallForExecution('tc-claim-1'),
    ]);

    expect([claimA, claimB].filter(Boolean)).toHaveLength(1);
    expect([claimA, claimB].filter((x) => !x)).toHaveLength(1);
    sqlite.close();
  });

  it('distinguishes active lease (TOOL_CALL_IN_FLIGHT) from expired lease (outcome_unknown) on claim failure', async () => {
    const { InMemoryToolExecutionRepository } = await import('../src/core/cap03Repositories');
    const repo = new InMemoryToolExecutionRepository();
    const now = new Date().toISOString();

    await repo.recordToolCall({
      id: 'tc-lease-1',
      executionId: 'exec-lease-1',
      turnNumber: 1,
      callId: 'call-lease-1',
      toolId: 'some_tool',
      argsHash: 'hash-lease-1',
      idempotencyKey: 'idem-lease-key-1',
      policyDecision: 'AWAITING_APPROVAL',
      policyReason: 'Owner approval required',
      status: 'awaiting_approval',
      retryCount: 0,
      durationMs: 0,
      createdAt: now,
    });

    // Claim with 1ms lease
    const won = await repo.claimToolCallForExecution('tc-lease-1', 'worker-A', 1);
    expect(won).toBe(true);
    await new Promise((r) => setTimeout(r, 15));

    // Second claim succeeds because the expired claim never started executing
    const second = await repo.claimToolCallForExecution('tc-lease-1', 'worker-B', 60_000);
    expect(second).toBe(true);
    const calls = await repo.listToolCalls('exec-lease-1');
    expect(calls[0]?.claimOwner).toBe('worker-B');
  });

  it('enforces fenced ownership, lease renewal, stale-owner rejection, and crash recovery across two D1ToolExecutionRepository instances', async () => {
    const { D1ToolExecutionRepository } = await import('../src/core/cap03Repositories');
    const { DatabaseSync } = await import('node:sqlite');
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec(`
      CREATE TABLE tool_calls (
        id TEXT PRIMARY KEY,
        execution_id TEXT NOT NULL,
        turn_number INTEGER NOT NULL,
        call_id TEXT NOT NULL,
        tool_id TEXT NOT NULL,
        args_hash TEXT NOT NULL,
        idempotency_key TEXT NOT NULL UNIQUE,
        policy_decision TEXT NOT NULL,
        policy_reason TEXT NOT NULL,
        status TEXT NOT NULL,
        retry_count INTEGER NOT NULL DEFAULT 0,
        observation_summary TEXT,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        completed_at TEXT,
        claim_owner TEXT,
        claimed_at TEXT,
        lease_expires_at TEXT,
        execution_started_at TEXT
      );
    `);

    const makeD1 = () => ({
      prepare: (sql: string) => ({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        bind: (...args: any[]) => ({
          run: async () => {
            const info = sqlite.prepare(sql).run(...args);
            return { meta: { changes: info.changes } };
          },
          first: async <T = unknown>() => (sqlite.prepare(sql).get(...args) as T | undefined) ?? null,
          all: async <T = unknown>() => ({ results: sqlite.prepare(sql).all(...args) as T[] }),
        }),
      }),
    });

    const repoA = new D1ToolExecutionRepository(makeD1() as never);
    const repoB = new D1ToolExecutionRepository(makeD1() as never);
    const now = new Date().toISOString();

    // 1. Expired claim before execution starts can be safely reclaimed by repoB
    await repoA.recordToolCall({
      id: 'tc-fence-1',
      executionId: 'exec-fence-1',
      turnNumber: 1,
      callId: 'call-fence-1',
      toolId: 'some_tool',
      argsHash: 'hash-fence-1',
      idempotencyKey: 'idem-fence-1',
      policyDecision: 'AWAITING_APPROVAL',
      policyReason: 'ok',
      status: 'awaiting_approval',
      retryCount: 0,
      durationMs: 0,
      createdAt: now,
    });

    expect(await repoA.claimToolCallForExecution('tc-fence-1', 'owner-A', 1)).toBe(true);
    await new Promise((r) => setTimeout(r, 15));
    expect(await repoB.claimToolCallForExecution('tc-fence-1', 'owner-B', 60_000)).toBe(true);

    // 2. Stale owner-A cannot mark executing, complete, or fail after owner-B reclaimed
    expect(await repoA.markToolCallExecuting('tc-fence-1', 'owner-A')).toBe(false);
    expect(
      await repoA.completeToolCallIfOwner('tc-fence-1', 'owner-A', {
        observationSummary: 'stale',
        durationMs: 10,
        retryCount: 0,
      }),
    ).toBe(false);

    // 3. Live owner-B can mark executing, renew lease, and complete
    expect(await repoB.markToolCallExecuting('tc-fence-1', 'owner-B')).toBe(true);
    expect(await repoB.renewToolCallLease('tc-fence-1', 'owner-B', 60_000)).toBe(true);
    expect(
      await repoB.completeToolCallIfOwner('tc-fence-1', 'owner-B', {
        observationSummary: 'done',
        durationMs: 25,
        retryCount: 0,
      }),
    ).toBe(true);

    // 4. Completed call cannot be overwritten by delayed failure
    expect(
      await repoB.failToolCallIfOwner('tc-fence-1', 'owner-B', {
        observationSummary: 'late-fail',
        durationMs: 30,
        retryCount: 0,
      }),
    ).toBe(false);

    // 5. Expired executing call becomes outcome_unknown on reconciliation
    await repoA.recordToolCall({
      id: 'tc-fence-2',
      executionId: 'exec-fence-2',
      turnNumber: 1,
      callId: 'call-fence-2',
      toolId: 'some_tool',
      argsHash: 'hash-fence-2',
      idempotencyKey: 'idem-fence-2',
      policyDecision: 'AWAITING_APPROVAL',
      policyReason: 'ok',
      status: 'awaiting_approval',
      retryCount: 0,
      durationMs: 0,
      createdAt: now,
    });
    expect(await repoA.claimToolCallForExecution('tc-fence-2', 'owner-A2', 25)).toBe(true);
    expect(await repoA.markToolCallExecuting('tc-fence-2', 'owner-A2')).toBe(true);
    await new Promise((r) => setTimeout(r, 40));
    expect(await repoB.reconcileExpiredExecutingToolCall('tc-fence-2')).toBe(true);

    const calls2 = await repoB.listToolCalls('exec-fence-2');
    expect(calls2[0]?.status).toBe('outcome_unknown');
    sqlite.close();
  });

  it('aborts and rejects with LEASE_LOST without retrying when heartbeat renewal fails during resumeAfterApproval()', async () => {
    vi.useFakeTimers();
    try {
      const { ReactToolEngine } = await import('../src/core/reactToolEngine');
      const { InMemoryToolExecutionRepository } = await import('../src/core/cap03Repositories');
      const repo = new InMemoryToolExecutionRepository();
      vi.spyOn(repo, 'renewToolCallLease').mockResolvedValue(false);
      let execCount = 0;

      const longTool = {
        id: 'heartbeat_loss_tool',
        name: 'heartbeat_loss_tool',
        description: 'Long running idempotent tool',
        idempotent: true,
        requiresOwnerApproval: true,
        allowedRoles: ['developer'],
        requiredPermission: 'read_only' as const,
        timeoutMs: 120_000,
        inputSchema: { type: 'object' as const, properties: {}, required: [] },
        execute: () => {
          execCount += 1;
          return new Promise<never>(() => {});
        },
      };

      const engine = new ReactToolEngine(
        {
          generate: vi.fn().mockResolvedValueOnce({
            provider: 'mock',
            content: '',
            tokensUsed: 5,
            functionCalls: [{ name: 'heartbeat_loss_tool', args: {} }],
          }),
        } as never,
        {
          get: () => longTool,
          getTool: () => longTool,
          listForAgent: () => [longTool],
        } as never,
        { checkPermission: vi.fn().mockReturnValue({ allowed: true }) } as never,
        repo,
        { updateStatus: vi.fn().mockResolvedValue(undefined) } as never,
      );

      const first = await engine.execute({
        taskId: 'task-hb-loss',
        operationId: 'op-hb-loss',
        agentId: 'developer',
        objective: 'Test heartbeat lease loss',
        memoryEnabled: false,
        maxTurns: 2,
      });

      const resumePromise = engine.resumeAfterApproval(
        first.pendingApproval!.id,
        'approved',
        'owner@example.com',
      );
      const rejection = expect(resumePromise).rejects.toThrow('LEASE_LOST');
      await vi.advanceTimersByTimeAsync(20_050);
      await rejection;
      expect(execCount).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('aborts and rejects with LEASE_LOST when renewToolCallLease() throws an exception', async () => {
    vi.useFakeTimers();
    try {
      const { ReactToolEngine } = await import('../src/core/reactToolEngine');
      const { InMemoryToolExecutionRepository } = await import('../src/core/cap03Repositories');
      const repo = new InMemoryToolExecutionRepository();
      vi.spyOn(repo, 'renewToolCallLease').mockRejectedValue(new Error('D1_UNAVAILABLE'));
      let execCount = 0;

      const longTool = {
        id: 'heartbeat_throw_tool',
        name: 'heartbeat_throw_tool',
        description: 'Long running idempotent tool',
        idempotent: true,
        requiresOwnerApproval: true,
        allowedRoles: ['developer'],
        requiredPermission: 'read_only' as const,
        timeoutMs: 120_000,
        inputSchema: { type: 'object' as const, properties: {}, required: [] },
        execute: () => {
          execCount += 1;
          return new Promise<never>(() => {});
        },
      };

      const engine = new ReactToolEngine(
        {
          generate: vi.fn().mockResolvedValueOnce({
            provider: 'mock',
            content: '',
            tokensUsed: 5,
            functionCalls: [{ name: 'heartbeat_throw_tool', args: {} }],
          }),
        } as never,
        {
          get: () => longTool,
          getTool: () => longTool,
          listForAgent: () => [longTool],
        } as never,
        { checkPermission: vi.fn().mockReturnValue({ allowed: true }) } as never,
        repo,
        { updateStatus: vi.fn().mockResolvedValue(undefined) } as never,
      );

      const first = await engine.execute({
        taskId: 'task-hb-throw',
        operationId: 'op-hb-throw',
        agentId: 'developer',
        objective: 'Test heartbeat throw',
        memoryEnabled: false,
        maxTurns: 2,
      });

      const resumePromise = engine.resumeAfterApproval(
        first.pendingApproval!.id,
        'approved',
        'owner@example.com',
      );
      const rejection = expect(resumePromise).rejects.toThrow('LEASE_LOST');
      await vi.advanceTimersByTimeAsync(20_050);
      await rejection;
      expect(execCount).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not overlap renewToolCallLease() calls when a renewal takes longer than 20s', async () => {
    vi.useFakeTimers();
    try {
      const { ReactToolEngine } = await import('../src/core/reactToolEngine');
      const { InMemoryToolExecutionRepository } = await import('../src/core/cap03Repositories');
      const repo = new InMemoryToolExecutionRepository();
      let renewalCalls = 0;

      vi.spyOn(repo, 'renewToolCallLease').mockImplementation(
        () =>
          new Promise<boolean>((resolve) => {
            renewalCalls += 1;
            setTimeout(() => resolve(true), 25_000);
          }),
      );

      const longTool = {
        id: 'slow_renewal_tool',
        name: 'slow_renewal_tool',
        description: 'Completes after 50s',
        idempotent: true,
        requiresOwnerApproval: true,
        allowedRoles: ['developer'],
        requiredPermission: 'read_only' as const,
        timeoutMs: 120_000,
        inputSchema: { type: 'object' as const, properties: {}, required: [] },
        execute: () =>
          new Promise<{ ok: true; output: Record<string, unknown> }>((resolve) => {
            setTimeout(() => resolve({ ok: true, output: { ok: true } }), 50_000);
          }),
      };

      const engine = new ReactToolEngine(
        {
          generate: vi
            .fn()
            .mockResolvedValueOnce({
              provider: 'mock',
              content: '',
              tokensUsed: 5,
              functionCalls: [{ name: 'slow_renewal_tool', args: {} }],
            })
            .mockResolvedValueOnce({
              provider: 'mock',
              content: 'Done.',
              tokensUsed: 5,
            }),
        } as never,
        {
          get: () => longTool,
          getTool: () => longTool,
          listForAgent: () => [longTool],
        } as never,
        { checkPermission: vi.fn().mockReturnValue({ allowed: true }) } as never,
        repo,
        { updateStatus: vi.fn().mockResolvedValue(undefined) } as never,
      );

      const first = await engine.execute({
        taskId: 'task-slow-hb',
        operationId: 'op-slow-hb',
        agentId: 'developer',
        objective: 'Test sequential heartbeat',
        memoryEnabled: false,
        maxTurns: 2,
      });

      const resumePromise = engine.resumeAfterApproval(
        first.pendingApproval!.id,
        'approved',
        'owner@example.com',
      );
      await vi.advanceTimersByTimeAsync(41_000);
      expect(renewalCalls).toBe(1);
      await vi.advanceTimersByTimeAsync(15_000);
      const res = await resumePromise;
      expect(res.execution.status).toBe('completed');
    } finally {
      vi.useRealTimers();
    }
  });

  it('prevents a late tool result from overwriting outcome_unknown after ownership is lost', async () => {
    const { InMemoryToolExecutionRepository } = await import('../src/core/cap03Repositories');
    const repo = new InMemoryToolExecutionRepository();
    const now = new Date().toISOString();

    await repo.recordToolCall({
      id: 'tc-late-1',
      executionId: 'exec-late-1',
      turnNumber: 1,
      callId: 'call-late-1',
      toolId: 'late_tool',
      argsHash: 'hash-late-1',
      idempotencyKey: 'idem-late-1',
      policyDecision: 'AWAITING_APPROVAL',
      policyReason: 'ok',
      status: 'awaiting_approval',
      retryCount: 0,
      durationMs: 0,
      createdAt: now,
    });

    expect(await repo.claimToolCallForExecution('tc-late-1', 'owner-late', 10)).toBe(true);
    expect(await repo.markToolCallExecuting('tc-late-1', 'owner-late')).toBe(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(await repo.reconcileExpiredExecutingToolCall('tc-late-1')).toBe(true);

    // Late completion from owner-late must be rejected
    expect(
      await repo.completeToolCallIfOwner('tc-late-1', 'owner-late', {
        observationSummary: 'late-result',
        durationMs: 30,
        retryCount: 0,
      }),
    ).toBe(false);

    const calls = await repo.listToolCalls('exec-late-1');
    expect(calls[0]?.status).toBe('outcome_unknown');
  });

  it('prevents a late-resolving uncooperative tool in ReactToolEngine.resumeAfterApproval() from overwriting reconciled outcome_unknown on shared SQLite', async () => {
    vi.useFakeTimers();
    try {
      const { ReactToolEngine } = await import('../src/core/reactToolEngine');
      const { D1ToolExecutionRepository } = await import('../src/core/cap03Repositories');
      const { DatabaseSync } = await import('node:sqlite');
      const sqlite = new DatabaseSync(':memory:');
      sqlite.exec(`
        CREATE TABLE tool_executions (
          id TEXT PRIMARY KEY,
          task_id TEXT NOT NULL,
          agent_id TEXT NOT NULL,
          objective TEXT NOT NULL,
          status TEXT NOT NULL,
          turn_count INTEGER NOT NULL DEFAULT 0,
          tool_call_count INTEGER NOT NULL DEFAULT 0,
          tokens_used INTEGER NOT NULL DEFAULT 0,
          final_output TEXT,
          error_details TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE tool_calls (
          id TEXT PRIMARY KEY,
          execution_id TEXT NOT NULL,
          turn_number INTEGER NOT NULL,
          call_id TEXT NOT NULL,
          tool_id TEXT NOT NULL,
          args_hash TEXT NOT NULL,
          idempotency_key TEXT NOT NULL UNIQUE,
          policy_decision TEXT NOT NULL,
          policy_reason TEXT NOT NULL,
          status TEXT NOT NULL,
          retry_count INTEGER NOT NULL DEFAULT 0,
          observation_summary TEXT,
          duration_ms INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          completed_at TEXT,
          claim_owner TEXT,
          claimed_at TEXT,
          lease_expires_at TEXT,
          execution_started_at TEXT
        );
        CREATE TABLE tool_approvals (
          id TEXT PRIMARY KEY,
          execution_id TEXT NOT NULL,
          tool_call_id TEXT NOT NULL,
          tool_id TEXT NOT NULL,
          agent_id TEXT NOT NULL,
          args_json TEXT NOT NULL,
          status TEXT NOT NULL,
          decided_by TEXT,
          decided_at TEXT,
          reason TEXT,
          created_at TEXT NOT NULL
        );
      `);

      const makeD1 = () => ({
        prepare: (sql: string) => ({
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          bind: (...args: any[]) => ({
            run: async () => {
              const info = sqlite.prepare(sql).run(...args);
              return { meta: { changes: info.changes } };
            },
            first: async <T = unknown>() => (sqlite.prepare(sql).get(...args) as T | undefined) ?? null,
            all: async <T = unknown>() => ({ results: sqlite.prepare(sql).all(...args) as T[] }),
          }),
        }),
      });

      const repoA = new D1ToolExecutionRepository(makeD1() as never);
      const repoB = new D1ToolExecutionRepository(makeD1() as never);
      vi.spyOn(repoA, 'renewToolCallLease').mockResolvedValue(false);
      let execCount = 0;
      let resolveLate!: (val: { ok: true; output: { late: true } }) => void;

      const uncooperativeTool = {
        id: 'e2e_late_tool',
        name: 'e2e_late_tool',
        description: 'Ignores AbortSignal and resolves late',
        idempotent: true,
        requiresOwnerApproval: true,
        allowedRoles: ['developer'],
        requiredPermission: 'read_only' as const,
        timeoutMs: 120_000,
        inputSchema: { type: 'object' as const, properties: {}, required: [] },
        execute: () => {
          execCount += 1;
          return new Promise<{ ok: true; output: { late: true } }>((resolve) => {
            resolveLate = resolve;
          });
        },
      };

      const engine = new ReactToolEngine(
        {
          generate: vi.fn().mockResolvedValueOnce({
            provider: 'mock',
            content: '',
            tokensUsed: 5,
            functionCalls: [{ name: 'e2e_late_tool', args: {} }],
          }),
        } as never,
        {
          get: () => uncooperativeTool,
          getTool: () => uncooperativeTool,
          listForAgent: () => [uncooperativeTool],
        } as never,
        { checkPermission: vi.fn().mockReturnValue({ allowed: true }) } as never,
        repoA,
        { updateStatus: vi.fn().mockResolvedValue(undefined) } as never,
      );

      const first = await engine.execute({
        taskId: 'task-e2e-late',
        operationId: 'op-e2e-late',
        agentId: 'developer',
        objective: 'Test E2E late result',
        memoryEnabled: false,
        maxTurns: 2,
      });

      const resumePromise = engine.resumeAfterApproval(
        first.pendingApproval!.id,
        'approved',
        'owner@example.com',
      );
      const rejection = expect(resumePromise).rejects.toThrow('LEASE_LOST');

      // Advance past 20s heartbeat so LEASE_LOST fires, then past 60s lease so repoB reconciles it to outcome_unknown
      await vi.advanceTimersByTimeAsync(20_050);
      await rejection;
      await vi.advanceTimersByTimeAsync(45_000);
      await repoB.reconcileExpiredExecutingToolCall(first.pendingApproval!.toolCallId);

      // Now the uncooperative tool resolves late
      resolveLate({ ok: true, output: { late: true } });
      await Promise.resolve();
      await Promise.resolve();

      const calls = await repoB.listToolCalls(first.execution.id);
      expect(execCount).toBe(1);
      expect(calls[0]?.status).toBe('outcome_unknown');
      sqlite.close();
    } finally {
      vi.useRealTimers();
    }
  });

  it('hydrates legacy business_development records as analyst in D1 repositories', async () => {
    const { D1ToolExecutionRepository } = await import('../src/core/cap03Repositories');
    const { DatabaseSync } = await import('node:sqlite');
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec(`
      CREATE TABLE tool_executions (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        objective TEXT NOT NULL,
        status TEXT NOT NULL,
        turn_count INTEGER NOT NULL DEFAULT 0,
        tool_call_count INTEGER NOT NULL DEFAULT 0,
        tokens_used INTEGER NOT NULL DEFAULT 0,
        final_output TEXT,
        error_details TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    const now = new Date().toISOString();
    sqlite
      .prepare(
        `INSERT INTO tool_executions (id, task_id, agent_id, objective, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('exec-legacy-1', 'task-legacy-1', 'business_development', 'Legacy growth task', 'completed', now, now);

    const d1 = {
      prepare: (sql: string) => ({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        bind: (...args: any[]) => ({
          first: async <T = unknown>() => (sqlite.prepare(sql).get(...args) as T | undefined) ?? null,
        }),
      }),
    };

    const repo = new D1ToolExecutionRepository(d1 as never);
    const hydrated = await repo.getExecution('exec-legacy-1');
    expect(hydrated?.agentId).toBe('analyst');
    sqlite.close();
  });
});
