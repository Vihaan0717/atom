import { describe, expect, it, vi } from 'vitest';
import { AgentCommunicationBus } from '../src/core/agentBus';
import { InMemoryAgentMessageRepository } from '../src/core/repositories';
import {
  AgentContextAuthority,
  canAgentAcceptDelegation,
  D1ProtocolAuditRepository,
  discoverAgentsByCapability,
  InMemoryProtocolAuditRepository,
  InterAgentProtocolRouter,
  reconstructEnvelopeFromRecord,
  resolveProtocolSecret,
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

  it('refuses production protocol initialization without 32+ char AGENT_PROTOCOL_SECRET', () => {
    expect(() => resolveProtocolSecret({ AEGIS_ENV: 'production' })).toThrow(/BLOCKED_CONFIGURATION/);
    expect(() => resolveProtocolSecret({ AEGIS_ENV: 'production', AGENT_PROTOCOL_SECRET: 'too-short' })).toThrow(
      /BLOCKED_CONFIGURATION/
    );
    expect(() => new InterAgentProtocolRouter(new AgentCommunicationBus(new InMemoryAgentMessageRepository()), 'short')).toThrow(
      /BLOCKED_CONFIGURATION/
    );
  });

  it('serializes concurrent acknowledgements and persists audit/ack across D1ProtocolAuditRepository instances', async () => {
    const auditRows: Array<Record<string, unknown>> = [];
    const ackSet = new Set<string>();
    const fakeD1 = {
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            return {
              async run() {
                if (sql.includes('INTO protocol_audit_log')) {
                  auditRows.push({
                    audit_id: args[0],
                    message_id: args[1],
                    correlation_id: args[2],
                    sender_agent: args[3],
                    receiver_agent: args[4],
                    action: args[5],
                    reason: args[6],
                    timestamp: args[7],
                  });
                  return { meta: { changes: 1 } };
                }
                if (sql.includes('INSERT OR IGNORE INTO protocol_acknowledgements')) {
                  const msgId = String(args[0]);
                  if (ackSet.has(msgId)) return { meta: { changes: 0 } };
                  ackSet.add(msgId);
                  return { meta: { changes: 1 } };
                }
                return { meta: { changes: 0 } };
              },
              async all() {
                if (sql.includes('WHERE correlation_id = ?')) {
                  return { results: auditRows.filter((r) => r.correlation_id === args[0]) };
                }
                return { results: auditRows };
              },
            };
          },
          async all() {
            return { results: auditRows };
          },
        };
      },
    } as unknown as D1Database;

    const repo = new InMemoryAgentMessageRepository();
    const bus = new AgentCommunicationBus(repo);
    const authority = new AgentContextAuthority();
    const d1Audit1 = new D1ProtocolAuditRepository(fakeD1);
    const router1 = new InterAgentProtocolRouter(bus, SECRET, d1Audit1, authority);

    const res = await router1.sendDelegationFromContext(authority.issueContext('commander'), {
      taskId: 'task-d1',
      workflowId: 'wf-d1',
      receiverAgent: 'developer',
      messageType: 'task.assigned',
      payload: { target: 'd1' },
      correlationId: 'corr-d1',
    });
    expect(res.accepted).toBe(true);

    // Simulate new isolate/router instance reading from the same D1
    const d1Audit2 = new D1ProtocolAuditRepository(fakeD1);
    const router2 = new InterAgentProtocolRouter(bus, SECRET, d1Audit2, authority);
    const devCtx = authority.issueContext('developer');

    const [ack1, ack2] = await Promise.all([
      router2.acknowledgeWithContext(devCtx, res.envelope!),
      router2.acknowledgeWithContext(devCtx, res.envelope!),
    ]);
    expect([ack1.ok, ack2.ok].filter(Boolean).length).toBe(1);

    const trail = await router2.getAuditTrail('corr-d1');
    expect(trail.map((e) => e.action)).toEqual(['dispatched', 'acknowledged']);
  });

  it('does not silently report accepted: true when audit persistence fails', async () => {
    const repo = new InMemoryAgentMessageRepository();
    const bus = new AgentCommunicationBus(repo);
    const authority = new AgentContextAuthority();
    const failingAuditRepo = new InMemoryProtocolAuditRepository();
    vi.spyOn(failingAuditRepo, 'append').mockRejectedValue(new Error('D1_WRITE_FAILED'));

    const router = new InterAgentProtocolRouter(bus, SECRET, failingAuditRepo, authority);
    await expect(
      router.sendDelegationFromContext(authority.issueContext('jarvis'), {
        taskId: 'task-fail-audit',
        workflowId: 'wf-fail-audit',
        receiverAgent: 'research',
        messageType: 'task.assigned',
        payload: { query: 'test' },
      })
    ).rejects.toThrow('D1_WRITE_FAILED');
  });

  it('recovers missing acknowledgement audit record on retry after audit append failure', async () => {
    const repo = new InMemoryAgentMessageRepository();
    const bus = new AgentCommunicationBus(repo);
    const auditRepo = new InMemoryProtocolAuditRepository();
    const authority = new AgentContextAuthority();
    const router = new InterAgentProtocolRouter(bus, SECRET, auditRepo, authority);

    const res = await router.sendDelegationFromContext(authority.issueContext('commander'), {
      taskId: 'task-recover',
      workflowId: 'wf-recover',
      receiverAgent: 'developer',
      messageType: 'task.assigned',
      payload: { step: 1 },
      correlationId: 'corr-recover',
    });
    expect(res.accepted).toBe(true);

    const devCtx = authority.issueContext('developer');
    const appendSpy = vi.spyOn(auditRepo, 'append').mockRejectedValueOnce(new Error('TRANSIENT_AUDIT_ERR'));

    await expect(router.acknowledgeWithContext(devCtx, res.envelope!)).rejects.toThrow('TRANSIENT_AUDIT_ERR');
    appendSpy.mockRestore();

    // Retry detects ack row exists without audit row and recovers the missing audit record
    const retryAck = await router.acknowledgeWithContext(devCtx, res.envelope!);
    expect(retryAck.ok).toBe(false);

    const trail = await router.getAuditTrail('corr-recover');
    expect(trail.map((e) => e.action)).toEqual(['dispatched', 'acknowledged']);
    expect(trail[1].reason).toBe('recovered_missing_audit');
  });

  it('fails closed in production Worker when DB is missing even with valid AGENT_PROTOCOL_SECRET', async () => {
    const res = await handleRequest(
      new Request('http://localhost/api/jarvis/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-aegis-dev-user': 'local-owner' },
        body: JSON.stringify({ prompt: 'Hello' }),
      }),
      {
        AEGIS_ENV: 'production',
        AUTH_MODE: 'development',
        AGENT_PROTOCOL_SECRET: SECRET,
      }
    );
    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain('D1 database (DB) is required');
  });

  it('applies 0014 migration on real SQLite and enforces unique ack + durable audit', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const { DatabaseSync } = await import('node:sqlite');

    const db = new DatabaseSync(':memory:');
    const migrationSql = readFileSync(
      resolve(process.cwd(), 'migrations/0014_protocol_audit_and_acknowledgements.sql'),
      'utf8'
    );
    db.exec(migrationSql);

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
                const rows = db.prepare(sql).all(...(args as never[]));
                return { results: rows };
              },
            };
          },
          async all() {
            const rows = db.prepare(sql).all();
            return { results: rows };
          },
        };
      },
    } as unknown as D1Database;

    const repo = new InMemoryAgentMessageRepository();
    const bus = new AgentCommunicationBus(repo);
    const authority = new AgentContextAuthority();

    const routerA = new InterAgentProtocolRouter(bus, SECRET, new D1ProtocolAuditRepository(sqliteD1), authority);
    const res = await routerA.sendDelegationFromContext(authority.issueContext('commander'), {
      taskId: 'task-sqlite',
      workflowId: 'wf-sqlite',
      receiverAgent: 'developer',
      messageType: 'task.assigned',
      payload: { target: 'sqlite' },
      correlationId: 'corr-sqlite',
    });
    expect(res.accepted).toBe(true);

    const routerB = new InterAgentProtocolRouter(bus, SECRET, new D1ProtocolAuditRepository(sqliteD1), authority);
    const routerC = new InterAgentProtocolRouter(bus, SECRET, new D1ProtocolAuditRepository(sqliteD1), authority);
    const devCtx = authority.issueContext('developer');

    const [a, b] = await Promise.all([
      routerB.acknowledgeWithContext(devCtx, res.envelope!),
      routerC.acknowledgeWithContext(devCtx, res.envelope!),
    ]);
    expect([a.ok, b.ok].filter(Boolean).length).toBe(1);

    const ackCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM protocol_acknowledgements').get() as { cnt: number };
    expect(ackCountRow.cnt).toBe(1);

    const freshAuditRepo = new D1ProtocolAuditRepository(sqliteD1);
    const persistedTrail = await freshAuditRepo.listByCorrelation('corr-sqlite');
    expect(persistedTrail.map((e) => e.action)).toEqual(['dispatched', 'acknowledged']);
    db.close();
  });

  it('converges on exactly one acknowledged audit row under concurrent ack + recovery race on SQLite', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const { DatabaseSync } = await import('node:sqlite');

    const db = new DatabaseSync(':memory:');
    db.exec(readFileSync(resolve(process.cwd(), 'migrations/0014_protocol_audit_and_acknowledgements.sql'), 'utf8'));
    db.exec(readFileSync(resolve(process.cwd(), 'migrations/0015_protocol_audit_acknowledged_unique.sql'), 'utf8'));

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

    const repo = new InMemoryAgentMessageRepository();
    const bus = new AgentCommunicationBus(repo);
    const authority = new AgentContextAuthority();
    const devCtx = authority.issueContext('developer');

    const audit1 = new D1ProtocolAuditRepository(sqliteD1);
    const router1 = new InterAgentProtocolRouter(bus, SECRET, audit1, authority);
    const res = await router1.sendDelegationFromContext(authority.issueContext('commander'), {
      taskId: 'task-race',
      workflowId: 'wf-race',
      receiverAgent: 'developer',
      messageType: 'task.assigned',
      payload: { target: 'race' },
      correlationId: 'corr-race',
    });
    expect(res.accepted).toBe(true);

    // Pause router1 after tryAcknowledge() succeeds, before append() runs
    let notifyAckAcquired!: () => void;
    const ackAcquired = new Promise<void>((r) => {
      notifyAckAcquired = r;
    });
    let releaseAppend!: () => void;
    const appendReleased = new Promise<void>((r) => {
      releaseAppend = r;
    });

    const origAppend = audit1.append.bind(audit1);
    vi.spyOn(audit1, 'append').mockImplementationOnce(async (entry) => {
      notifyAckAcquired();
      await appendReleased;
      return origAppend(entry);
    });

    const firstAckPromise = router1.acknowledgeWithContext(devCtx, res.envelope!);
    await ackAcquired;

    // Second router instance attempts recovery during the pause
    const audit2 = new D1ProtocolAuditRepository(sqliteD1);
    const router2 = new InterAgentProtocolRouter(bus, SECRET, audit2, authority);
    const secondAck = await router2.acknowledgeWithContext(devCtx, res.envelope!);
    expect(secondAck.ok).toBe(false);

    releaseAppend();
    const firstAck = await firstAckPromise;
    expect(firstAck.ok).toBe(true);

    const ackCount = db.prepare('SELECT COUNT(*) AS cnt FROM protocol_acknowledgements').get() as { cnt: number };
    const auditAckCount = db
      .prepare("SELECT COUNT(*) AS cnt FROM protocol_audit_log WHERE message_id = ? AND action = 'acknowledged'")
      .get(res.envelope!.messageId) as { cnt: number };

    expect(ackCount.cnt).toBe(1);
    expect(auditAckCount.cnt).toBe(1);
    db.close();
  });
});
