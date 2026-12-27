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
});
