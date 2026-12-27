import { describe, expect, it } from 'vitest';
import { AgentCommunicationBus } from '../src/core/agentBus';
import { InMemoryAgentMessageRepository } from '../src/core/repositories';
import {
  canAgentAcceptDelegation,
  discoverAgentsByCapability,
  InterAgentProtocolRouter,
  verifyEnvelope,
} from '../src/core/interAgentProtocol';

describe('Milestone 02.0 — Inter-Agent Communication Protocols', () => {
  const SECRET = 'test-inter-agent-protocol-secret';

  it('discovers agents by capability and enforces delegation permissions', () => {
    const researchers = discoverAgentsByCapability('web-research');
    expect(researchers.map((a) => a.id)).toEqual(['research']);

    expect(canAgentAcceptDelegation('jarvis', 'research', 'web-research')).toEqual({ allowed: true });
    expect(canAgentAcceptDelegation('research', 'jarvis').allowed).toBe(false);
    expect(canAgentAcceptDelegation('jarvis', 'analyst', 'web-research').allowed).toBe(false);
    expect(canAgentAcceptDelegation('jarvis', 'jarvis').allowed).toBe(false);
  });

  it('signs, dispatches, acknowledges, and audits a valid delegation envelope', async () => {
    const repo = new InMemoryAgentMessageRepository();
    const bus = new AgentCommunicationBus(repo);
    const router = new InterAgentProtocolRouter(bus, SECRET);

    const res = await router.sendDelegation({
      taskId: 'task-1',
      workflowId: 'wf-1',
      senderAgent: 'jarvis',
      receiverAgent: 'research',
      messageType: 'task.assigned',
      payload: { query: 'Nizamabad weather' },
      requiredCapability: 'web-research',
      correlationId: 'corr-100',
      idempotencyKey: 'idem-100',
      timeoutMs: 10_000,
    });

    expect(res.accepted).toBe(true);
    expect(res.envelope?.protocolVersion).toBe('2.0');
    expect(res.envelope?.signature).toMatch(/^[0-9a-f]{64}$/);

    const ack = await router.acknowledge(res.envelope!, 'research');
    expect(ack).toEqual({ ok: true });

    const audit = router.getAuditTrail('corr-100');
    expect(audit.map((a) => a.action)).toEqual(['dispatched', 'acknowledged']);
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
