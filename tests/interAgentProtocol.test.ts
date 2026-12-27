import { describe, expect, it, vi } from 'vitest';
import { AgentCommunicationBus } from '../src/core/agentBus';
import { InMemoryAgentMessageRepository } from '../src/core/repositories';
import {
  AgentContextAuthority,
  canAgentAcceptDelegation,
  discoverAgentsByCapability,
  InMemoryProtocolAuditRepository,
  InterAgentProtocolRouter,
  reconstructEnvelopeFromRecord,
  verifyEnvelope,
} from '../src/core/interAgentProtocol';
import { handleRequest } from '../src/worker/index';

describe('Milestone 02.0.2 — Protocol Security & Delivery Integrity', () => {
  const SECRET = 'test-inter-agent-protocol-secret-32chars';

  it('discovers agents by capability and enforces delegation permissions', () => {
    const researchers = discoverAgentsByCapability('web-research');
    expect(researchers.map((a) => a.id)).toEqual(['research']);

    expect(canAgentAcceptDelegation('jarvis', 'research', 'web-research')).toEqual({ allowed: true });
    expect(canAgentAcceptDelegation('research', 'jarvis').allowed).toBe(false);
    expect(canAgentAcceptDelegation('research', 'developer').allowed).toBe(false);
    expect(canAgentAcceptDelegation('jarvis', 'analyst', 'web-research').allowed).toBe(false);
    expect(canAgentAcceptDelegation('jarvis', 'jarvis').allowed).toBe(false);
  });

  it('rejects fabricated execution contexts and binds valid contexts to agent identity', async () => {
    const repo = new InMemoryAgentMessageRepository();
    const bus = new AgentCommunicationBus(repo);
    const auditRepo = new InMemoryProtocolAuditRepository();
    const authority = new AgentContextAuthority();
    const router = new InterAgentProtocolRouter(bus, SECRET, auditRepo, authority);

    // Fabricated context (not issued by AgentContextAuthority)
    const fabricated = { agentId: 'jarvis' as const, authenticated: true as const };
    const rejected = await router.sendDelegationFromContext(fabricated, {
      taskId: 'task-forged',
      workflowId: 'wf-forged',
      receiverAgent: 'research',
      messageType: 'task.assigned',
      payload: { query: 'forged' },
    });
    expect(rejected.accepted).toBe(false);
    expect(rejected.reason).toContain('Untrusted');

    // Valid context issued by authority
    const jarvisCtx = authority.issueContext('jarvis');
    const res = await router.sendDelegationFromContext(jarvisCtx, {
      taskId: 'task-1',
      workflowId: 'wf-1',
      receiverAgent: 'research',
      messageType: 'task.assigned',
      payload: { query: 'Nizamabad weather', _userNote: 'preserve-me' },
      requiredCapability: 'web-research',
      correlationId: 'corr-100',
      timeoutMs: 10_000,
    });

    expect(res.accepted).toBe(true);
    const stored = await repo.listByTask('task-1');
    expect(stored[0].id).toBe(res.envelope!.messageId);

    // Payload reconstruction preserves legitimate underscore-prefixed user fields
    const reconstructed = reconstructEnvelopeFromRecord(stored[0]);
    expect(reconstructed).not.toBeNull();
    expect(reconstructed!.payload._userNote).toBe('preserve-me');
    expect((await verifyEnvelope(reconstructed!, SECRET)).valid).toBe(true);
  });

  it('persists audit records across separate router instances and blocks duplicate/nonexistent acks', async () => {
    const repo = new InMemoryAgentMessageRepository();
    const bus = new AgentCommunicationBus(repo);
    const auditRepo = new InMemoryProtocolAuditRepository();
    const authority = new AgentContextAuthority();

    const router1 = new InterAgentProtocolRouter(bus, SECRET, auditRepo, authority);
    const commanderCtx = authority.issueContext('commander');
    const devCtx = authority.issueContext('developer');

    const res = await router1.sendDelegationFromContext(commanderCtx, {
      taskId: 'task-2',
      workflowId: 'wf-2',
      receiverAgent: 'developer',
      messageType: 'task.assigned',
      payload: { module: 'voice' },
      correlationId: 'corr-200',
    });
    expect(res.accepted).toBe(true);

    // Separate router instance sharing the same auditRepo & repo
    const router2 = new InterAgentProtocolRouter(bus, SECRET, auditRepo, authority);

    // Nonexistent message ack fails
    const fakeEnv = { ...res.envelope!, messageId: 'msg-does-not-exist' };
    const missingAck = await router2.acknowledgeWithContext(devCtx, fakeEnv);
    expect(missingAck.ok).toBe(false);
    expect(missingAck.reason).toContain('does not exist');

    // Valid ack succeeds
    const okAck = await router2.acknowledgeWithContext(devCtx, res.envelope!);
    expect(okAck).toEqual({ ok: true });

    // Duplicate ack fails cleanly without duplicate transition
    const dupAck = await router2.acknowledgeWithContext(devCtx, res.envelope!);
    expect(dupAck.ok).toBe(false);
    expect(dupAck.reason).toContain('already acknowledged');

    const audit = await router2.getAuditTrail('corr-200');
    expect(audit.map((a) => a.action)).toEqual(['dispatched', 'rejected', 'acknowledged']);
    expect(Object.isFrozen(audit[0])).toBe(true);
  });

  it('fails closed on production Worker /api/jarvis/command when AGENT_PROTOCOL_SECRET is missing', async () => {
    const res = await handleRequest(
      new Request('http://localhost/api/jarvis/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'Hello' }),
      }),
      {
        AEGIS_ENV: 'production',
        AUTH_MODE: 'development',
      }
    );
    // Note: localhost with AUTH_MODE: 'development' passes auth if x-aegis-dev-user is set;
    // test with x-aegis-dev-user to reach the AGENT_PROTOCOL_SECRET gate:
    const resWithAuth = await handleRequest(
      new Request('http://localhost/api/jarvis/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-aegis-dev-user': 'local-owner' },
        body: JSON.stringify({ prompt: 'Hello' }),
      }),
      {
        AEGIS_ENV: 'production',
        AUTH_MODE: 'development',
      }
    );
    expect(res.status).toBe(401);
    expect(resWithAuth.status).toBe(503);
    const body = (await resWithAuth.json()) as { error: string };
    expect(body.error).toContain('AGENT_PROTOCOL_SECRET');
  });

  it('prevents specialist execution when SwarmOrchestrator delegation fails', async () => {
    const { SwarmOrchestrator } = await import('../src/core/swarmOrchestrator');
    const { SecurityGateway } = await import('../src/core/securityGateway');
    const { CommanderService } = await import('../src/core/commanderService');
    const {
      InMemoryTaskRepository,
      InMemoryWorkflowRepository,
      InMemoryAgentRunRepository,
      InMemoryDecisionRepository,
    } = await import('../src/core/repositories');

    const ai = { generate: vi.fn() };
    const repo = new InMemoryAgentMessageRepository();
    const bus = new AgentCommunicationBus(repo);
    const authority = new AgentContextAuthority();
    const router = new InterAgentProtocolRouter(bus, SECRET, new InMemoryProtocolAuditRepository(), authority);
    vi.spyOn(router, 'sendDelegationFromContext').mockResolvedValue({
      accepted: false,
      reason: 'Simulated delegation rejection',
    });

    const orchestrator = new SwarmOrchestrator(
      ai as never,
      ({ checkPermission: () => ({ allowed: true }) } as never),
      ({ decomposeAndAssign: () => ({ steps: [{ step: 1, agentId: 'analyst', action: 'Analyze' }] }) } as never),
      bus,
      new InMemoryTaskRepository(),
      new InMemoryWorkflowRepository(),
      new InMemoryAgentRunRepository(),
      new InMemoryDecisionRepository(),
      undefined,
      router,
      authority
    );

    await expect(orchestrator.execute('Analyze budget', ['analyst'])).rejects.toThrow(
      /Protocol delegation rejected/
    );
    expect(ai.generate).not.toHaveBeenCalled();
  });
});
