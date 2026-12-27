import { describe, expect, it } from 'vitest';
import { AgentCommunicationBus } from '../src/core/agentBus';
import { InMemoryAgentMessageRepository } from '../src/core/repositories';
import {
  canAgentAcceptDelegation,
  discoverAgentsByCapability,
  InterAgentProtocolRouter,
  reconstructEnvelopeFromRecord,
  verifyEnvelope,
} from '../src/core/interAgentProtocol';

describe('Milestone 02.0 — Inter-Agent Communication Protocols', () => {
  const SECRET = 'test-inter-agent-protocol-secret';

  it('discovers agents by capability and enforces delegation permissions', () => {
    const researchers = discoverAgentsByCapability('web-research');
    expect(researchers.map((a) => a.id)).toEqual(['research']);

    expect(canAgentAcceptDelegation('jarvis', 'research', 'web-research')).toEqual({ allowed: true });
    expect(canAgentAcceptDelegation('research', 'jarvis').allowed).toBe(false);
    expect(canAgentAcceptDelegation('research', 'developer').allowed).toBe(false);
    expect(canAgentAcceptDelegation('jarvis', 'analyst', 'web-research').allowed).toBe(false);
    expect(canAgentAcceptDelegation('jarvis', 'jarvis').allowed).toBe(false);
  });

  it('signs, dispatches, acknowledges, and audits a valid delegation envelope', async () => {
    const repo = new InMemoryAgentMessageRepository();
    const bus = new AgentCommunicationBus(repo);
    const router = new InterAgentProtocolRouter(bus, SECRET);

    const res = await router.sendDelegationFromContext(
      { agentId: 'jarvis', authenticated: true },
      {
        taskId: 'task-1',
        workflowId: 'wf-1',
        receiverAgent: 'research',
        messageType: 'task.assigned',
        payload: { query: 'Nizamabad weather' },
        requiredCapability: 'web-research',
        correlationId: 'corr-100',
        timeoutMs: 10_000,
      }
    );

    expect(res.accepted).toBe(true);
    expect(res.envelope?.protocolVersion).toBe('2.0');
    expect(res.envelope?.signature).toMatch(/^[0-9a-f]{64}$/);

    // Persisted record has exact same messageId and reconstructs verifiable envelope
    const stored = await repo.listByTask('task-1');
    expect(stored.length).toBe(1);
    expect(stored[0].id).toBe(res.envelope!.messageId);
    const reconstructed = reconstructEnvelopeFromRecord(stored[0]);
    expect(reconstructed).not.toBeNull();
    expect((await verifyEnvelope(reconstructed!, SECRET)).valid).toBe(true);

    // Per-agent key isolation: spoofing senderAgent fails verification
    expect((await verifyEnvelope({ ...reconstructed!, senderAgent: 'commander' }, SECRET)).valid).toBe(false);

    const ack = await router.acknowledgeWithContext({ agentId: 'research', authenticated: true }, reconstructed!);
    expect(ack).toEqual({ ok: true });

    const audit = router.getAuditTrail('corr-100');
    expect(audit.map((a) => a.action)).toEqual(['dispatched', 'acknowledged']);
    expect(Object.isFrozen(audit[0])).toBe(true);

    // Deterministic default idempotencyKey blocks accidental retry without explicit key
    const retry = await router.sendDelegationFromContext(
      { agentId: 'jarvis', authenticated: true },
      {
        taskId: 'task-1',
        workflowId: 'wf-1',
        receiverAgent: 'research',
        messageType: 'task.assigned',
        payload: { query: 'Nizamabad weather' },
      }
    );
    expect(retry.accepted).toBe(false);
    expect(retry.reason).toContain('Duplicate idempotencyKey');
  });

  it('rejects tampered envelopes, wrong receiver, expired deadlines, and duplicate idempotency keys', async () => {
    const repo = new InMemoryAgentMessageRepository();
    const bus = new AgentCommunicationBus(repo);
    const router = new InterAgentProtocolRouter(bus, SECRET);

    const res = await router.sendDelegation({
      taskId: 'task-2',
      workflowId: 'wf-2',
      senderAgent: 'commander',
      receiverAgent: 'developer',
      messageType: 'task.assigned',
      payload: { module: 'voice' },
      correlationId: 'corr-200',
      idempotencyKey: 'idem-200',
      timeoutMs: 5_000,
    });
    expect(res.accepted).toBe(true);

    // Tampered payload
    const tampered = { ...res.envelope!, payload: { module: 'hacked' } };
    expect((await verifyEnvelope(tampered, SECRET)).valid).toBe(false);

    // Wrong receiver
    const wrongReceiver = await router.acknowledge(res.envelope!, 'auditor');
    expect(wrongReceiver.ok).toBe(false);

    // Expired deadline
    const futureMs = Date.parse(res.envelope!.deadlineAt) + 1000;
    const expiredAck = await router.acknowledge(res.envelope!, 'developer', futureMs);
    expect(expiredAck.ok).toBe(false);
    expect(expiredAck.reason).toContain('expired');

    // Duplicate idempotencyKey
    const dup = await router.sendDelegation({
      taskId: 'task-2',
      workflowId: 'wf-2',
      senderAgent: 'commander',
      receiverAgent: 'developer',
      messageType: 'task.assigned',
      payload: { module: 'voice' },
      correlationId: 'corr-200',
      idempotencyKey: 'idem-200',
    });
    expect(dup.accepted).toBe(false);
    expect(dup.reason).toContain('Duplicate idempotencyKey');
  });
});
