import { describe, expect, it } from 'vitest';
import { MockModelAdapter, QuotaGuard } from '../src/core/aiAdapter';
import { SecurityGateway } from '../src/core/securityGateway';
import { CommanderService } from '../src/core/commanderService';
import { TaskStore } from '../src/core/taskStore';
import { AgentCommunicationBus } from '../src/core/agentBus';
import { SwarmOrchestrator } from '../src/core/swarmOrchestrator';
import {
  InMemoryAgentMessageRepository,
  InMemoryAgentRunRepository,
  InMemoryDecisionRepository,
  InMemoryTaskRepository,
  InMemoryWorkflowRepository,
} from '../src/core/repositories';

function createTestOrchestrator() {
  const ai = new MockModelAdapter(new QuotaGuard());
  const gateway = new SecurityGateway();
  const tasks = new InMemoryTaskRepository();
  const commander = new CommanderService(gateway, new TaskStore());
  const bus = new AgentCommunicationBus(new InMemoryAgentMessageRepository());
  const workflows = new InMemoryWorkflowRepository();
  const runs = new InMemoryAgentRunRepository();
  const decisions = new InMemoryDecisionRepository();

  const orchestrator = new SwarmOrchestrator(
    ai,
    gateway,
    commander,
    bus,
    tasks,
    workflows,
    runs,
    decisions,
  );

  return { orchestrator, tasks, workflows, runs, decisions };
}

describe('SwarmOrchestrator specialist handoff & Auditor verification (Stage 1.4A.1)', () => {
  it('persists specialist outputs and passes all 4 upstream deliverables to Auditor', async () => {
    const { orchestrator, runs, decisions } = createTestOrchestrator();

    const r1 = await orchestrator.execute('Research hydroponics', ['research']);
    const r2 = await orchestrator.execute('Analyze GreenSprout', ['analyst']);
    const r3 = await orchestrator.execute('Design website spec', ['developer']);
    const r4 = await orchestrator.execute('Draft business brief', ['document']);

    const auditResult = await orchestrator.execute(
      'Audit all 4 Stage 1.4A deliverables',
      ['auditor'],
      [r1.task.id, r2.task.id, r3.task.id, r4.task.id],
    );

    const auditRuns = await runs.listByWorkflow(auditResult.workflow.id);
    expect(auditRuns).toHaveLength(1);
    expect(auditRuns[0].agentId).toBe('auditor');
    expect(auditRuns[0].outputSummary).toContain('Verified 4 specialist output(s).');

    expect(auditResult.task.status).toBe('completed');
  });

  it('reports 0 specialist outputs when no upstreamTaskIds or inline specialists are present', async () => {
    const { orchestrator, runs } = createTestOrchestrator();

    const auditResult = await orchestrator.execute('Audit nothing', ['auditor']);
    const auditRuns = await runs.listByWorkflow(auditResult.workflow.id);
    expect(auditRuns[0].outputSummary).toContain('Verified 0 specialist output(s)');
  });
});
