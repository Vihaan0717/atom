import { describe, expect, it, vi } from 'vitest';
import {
  computeBackoffDelayMs,
  InMemoryMessageLifecycleStore,
  MessageLifecycleManager,
} from '../src/core/messageLifecycle';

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
  });
});
