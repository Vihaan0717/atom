/**
 * AEGIS Adaptive Core A3: Experience-to-Learning Pipeline & Memory Curation Tests
 */

import { describe, expect, it } from 'vitest';
import {
  LearningProposalEngine,
  RedactionFilter,
} from '../src/core/learningProposalEngine';
import {
  InMemoryLearningRepository,
} from '../src/core/learningRepositories';
import {
  InMemoryKnowledgeMemoryRepository,
} from '../src/core/cap07Repositories';
import { AgentRuntimeCoordinator, InMemoryTaskLifecycleRepository } from '../src/core/agentRuntimeCoordinator';
import { ReactToolEngine } from '../src/core/reactToolEngine';
import { Cap03ToolRegistry } from '../src/core/toolRegistry';
import { SecurityGateway } from '../src/core/securityGateway';
import { QuotaGuard, ScriptedModelAdapter } from '../src/core/aiAdapter';
import { InMemoryQuotaRepository } from '../src/core/cap02Repositories';
import { InMemoryToolExecutionRepository } from '../src/core/cap03Repositories';
import worker from '../src/worker/index';

// Minimal D1 Mock for Worker Endpoints
class MockD1LearningDB {
  public experiences: any[] = [];
  public proposals: any[] = [];

  prepare(sql: string) {
    const db = this;
    const makeExec = (args: any[] = []) => ({
      bind(...newArgs: any[]) {
        return makeExec([...args, ...newArgs]);
      },
      async run() {
        if (sql.includes('INSERT OR IGNORE INTO learning_experience_events')) {
          db.experiences.push({
            id: args[0],
            task_id: args[1],
            execution_id: args[2],
            agent_id: args[3],
            scope: args[4],
            outcome: args[5],
            summary: args[6],
            tool_call_count: args[7],
            tokens_used: args[8],
            error_details: args[9],
            redacted_trace: args[10],
            idempotency_key: args[11],
            created_at: args[12],
          });
        } else if (sql.includes('INSERT OR REPLACE INTO learning_proposals')) {
          const existingIndex = db.proposals.findIndex((p) => p.id === args[0]);
          const record = {
            id: args[0],
            experience_id: args[1],
            proposal_type: args[2],
            scope: args[3],
            title: args[4],
            cause: args[5],
            symptom: args[6],
            attempt: args[7],
            verified_fix: args[8],
            confidence_rationale: args[9],
            status: args[10],
            evidence_refs: args[11],
            content_hash: args[12],
            deduplication_key: args[13],
            promoted_target_id: args[14],
            promoted_target_type: args[15],
            reviewed_by: args[16],
            rejection_reason: args[17],
            valid_from: args[18],
            valid_until: args[19],
            last_verified_at: args[20],
            created_at: args[21],
            updated_at: args[22],
          };
          if (existingIndex >= 0) db.proposals[existingIndex] = record;
          else db.proposals.push(record);
        }
        return { success: true };
      },
      async first() {
        if (sql.includes('FROM learning_experience_events WHERE idempotency_key = ?')) {
          const e = db.experiences.find((x) => x.idempotency_key === args[0]);
          if (!e) return null;
          return {
            id: e.id,
            task_id: e.task_id,
            execution_id: e.execution_id,
            agent_id: e.agent_id,
            scope: e.scope,
            outcome: e.outcome,
            summary: e.summary,
            tool_call_count: e.tool_call_count,
            tokens_used: e.tokens_used,
            error_details: e.error_details,
            redacted_trace: e.redacted_trace,
            idempotency_key: e.idempotency_key,
            created_at: e.created_at,
          };
        }
        if (sql.includes('FROM learning_proposals WHERE id = ?')) {
          const p = db.proposals.find((x) => x.id === args[0]);
          if (!p) return null;
          return {
            id: p.id,
            experience_id: p.experience_id,
            proposal_type: p.proposal_type,
            scope: p.scope,
            title: p.title,
            cause: p.cause,
            symptom: p.symptom,
            attempt: p.attempt,
            verified_fix: p.verified_fix,
            confidence_rationale: p.confidence_rationale,
            status: p.status,
            evidence_refs: JSON.stringify(p.evidence_refs || []),
            content_hash: p.content_hash,
            deduplication_key: p.deduplication_key,
            promoted_target_id: p.promoted_target_id,
            promoted_target_type: p.promoted_target_type,
            reviewed_by: p.reviewed_by,
            rejection_reason: p.rejection_reason,
            valid_from: p.valid_from,
            valid_until: p.valid_until,
            last_verified_at: p.last_verified_at,
            created_at: p.created_at,
            updated_at: p.updated_at,
          };
        }
        if (sql.includes('FROM learning_proposals WHERE deduplication_key = ?')) {
          const p = db.proposals.find((x) => x.deduplication_key === args[0]);
          if (!p) return null;
          return {
            id: p.id,
            experience_id: p.experience_id,
            proposal_type: p.proposal_type,
            scope: p.scope,
            title: p.title,
            cause: p.cause,
            symptom: p.symptom,
            attempt: p.attempt,
            verified_fix: p.verified_fix,
            confidence_rationale: p.confidence_rationale,
            status: p.status,
            evidence_refs: JSON.stringify(p.evidence_refs || []),
            content_hash: p.content_hash,
            deduplication_key: p.deduplication_key,
            promoted_target_id: p.promoted_target_id,
            promoted_target_type: p.promoted_target_type,
            reviewed_by: p.reviewed_by,
            rejection_reason: p.rejection_reason,
            valid_from: p.valid_from,
            valid_until: p.valid_until,
            last_verified_at: p.last_verified_at,
            created_at: p.created_at,
            updated_at: p.updated_at,
          };
        }
        return null;
      },
      async all() {
        if (sql.includes('FROM learning_proposals')) {
          return {
            results: db.proposals.map((p) => ({
              id: p.id,
              experience_id: p.experience_id,
              proposal_type: p.proposal_type,
              scope: p.scope,
              title: p.title,
              cause: p.cause,
              symptom: p.symptom,
              attempt: p.attempt,
              verified_fix: p.verified_fix,
              confidence_rationale: p.confidence_rationale,
              status: p.status,
              evidence_refs: JSON.stringify(p.evidence_refs || []),
              content_hash: p.content_hash,
              deduplication_key: p.deduplication_key,
              promoted_target_id: p.promoted_target_id,
              promoted_target_type: p.promoted_target_type,
              reviewed_by: p.reviewed_by,
              rejection_reason: p.rejection_reason,
              valid_from: p.valid_from,
              valid_until: p.valid_until,
              last_verified_at: p.last_verified_at,
              created_at: p.created_at,
              updated_at: p.updated_at,
            })),
          };
        }
        return { results: [] };
      },
    });

    return makeExec();
  }
}

describe('Milestone A3: Redaction & Privacy Filter', () => {
  it('scrubs API keys, Bearer tokens, phone numbers, and secrets', () => {
    const raw = 'Found key AIzaSyD3x92kLmNoPqRsTuVwXyZ123456789012 and token Bearer eyJhbGciOiJIUzI1Ni. Contact +919876543210';
    const redacted = RedactionFilter.redact(raw);

    expect(redacted).not.toContain('AIzaSyD');
    expect(redacted).not.toContain('eyJhbGciOiJI');
    expect(redacted).not.toContain('+919876543210');
    expect(redacted).toContain('[REDACTED_SECRET]');
  });
});

describe('Milestone A3: Learning Proposal Engine & Extraction', () => {
  it('extracts a verified failure pattern proposal when a fix was applied', async () => {
    const repo = new InMemoryLearningRepository();
    const engine = new LearningProposalEngine(repo);

    const result = await engine.ingestExperience({
      taskId: 'task-fail-fix-01',
      agentId: 'developer',
      scope: 'project:atom',
      objective: 'Fix recursive schema deadlock with key sk-1234567890abcdef12345678',
      outcome: 'failed',
      toolCallCount: 3,
      tokensUsed: 450,
      errorDetails: 'Deadlock encountered in cyclic schema definition',
      verifiedFixApplied: 'Break cycle by lazily evaluating reference node',
      evidenceRefs: ['test:schema_cycle.test.ts'],
    });

    expect(result.experience.summary).toContain('[REDACTED_SECRET]');
    expect(result.proposalsGenerated).toHaveLength(1);

    const proposal = result.proposalsGenerated[0];
    expect(proposal.proposalType).toBe('failure_pattern');
    expect(proposal.status).toBe('VERIFIED');
    expect(proposal.verifiedFix).toBe('Break cycle by lazily evaluating reference node');
    expect(proposal.scope).toBe('project:atom');
  });

  it('rejects transient errors (timeouts, 429s) from becoming universal code lessons', async () => {
    const repo = new InMemoryLearningRepository();
    const engine = new LearningProposalEngine(repo);

    const result = await engine.ingestExperience({
      taskId: 'task-transient-02',
      agentId: 'research',
      objective: 'Fetch external documentation',
      outcome: 'failed',
      toolCallCount: 1,
      tokensUsed: 50,
      errorDetails: 'HTTP 429 Too Many Requests: Rate limit exceeded',
    });

    expect(result.experience.outcome).toBe('failed');
    expect(result.proposalsGenerated).toHaveLength(0); // Zero code lessons from transient rate limit
  });

  it('enforces idempotent experience ingestion', async () => {
    const repo = new InMemoryLearningRepository();
    const engine = new LearningProposalEngine(repo);

    const input = {
      taskId: 'task-idemp-03',
      executionId: 'exec-03',
      agentId: 'developer',
      objective: 'Standard build verification',
      outcome: 'success' as const,
      toolCallCount: 2,
      tokensUsed: 100,
    };

    const first = await engine.ingestExperience(input);
    const second = await engine.ingestExperience(input);

    expect(first.experience.id).toBe(second.experience.id);
  });

  it('detects and records contradictions when an opposing fix is submitted for the same symptom', async () => {
    const repo = new InMemoryLearningRepository();
    const engine = new LearningProposalEngine(repo);

    // Initial fix
    await engine.ingestExperience({
      taskId: 'task-contra-01',
      agentId: 'developer',
      scope: 'global',
      objective: 'Fix port conflict',
      outcome: 'failed',
      toolCallCount: 2,
      tokensUsed: 120,
      errorDetails: 'Port 8080 already in use',
      verifiedFixApplied: 'Kill PID holding port 8080',
    });

    // Conflicting fix for identical error
    await engine.ingestExperience({
      taskId: 'task-contra-02',
      agentId: 'developer',
      scope: 'global',
      objective: 'Fix port conflict on machine B',
      outcome: 'failed',
      toolCallCount: 2,
      tokensUsed: 130,
      errorDetails: 'Port 8080 already in use',
      verifiedFixApplied: 'Bind to ephemeral random port instead of killing PID',
    });

    const contradictions = await repo.listContradictions();
    expect(contradictions.length).toBeGreaterThanOrEqual(1);
    expect(contradictions[0].contradictionType).toBe('direct_conflict');
  });
});

describe('Milestone A3: Proposal Lifecycle & Promotion Governance', () => {
  it('enforces strict state transitions and promotes to memory upon activation', async () => {
    const learningRepo = new InMemoryLearningRepository();
    const knowledgeRepo = new InMemoryKnowledgeMemoryRepository();
    const engine = new LearningProposalEngine(learningRepo, knowledgeRepo);

    const ing = await engine.ingestExperience({
      taskId: 'task-promo-01',
      agentId: 'developer',
      scope: 'project:core',
      objective: 'Prevent sqlite locked error',
      outcome: 'failed',
      toolCallCount: 3,
      tokensUsed: 200,
      errorDetails: 'database is locked',
      verifiedFixApplied: 'Wrap concurrent writes in BEGIN IMMEDIATE transaction',
    });

    const proposal = ing.proposalsGenerated[0];
    expect(proposal.status).toBe('VERIFIED');

    // Attempt illegal transition directly from VERIFIED to DRAFT
    await expect(engine.transitionProposal(proposal.id, 'DRAFT')).rejects.toThrow(/Illegal state transition/);

    // Transition VERIFIED -> APPROVAL_PENDING -> ACTIVE
    await engine.transitionProposal(proposal.id, 'APPROVAL_PENDING');
    const active = await engine.transitionProposal(proposal.id, 'ACTIVE', {
      reviewer: 'owner',
    });

    expect(active.status).toBe('ACTIVE');

    // Verify it was promoted into CAP-07 knowledge/memory
    const memories = await knowledgeRepo.listMemories('project:core');
    expect(memories.length).toBeGreaterThan(0);
    expect(memories[0].content).toContain('Wrap concurrent writes in BEGIN IMMEDIATE');
  });

  it('prohibits skill proposals from becoming ACTIVE without owner approval and target skill ID', async () => {
    const repo = new InMemoryLearningRepository();
    const engine = new LearningProposalEngine(repo);

    const proposalId = 'prop-skill-01';
    await repo.saveProposal({
      id: proposalId,
      proposalType: 'skill_proposal',
      scope: 'global',
      title: 'Auto-compress CSS custom properties',
      confidenceRationale: 'Derived from 5 successful builds',
      status: 'APPROVAL_PENDING',
      evidenceRefs: ['task:build-01'],
      contentHash: 'hash123',
      deduplicationKey: 'dedup123',
      validFrom: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    // Activating without promotedTargetId should fail
    await expect(
      engine.transitionProposal(proposalId, 'ACTIVE', { reviewer: 'owner' })
    ).rejects.toThrow(/cannot become ACTIVE without a promoted CAP-02 skill ID/);
  });

  it('creates draft evaluation benchmark case from a verified proposal', async () => {
    const repo = new InMemoryLearningRepository();
    const engine = new LearningProposalEngine(repo);

    const ing = await engine.ingestExperience({
      taskId: 'task-eval-case-01',
      agentId: 'auditor',
      objective: 'Audit CSRF token leakage',
      outcome: 'failed',
      toolCallCount: 2,
      tokensUsed: 100,
      errorDetails: 'CSRF token exposed in query string',
      verifiedFixApplied: 'Pass CSRF token in custom header only',
    });

    const evalCase = await engine.proposeEvalCase(
      ing.proposalsGenerated[0].id,
      'Ensure CSRF tokens never appear in GET parameters',
      'HTTP 400 Bad Request if CSRF token in query'
    );

    expect(evalCase.status).toBe('draft');
    expect(evalCase.goal).toContain('CSRF');

    const listed = await repo.listEvalCases('draft');
    expect(listed).toHaveLength(1);
  });
});

describe('Milestone A3: Runtime Coordinator Integration', () => {
  it('emits learning experience automatically upon successful task execution', async () => {
    const lifecycleRepo = new InMemoryTaskLifecycleRepository();
    const learningRepo = new InMemoryLearningRepository();
    const engine = new LearningProposalEngine(learningRepo);

    const registry = new Cap03ToolRegistry();
    const gateway = new SecurityGateway();
    const toolExecRepo = new InMemoryToolExecutionRepository();

    const mockAI = {
      name: 'mock' as const,
      async generate(_req: any) {
        return {
          provider: 'mock' as const,
          content: 'Task completed cleanly with zero errors',
          functionCalls: [],
          tokensUsed: 15,
          pausedForQuota: false,
        };
      },
      async generateStructured<T>(_req: any) {
        return { data: null as T | null, raw: { provider: 'mock' as const, content: 'done', tokensUsed: 15, pausedForQuota: false } };
      },
      async healthCheck() {
        return { ok: true, provider: 'mock' as const, latencyMs: 1 };
      },
    };

    const reactEngine = new ReactToolEngine(mockAI, registry, gateway, toolExecRepo);
    const coordinator = new AgentRuntimeCoordinator(
      reactEngine,
      lifecycleRepo,
      undefined,
      undefined,
      undefined,
      engine
    );

    const task = await coordinator.submitTask({
      objective: 'Run diagnostic health check',
      agentId: 'jarvis',
    });

    const exec = await coordinator.executeTask(task.taskId);
    expect(exec.record.state).toBe('COMPLETED');

    // Experience event was recorded
    const experiences = await learningRepo.getExperienceByIdempotencyKey(`exp_${task.taskId}_${exec.record.executionId}`);
    expect(experiences).toBeDefined();
    expect(experiences?.outcome).toBe('success');
  });
});

describe('Milestone A3: Worker API Endpoints', () => {
  const env: any = {
    DB: new MockD1LearningDB(),
    AUTH_SECRET: 'test-secret',
    APP_ENV: 'test',
  };

  it('handles /api/learning/proposals/ingest and /api/learning/proposals', async () => {
    const ingestReq = new Request('http://localhost/api/learning/proposals/ingest', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-aegis-dev-user': 'local-owner',
      },
      body: JSON.stringify({
        taskId: 'worker-task-01',
        agentId: 'developer',
        objective: 'Resolve node crash on unhandled rejection',
        outcome: 'failed',
        toolCallCount: 2,
        tokensUsed: 80,
        errorDetails: 'UnhandledPromiseRejection',
        verifiedFixApplied: 'Register process.on unhandledRejection handler',
      }),
    });

    const ingestRes = await worker.fetch(ingestReq, env);
    expect(ingestRes.status).toBe(200);
    const ingestData = await ingestRes.json() as any;
    expect(ingestData.proposalsGenerated.length).toBe(1);

    const proposalId = ingestData.proposalsGenerated[0].id;

    // List proposals
    const listReq = new Request('http://localhost/api/learning/proposals', {
      method: 'GET',
      headers: {
        'x-aegis-dev-user': 'local-owner',
      },
    });
    const listRes = await worker.fetch(listReq, env);
    expect(listRes.status).toBe(200);
    const listData = await listRes.json() as any;
    expect(listData.proposals.length).toBeGreaterThanOrEqual(1);

    // Reject proposal
    const rejectReq = new Request(`http://localhost/api/learning/proposals/${proposalId}/reject`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-aegis-dev-user': 'local-owner',
      },
      body: JSON.stringify({ reason: 'Duplicate pattern' }),
    });
    const rejectRes = await worker.fetch(rejectReq, env);
    expect(rejectRes.status).toBe(200);
    const rejectData = await rejectRes.json() as any;
    expect(rejectData.proposal.status).toBe('REJECTED');
  });
});
