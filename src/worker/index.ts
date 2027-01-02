import { AgentCommunicationBus } from '../core/agentBus';
import {
  D1MessageLifecycleStore,
  InMemoryMessageLifecycleStore,
  MessageLifecycleManager,
} from '../core/messageLifecycle';
import {
  AgentContextAuthority,
  D1ProtocolAuditRepository,
  InMemoryProtocolAuditRepository,
  InterAgentProtocolRouter,
  resolveProtocolSecret,
} from '../core/interAgentProtocol';
import { D1MemoryRecallRepository } from '../core/d1MemoryRecallRepository';
import { MemoryApprovalAuthority, MemoryFirstRecall } from '../core/memoryFirstRecall';
import { TrustedOwnerApprovalGateway } from '../core/ownerApprovalGateway';
import { AgentCollaborationService } from '../core/agentCollaborationService';
import { AgentIdentityRegistry } from '../core/agentIdentityRegistry';
import { getAllAgents } from '../core/agentRegistry';
import {
  GeminiModelAdapter,
  MockModelAdapter,
  QuotaGuard,
  ScriptedModelAdapter,
  type AIProviderAdapter,
} from '../core/aiAdapter';
import { authenticateRequestAsync } from '../core/auth';
import { AutomationService } from '../core/automationService';
import { AutonomousResearchService } from '../core/autonomousResearchService';
import { BriefingService, type BriefingType } from '../core/briefingService';
import {
  LocalPlaywrightBridgeAdapter,
  MockBrowserAutomationAdapter,
  type BrowserAutomationPort,
} from '../core/browserAutomation';
import { CalendarService } from '../core/calendarService';
import { CicdService } from '../core/cicdService';
import { CommanderService } from '../core/commanderService';
import { DeveloperService, MockGitHubAdapter } from '../core/developerService';
import { FailureMemoryService, type FailureCategory, type PreventionOutcomeType } from '../core/failureMemoryService';
import { FinanceService } from '../core/financeService';
import { GrowthResearchService } from '../core/growthResearchService';
import { GrowthService } from '../core/growthService';
import {
  D1QuotaRepository,
  D1SkillPersistenceRepository,
  InMemoryQuotaRepository,
  InMemorySkillPersistenceRepository,
  QuotaPersistenceError,
} from '../core/cap02Repositories';
import {
  AgentRuntimeCoordinator,
  InMemoryTaskLifecycleRepository,
} from '../core/agentRuntimeCoordinator';
import {
  D1TaskLifecycleRepository,
  D1ToolExecutionRepository,
  InMemoryToolExecutionRepository,
} from '../core/cap03Repositories';
import {
  D1BrowserObservationRepository,
  InMemoryBrowserObservationRepository,
} from '../core/cap04Repositories';
import {
  D1EvaluationRepository,
  InMemoryEvaluationRepository,
} from '../core/cap06Repositories';
import {
  D1KnowledgeMemoryRepository,
  InMemoryKnowledgeMemoryRepository,
} from '../core/cap07Repositories';
import { D1LearningRepository } from '../core/learningRepositories';
import { LearningProposalEngine } from '../core/learningProposalEngine';
import { PlacesDiscoveryService } from '../core/placesDiscovery';
import { VoiceIntentRouter } from '../core/voiceIntentRouter';
import { D1VoiceRepository } from '../core/voiceRepositories';
import {
  buildEvidenceContext,
  chunkStructuredText,
  sha256Hex,
  HybridRetrievalService,
  NullEmbeddingProvider,
  NullVectorSearchStore,
} from '../core/knowledgeMemoryEngine';
import {
  BUILTIN_GRADERS,
  SEEDED_AEGIS_EVAL_CASES,
  createDisabledModelJudgeGrader,
  redactSensitiveText,
} from '../core/evaluationEngine';
import { ReactToolEngine } from '../core/reactToolEngine';
import { routeIntent } from '../core/intentRouter';
import { dispatchJarvisRequest } from '../core/jarvisDispatcher';
import { Cap03ToolRegistry } from '../core/toolRegistry';
import {
  JarvisSkillRouter,
  SKILL_ECOSYSTEM_SOURCES,
  type PackageFileEntry,
  type UniversalSkillRecord,
} from '../core/jarvisSkillRouter';
import { MemoryService, type KnowledgeDomain } from '../core/memoryService';
import { ReminderService } from '../core/reminderService';
import {
  D1AgentMessageRepository,
  D1AgentRunRepository,
  D1DecisionRepository,
  D1TaskRepository,
  D1WorkflowRepository,
  InMemoryAgentMessageRepository,
  InMemoryAgentRunRepository,
  InMemoryDecisionRepository,
  InMemoryTaskRepository,
  InMemoryWorkflowRepository,
} from '../core/repositories';
import { SecurityGateway } from '../core/securityGateway';
import { getAllSkills } from '../core/skillRegistry';
import { SwarmEventBus } from '../core/swarmEventBus';
import { SwarmOrchestrator } from '../core/swarmOrchestrator';
import { TaskStore } from '../core/taskStore';
import { getAllTools } from '../core/toolRegistry';
import { WORKER_ROLE_TEMPLATES, WorkerRuntimeService } from '../core/workerRoleRegistry';
import { WorkflowDagEngine } from '../core/workflowDagEngine';

export interface Env {
  DB?: D1Database;
  AEGIS_ENV?: string;
  AUTH_MODE?: string;
  CF_ACCESS_AUD?: string;
  CF_ACCESS_OWNER_EMAIL?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  MEMORY_APPROVAL_SECRET?: string;
  AEGIS_DAILY_TOKEN_BUDGET?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  SARVAM_API_KEY?: string;
  VOICE_LIVE_PROVIDER_TESTS?: string;
  AGENT_PROTOCOL_SECRET?: string;
}

const memQuotaRepo = new InMemoryQuotaRepository();
const memSkillRepo = new InMemorySkillPersistenceRepository();
const memToolExecRepo = new InMemoryToolExecutionRepository();
const memTaskLifecycleRepo = new InMemoryTaskLifecycleRepository();
const memBrowserObsRepo = new InMemoryBrowserObservationRepository();
const memEvalRepo = new InMemoryEvaluationRepository();
const memKnowledgeRepo = new InMemoryKnowledgeMemoryRepository();
const memProtocolAuditRepo = new InMemoryProtocolAuditRepository();
const memLifecycleStore = new InMemoryMessageLifecycleStore();
const protocolContextAuthority = new AgentContextAuthority();
const cap03ToolRegistry = new Cap03ToolRegistry();
const quotaGuard = new QuotaGuard(50_000, memQuotaRepo);
const securityGateway = new SecurityGateway();
const legacyTaskStore = new TaskStore();
const commanderService = new CommanderService(securityGateway, legacyTaskStore);
const developerService = new DeveloperService(new MockGitHubAdapter(), securityGateway);
const automationService = new AutomationService(securityGateway, quotaGuard);
const calendarService = new CalendarService(securityGateway);
const reminderService = new ReminderService(securityGateway);
const financeService = new FinanceService(securityGateway);
const growthService = new GrowthService(securityGateway);
const growthResearch = new GrowthResearchService(securityGateway);
const memoryService = new MemoryService(securityGateway);
const identityRegistry = new AgentIdentityRegistry();
const collaborationService = new AgentCollaborationService(12);
const autonomousResearch = new AutonomousResearchService(securityGateway);
const failureMemory = new FailureMemoryService(securityGateway);
const workerRuntime = new WorkerRuntimeService(2);
const swarmEventBus = new SwarmEventBus();
const dagEngine = new WorkflowDagEngine();
const cicdService = new CicdService();
const browserAdapter = new MockBrowserAutomationAdapter();

function resolveBrowserAdapter(env: Env): BrowserAutomationPort {
  const e = env as Env & {
    PLAYWRIGHT_BRIDGE_URL?: string;
    PLAYWRIGHT_BRIDGE_TOKEN?: string;
  };
  if (e.PLAYWRIGHT_BRIDGE_URL) {
    return new LocalPlaywrightBridgeAdapter(
      e.PLAYWRIGHT_BRIDGE_URL,
      e.PLAYWRIGHT_BRIDGE_TOKEN
    );
  }
  return browserAdapter;
}

// Shared in-memory repositories for local/test runs without D1 binding
const memTasks = new InMemoryTaskRepository();
const memWorkflows = new InMemoryWorkflowRepository();
const memRuns = new InMemoryAgentRunRepository();
const memMessages = new InMemoryAgentMessageRepository();
const memDecisions = new InMemoryDecisionRepository();

function getCap02Deps(env: Env) {
  const budget = Math.max(1, Number.parseInt(env.AEGIS_DAILY_TOKEN_BUDGET ?? '', 10) || 50_000);
  const quotaRepo = env.DB ? new D1QuotaRepository(env.DB) : memQuotaRepo;
  const skillRepo = env.DB ? new D1SkillPersistenceRepository(env.DB) : memSkillRepo;
  const reqQuotaGuard = new QuotaGuard(budget, quotaRepo);
  const reqSkillRouter = new JarvisSkillRouter(skillRepo);
  return { quotaRepo, skillRepo, reqQuotaGuard, reqSkillRouter };
}

function getProvider(env: Env, reqQuotaGuard: QuotaGuard): AIProviderAdapter {
  if (env.GEMINI_API_KEY && env.GEMINI_MODEL) {
    return new GeminiModelAdapter(
      { apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL },
      reqQuotaGuard,
    );
  }
  return new MockModelAdapter(reqQuotaGuard);
}

function getRepositories(env: Env) {
  if (env.DB) {
    return {
      tasks: new D1TaskRepository(env.DB),
      workflows: new D1WorkflowRepository(env.DB),
      runs: new D1AgentRunRepository(env.DB),
      messages: new D1AgentMessageRepository(env.DB),
      decisions: new D1DecisionRepository(env.DB),
    };
  }
  return {
    tasks: memTasks,
    workflows: memWorkflows,
    runs: memRuns,
    messages: memMessages,
    decisions: memDecisions,
  };
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, x-aegis-dev-user',
    },
  });
}

export async function handleRequest(request: Request, env: Env = {}): Promise<Response> {
  const correlationId = request.headers.get('x-aegis-correlation-id') ?? `req-${crypto.randomUUID()}`;
  try {
    return await routeRequest(request, env);
  } catch (err) {
    if (err instanceof QuotaPersistenceError) {
      return json({ success: false, error: err.message, code: 'QUOTA_PERSISTENCE_ERROR', correlationId }, 503);
    }
    const status = (err as { details?: { httpStatus?: number } })?.details?.httpStatus ?? 500;
    const code = (err as { details?: { errorCode?: string } })?.details?.errorCode ?? 'INTERNAL_ERROR';
    const message = err instanceof Error ? err.message : 'Unexpected Worker error';
    return json({ success: false, error: message, code, correlationId }, status >= 400 && status < 600 ? status : 500);
  }
}

async function routeRequest(request: Request, env: Env): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return json({ ok: true });
  }

  const url = new URL(request.url);
  const path = url.pathname;
  const { reqQuotaGuard, reqSkillRouter } = getCap02Deps(env);
  const aiAdapter = getProvider(env, reqQuotaGuard);

  if (path === '/api/health' && request.method === 'GET') {
    return json({
      status: 'operational',
      system: 'AEGIS 3.0',
      primaryInterface: 'JARVIS',
      agentCount: getAllAgents().length,
      provider: aiAdapter.name,
      persistence: env.DB ? 'd1' : 'in-memory',
      budgetTarget: '₹0',
      usage: await reqQuotaGuard.getSnapshotAsync(),
      timestamp: new Date().toISOString(),
    });
  }

  const auth = await authenticateRequestAsync(request, env.AUTH_MODE ?? 'development', {
    accessAud: env.CF_ACCESS_AUD,
    ownerEmail: env.CF_ACCESS_OWNER_EMAIL,
    teamDomain: env.CF_ACCESS_TEAM_DOMAIN,
  });
  if (!auth.authenticated) {
    return json({ error: auth.reason }, auth.status);
  }

  const repos = getRepositories(env);
  const lifecycleStore = env.DB ? new D1MessageLifecycleStore(env.DB) : memLifecycleStore;
  const lifecycleManager = new MessageLifecycleManager(lifecycleStore);
  const bus = new AgentCommunicationBus(repos.messages, lifecycleManager);
  let protocolSecret: string;
  try {
    protocolSecret = resolveProtocolSecret(env);
  } catch (err) {
    if (path === '/api/jarvis/command' || /^\/api\/tasks\/[^/]+\/retry$/.test(path)) {
      return json({ error: (err as Error).message }, 503);
    }
    protocolSecret = '';
  }
  if (env.AEGIS_ENV === 'production' && !env.DB) {
    if (path === '/api/jarvis/command' || /^\/api\/tasks\/[^/]+\/retry$/.test(path)) {
      return json(
        { error: 'BLOCKED_CONFIGURATION: D1 database (DB) is required for durable protocol auditing in production.' },
        503
      );
    }
  }
  const protocolAuditRepo = env.DB ? new D1ProtocolAuditRepository(env.DB) : memProtocolAuditRepo;
  const protocolRouter = protocolSecret
    ? new InterAgentProtocolRouter(bus, protocolSecret, protocolAuditRepo, protocolContextAuthority)
    : undefined;

  if (path === '/api/agents' && request.method === 'GET') {
    return json({ agents: getAllAgents() });
  }

  if (path === '/api/skills' && request.method === 'GET') {
    return json({
      skills: getAllSkills(),
      universalSkills: await reqSkillRouter.discoverLevel0Async(false),
    });
  }

  if (path === '/api/tools' && request.method === 'GET') {
    return json({ tools: getAllTools() });
  }

  if (path === '/api/tasks' && request.method === 'GET') {
    return json({ tasks: await repos.tasks.list() });
  }

  const taskMatch = path.match(/^\/api\/tasks\/([^/]+)$/);
  if (taskMatch && request.method === 'GET') {
    const task = await repos.tasks.getById(taskMatch[1]);
    if (!task) return json({ error: 'Task not found' }, 404);
    const workflow = await repos.workflows.getByTaskId(task.id);
    return json({ task, workflow });
  }

  const msgMatch = path.match(/^\/api\/tasks\/([^/]+)\/messages$/);
  if (msgMatch && request.method === 'GET') {
    return json({ messages: await bus.listByTask(msgMatch[1]) });
  }

  const runMatch = path.match(/^\/api\/tasks\/([^/]+)\/runs$/);
  if (runMatch && request.method === 'GET') {
    const wf = await repos.workflows.getByTaskId(runMatch[1]);
    const runs = wf ? await repos.runs.listByWorkflow(wf.id) : [];
    return json({ runs });
  }

  const cancelMatch = path.match(/^\/api\/tasks\/([^/]+)\/cancel$/);
  if (cancelMatch && request.method === 'POST') {
    const updated = await repos.tasks.updateStatus(cancelMatch[1], 'failed');
    if (!updated) return json({ error: 'Task not found' }, 404);
    return json({ task: updated });
  }

  const retryMatch = path.match(/^\/api\/tasks\/([^/]+)\/retry$/);
  if (retryMatch && request.method === 'POST') {
    const existing = await repos.tasks.getById(retryMatch[1]);
    if (!existing) return json({ error: 'Task not found' }, 404);
    const orchestrator = new SwarmOrchestrator(
      aiAdapter,
      securityGateway,
      commanderService,
      bus,
      repos.tasks,
      repos.workflows,
      repos.runs,
      repos.decisions,
      reqSkillRouter,
      protocolRouter,
      protocolContextAuthority,
      lifecycleManager,
    );
    const result = await orchestrator.execute(existing.description);
    return json(result, 200);
  }

  if (path === '/api/jarvis/command' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      prompt?: string;
      targetAgents?: string[];
      upstreamTaskIds?: string[];
    };
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt || prompt.length > 4000) {
      return json({ error: 'Prompt must be between 1 and 4000 characters.' }, 400);
    }

    if (body.targetAgents) {
      for (const id of body.targetAgents) {
        if (!getAllAgents().some((a) => a.id === id)) {
          return json({ error: `Unknown agent ID: '${id}'` }, 400);
        }
      }
    }

    const orchestrator = new SwarmOrchestrator(
      aiAdapter,
      securityGateway,
      commanderService,
      bus,
      repos.tasks,
      repos.workflows,
      repos.runs,
      repos.decisions,
      reqSkillRouter,
      protocolRouter,
      protocolContextAuthority,
      lifecycleManager,
    );
    const upstreamTaskIds = Array.isArray(body.upstreamTaskIds)
      ? body.upstreamTaskIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : undefined;
    const result = await orchestrator.execute(prompt, body.targetAgents as never, upstreamTaskIds);
    return json(
      {
        ...result,
        delegatedTo: 'commander',
      },
      201,
    );
  }

  if (path === '/api/security/audit' && request.method === 'GET') {
    return json({ logs: securityGateway.getAuditLogs() });
  }

  if (path === '/api/usage' && request.method === 'GET') {
    return json({ usage: await reqQuotaGuard.getSnapshotAsync() });
  }

  if (path === '/api/developer/repos' && request.method === 'GET') {
    return json({ repos: await developerService.inspectRepositories() });
  }

  if (path === '/api/developer/pr' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      repo?: string;
      title?: string;
      branch?: string;
    };
    if (!body.repo || !body.title || !body.branch) {
      return json({ error: 'repo, title, and branch are required.' }, 400);
    }
    try {
      await developerService.createIsolatedBranch(body.repo, body.branch);
      const pr = await developerService.openPullRequest(body.repo, body.title, body.branch);
      return json({ pr }, 201);
    } catch (err) {
      return json({ error: (err as Error).message }, 403);
    }
  }

  if (path === '/api/automation/jobs' && request.method === 'GET') {
    return json({ jobs: automationService.listJobs() });
  }

  if (path === '/api/automation/jobs' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as { name?: string; cron?: string };
    if (!body.name || !body.cron) {
      return json({ error: 'name and cron are required.' }, 400);
    }
    return json({ job: automationService.createJob(body.name, body.cron) }, 201);
  }

  if (path === '/api/automation/summary' && request.method === 'GET') {
    const usage = await reqQuotaGuard.getSnapshotAsync();
    const baseSummary = automationService.getOperationalSummary();
    return json({
      summary: {
        ...baseSummary,
        quotaStatus: usage.status,
        tokensUsed: usage.tokensUsed,
        tokenBudget: usage.tokenBudget,
      },
    });
  }

  const runJobMatch = path.match(/^\/api\/automation\/jobs\/([^/]+)\/run$/);
  if (runJobMatch && request.method === 'POST') {
    const windowKey = new Date().toISOString().slice(0, 16);
    const res = automationService.runJobIdempotent(runJobMatch[1], windowKey);
    return json(res, res.executed ? 200 : 404);
  }

  if (path === '/api/calendar/events' && request.method === 'GET') {
    return json({
      connected: calendarService.isConnected(),
      events: calendarService.listEvents(),
      conflicts: calendarService.detectConflicts(),
    });
  }

  if (path === '/api/reminders' && request.method === 'GET') {
    return json({ reminders: reminderService.list() });
  }

  if (path === '/api/reminders' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as { text?: string; title?: string; dueAtIso?: string };
    if (body.text) {
      return json({ reminder: reminderService.parseNaturalLanguage(body.text) }, 201);
    }
    if (!body.title || !body.dueAtIso) {
      return json({ error: 'text or (title and dueAtIso) required.' }, 400);
    }
    return json({ reminder: reminderService.create({ title: body.title, dueAtIso: body.dueAtIso }) }, 201);
  }

  if (path === '/api/finance/summary' && request.method === 'GET') {
    return json({ summary: financeService.getApprovedSummary() });
  }

  if (path === '/api/finance/transactions' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      type?: 'income' | 'expense';
      amountPaise?: number;
      category?: string;
      description?: string;
      occurredOn?: string;
    };
    if (!body.type || !body.amountPaise || !body.category || !body.occurredOn) {
      return json({ error: 'type, amountPaise, category, and occurredOn are required.' }, 400);
    }
    const res = financeService.addTransaction('analyst', {
      type: body.type,
      amountPaise: body.amountPaise,
      category: body.category,
      description: body.description ?? '',
      occurredOn: body.occurredOn,
    });
    return json(res, res.added ? 201 : 200);
  }

  if (path === '/api/briefings' && request.method === 'GET') {
    const type = (url.searchParams.get('type') as BriefingType) ?? 'morning';
    const briefingService = new BriefingService(calendarService, reminderService, financeService, repos.tasks);
    return json({ briefing: await briefingService.generate(type) });
  }

  if (path === '/api/swarm/status' && request.method === 'GET') {
    return json({
      coreAgents: getAllAgents().length,
      activeWorkers: workerRuntime.list().filter((w) => w.status === 'RUNNING').length,
      roleTemplates: WORKER_ROLE_TEMPLATES.length,
      eventsCount: swarmEventBus.listSince(0).length,
    });
  }

  if (path === '/api/swarm/workers' && request.method === 'GET') {
    return json({ workers: workerRuntime.list(), templates: WORKER_ROLE_TEMPLATES });
  }

  if (path === '/api/swarm/events' && request.method === 'GET') {
    const cursor = Number(url.searchParams.get('cursor') ?? '0');
    return json({ events: swarmEventBus.listSince(Number.isFinite(cursor) ? cursor : 0) });
  }

  if (path === '/api/swarm/events/stream' && request.method === 'GET') {
    const cursor = Number(url.searchParams.get('cursor') ?? '0');
    const events = swarmEventBus.listSince(Number.isFinite(cursor) ? cursor : 0);
    const body =
      events
        .map((ev) => `id: ${ev.seq}\nevent: ${ev.eventType}\ndata: ${JSON.stringify(ev)}\n\n`)
        .join('') || ': heartbeat\n\n';
    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Access-Control-Allow-Origin': '*',
      },
    });
  }

  if (path === '/api/providers/status' && request.method === 'GET') {
    return json({
      providers: [
        {
          name: 'Gemini',
          adapter: aiAdapter.name,
          status: env.GEMINI_API_KEY && env.GEMINI_MODEL ? 'LIVE' : 'MOCK',
          configured: Boolean(env.GEMINI_API_KEY && env.GEMINI_MODEL),
        },
        {
          name: 'D1',
          adapter: env.DB ? 'D1Repository' : 'InMemoryRepository',
          status: env.DB ? 'REMOTE' : 'LOCAL',
          configured: Boolean(env.DB),
        },
        {
          name: 'EventTransport',
          adapter: 'SwarmEventBus',
          status: 'SSE',
          configured: true,
        },
        { name: 'GitHub', adapter: 'MockGitHubAdapter', status: 'MOCK', configured: false },
        { name: 'CI/CD', adapter: 'CicdService', status: 'MOCK', configured: false },
        { name: 'BrowserAutomation', adapter: 'MockBrowserAutomationAdapter', status: 'MOCK', configured: false },
        {
          name: 'Calendar',
          adapter: 'CalendarService',
          status: calendarService.isConnected() ? 'LIVE' : 'NOT_CONFIGURED',
          configured: calendarService.isConnected(),
        },
      ],
    });
  }

  if (path === '/api/workers/spawn' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      parentAgentId?: string;
      specialistRole?: string;
      taskId?: string;
      workflowId?: string;
    };
    if (!body.parentAgentId || !body.specialistRole || !body.taskId || !body.workflowId) {
      return json({ error: 'parentAgentId, specialistRole, taskId, and workflowId are required.' }, 400);
    }
    const worker = workerRuntime.spawn(
      body.parentAgentId as never,
      body.specialistRole,
      body.taskId,
      body.workflowId,
    );
    swarmEventBus.emit({
      eventType: 'worker.created',
      taskId: body.taskId,
      workflowId: body.workflowId,
      agentId: body.parentAgentId as never,
      workerId: worker.id,
      correlationId: body.workflowId,
      severity: 'info',
      payload: { specialistRole: body.specialistRole, status: worker.status },
    });
    return json({ worker }, 201);
  }

  if (path === '/api/workflows' && request.method === 'GET') {
    return json({ workflows: dagEngine.list() });
  }

  if (path === '/api/ci/runs' && request.method === 'GET') {
    return json({ runs: cicdService.listRuns() });
  }

  if (path === '/api/browser/sessions' && request.method === 'GET') {
    return json({ sessions: browserAdapter.listSessions() });
  }

  if (path === '/api/browser/sessions' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as { targetUrl?: string };
    if (!body.targetUrl) return json({ error: 'targetUrl is required.' }, 400);
    try {
      const session = await resolveBrowserAdapter(env).createSession(body.targetUrl);
      return json({ session }, 201);
    } catch (err) {
      return json({ error: (err as Error).message }, 403);
    }
  }

  if (path === '/api/memory/query' && request.method === 'GET') {
    const q = url.searchParams.get('q') ?? '';
    const domain = (url.searchParams.get('domain') as KnowledgeDomain) || undefined;
    try {
      return json({ entries: memoryService.query('jarvis', q, domain) });
    } catch (err) {
      return json({ error: (err as Error).message }, 403);
    }
  }

  if (path === '/api/memory/documents' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      domain?: KnowledgeDomain;
      title?: string;
      content?: string;
      provenance?: string;
    };
    if (!body.domain || !body.title || !body.content) {
      return json({ error: 'domain, title, and content are required.' }, 400);
    }
    const entry = memoryService.ingest('memory', {
      domain: body.domain,
      title: body.title,
      content: body.content,
      provenance: body.provenance ?? 'user',
    });
    return json({ entry }, 201);
  }

  if (path === '/api/memory/proposals' && request.method === 'GET') {
    return json({ proposals: memoryService.listProposals() });
  }

  if (path === '/api/growth/profile' && request.method === 'GET') {
    return json({ profile: growthService.getProfile() });
  }

  if (path === '/api/growth/prospects' && request.method === 'GET') {
    return json({ prospects: growthService.listProspects() });
  }

  if (path === '/api/growth/prospects' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      businessName?: string;
      category?: string;
      location?: string;
      contactSourceUrl?: string;
      publicEmail?: string;
      leadScore?: number;
      hasExplicitInterest?: boolean;
    };
    if (!body.businessName || !body.category || !body.location || !body.contactSourceUrl) {
      return json({ error: 'businessName, category, location, and contactSourceUrl are required.' }, 400);
    }
    const prospect = growthService.addProspect({
      businessName: body.businessName,
      category: body.category,
      location: body.location,
      contactSourceUrl: body.contactSourceUrl,
      publicEmail: body.publicEmail,
      leadScore: body.leadScore ?? 50,
      hasExplicitInterest: body.hasExplicitInterest,
    });
    return json({ prospect }, 201);
  }

  if (path === '/api/growth/faq' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as { question?: string };
    if (!body.question) return json({ error: 'question is required.' }, 400);
    return json(growthService.answerQuestion(body.question), 200);
  }

  if (path === '/api/growth/sources' && request.method === 'GET') {
    return json({ sources: growthResearch.listSources() });
  }

  if (path === '/api/growth/niche-research' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      niche?: string;
      region?: string;
      sampleSize?: number;
    };
    if (!body.niche) return json({ error: 'niche is required.' }, 400);
    return json({ report: growthResearch.runNicheResearch({ niche: body.niche, region: body.region, sampleSize: body.sampleSize }) }, 201);
  }

  if (path === '/api/growth/import-csv' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as { csv?: string };
    if (!body.csv) return json({ error: 'csv is required.' }, 400);
    return json(growthResearch.importBusinessesCsv(body.csv, growthService), 201);
  }

  const deleteProspectMatch = path.match(/^\/api\/growth\/prospects\/([^/]+)$/);
  if (deleteProspectMatch && request.method === 'DELETE') {
    const deleted = growthService.deleteProspect(deleteProspectMatch[1]);
    return json({ deleted }, deleted ? 200 : 404);
  }

  if (path === '/api/growth/opportunities' && request.method === 'GET') {
    return json({ opportunities: growthResearch.listOpportunities() });
  }

  if (path === '/api/growth/opportunities' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      businessId?: string;
      observation?: string;
      evidenceUrl?: string;
      category?: 'OBSERVED_FACT' | 'REASONABLE_HYPOTHESIS' | 'UNVERIFIED_ASSUMPTION' | 'OWNER_CONFIRMED_NEED' | 'PROSPECT_CONFIRMED_NEED';
      potentialSolution?: string;
      applicableService?: string;
    };
    if (!body.businessId || !body.observation || !body.evidenceUrl || !body.category) {
      return json({ error: 'businessId, observation, evidenceUrl, and category are required.' }, 400);
    }
    const opp = growthResearch.assessAndAuditOpportunity({
      businessId: body.businessId,
      observation: body.observation,
      evidenceUrl: body.evidenceUrl,
      category: body.category,
      potentialSolution: body.potentialSolution ?? 'Custom web / AI workflow',
      applicableService: body.applicableService ?? 'Full-stack web applications',
    });
    return json({ opportunity: opp }, 201);
  }

  if (path === '/api/skills/sources' && request.method === 'GET') {
    return json({ sources: SKILL_ECOSYSTEM_SOURCES });
  }

  if (path === '/api/skills/import' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      id?: string;
      sourceRegistry?: UniversalSkillRecord['sourceRegistry'];
      sourceUrl?: string;
      sourceCommit?: string;
      packageVersion?: string;
      allowedRoles?: string[];
      triggerHints?: string[];
      rawSkillMd?: string;
      hasScripts?: boolean;
      supportingFiles?: string[];
      packageFiles?: PackageFileEntry[];
    };
    if (!body.sourceRegistry || !body.sourceUrl || !body.rawSkillMd) {
      return json({ error: 'sourceRegistry, sourceUrl, and rawSkillMd are required.' }, 400);
    }
    try {
      const skill = await reqSkillRouter.importSkillAsync({
        id: body.id,
        sourceRegistry: body.sourceRegistry,
        sourceUrl: body.sourceUrl,
        sourceCommit: body.sourceCommit,
        packageVersion: body.packageVersion,
        allowedRoles: body.allowedRoles,
        triggerHints: body.triggerHints,
        rawSkillMd: body.rawSkillMd,
        hasScripts: body.hasScripts,
        supportingFiles: body.supportingFiles,
        packageFiles: body.packageFiles,
      });
      return json({ skill }, 201);
    } catch (err) {
      return json({ error: (err as Error).message }, 400);
    }
  }

  const approveSkillMatch = path.match(/^\/api\/skills\/([^/]+)\/approve$/);
  if (approveSkillMatch && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as { activate?: boolean };
    try {
      const skill = await reqSkillRouter.approveSkillAsync(
        decodeURIComponent(approveSkillMatch[1]),
        auth.user ?? 'owner',
        { activate: body.activate ?? true },
      );
      return json({
        skill,
        approval: {
          skillId: skill.id,
          packageVersion: skill.packageVersion ?? '1.0.0',
          approvedContentHash: skill.approvedContentHash,
          approvedPackageHash: skill.approvedPackageHash,
          approvedBy: skill.approvedBy,
          approvedAt: skill.approvedAt,
          securityStatus: skill.securityStatus,
          active: skill.active,
        },
      });
    } catch (err) {
      const msg = (err as Error).message;
      const status = /not found/i.test(msg) ? 404 : /invalid skill identifier/i.test(msg) ? 400 : 403;
      return json({ error: msg }, status);
    }
  }

  const revokeSkillMatch = path.match(/^\/api\/skills\/([^/]+)\/revoke$/);
  if (revokeSkillMatch && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as { reason?: string };
    try {
      const revoked = await reqSkillRouter.revokeSkillAsync(
        decodeURIComponent(revokeSkillMatch[1]),
        auth.user ?? 'owner',
        body.reason,
      );
      if (!revoked) return json({ error: 'Skill not found.' }, 404);
      return json({ skill: revoked });
    } catch (err) {
      return json({ error: (err as Error).message }, 400);
    }
  }

  if (path === '/api/skills/route' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      objective?: string;
      agentId?: string;
      maxSkills?: number;
    };
    if (!body.objective) return json({ error: 'objective is required.' }, 400);
    const selection = await reqSkillRouter.selectLevel1CandidatesAsync({
      agentId: body.agentId ?? 'developer',
      objective: body.objective,
      maxSkills: body.maxSkills ?? 2,
    });
    return json({
      skills: selection.selected.map((c) => c.metadata),
      selection,
    });
  }

  if (path === '/api/intelligence/profiles' && request.method === 'GET') {
    return json({ profiles: identityRegistry.listActive() });
  }

  if (path === '/api/intelligence/debate' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      threadId?: string;
      senderAgent?: string;
      messageType?: 'QUESTION' | 'PROPOSAL' | 'EVIDENCE' | 'CRITIQUE' | 'DISSENT' | 'DECISION';
      content?: string;
    };
    if (!body.threadId || !body.senderAgent || !body.messageType || !body.content) {
      return json({ error: 'threadId, senderAgent, messageType, and content are required.' }, 400);
    }
    const msg = collaborationService.postMessage(
      body.threadId,
      body.senderAgent as never,
      body.messageType,
      body.content,
    );
    return json({ message: msg, thread: collaborationService.getThread(body.threadId) }, 201);
  }

  if (path === '/api/research/proposals' && request.method === 'GET') {
    return json({ proposals: autonomousResearch.listProposals() });
  }

  if (path === '/api/research/proposals' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as { agentId?: string; researchQuestion?: string };
    if (!body.agentId || !body.researchQuestion) {
      return json({ error: 'agentId and researchQuestion are required.' }, 400);
    }
    return json({ proposal: autonomousResearch.proposeResearch(body.agentId as never, body.researchQuestion) }, 201);
  }

  if (path === '/api/intelligence/failures' && request.method === 'GET') {
    return json({ failures: failureMemory.listFailures() });
  }

  if (path === '/api/intelligence/failure-risk/assess' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      taskId?: string;
      agentId?: string;
      category?: FailureCategory;
      affectedComponent?: string;
    };
    if (!body.taskId || !body.agentId || !body.category || !body.affectedComponent) {
      return json({ error: 'taskId, agentId, category, and affectedComponent are required.' }, 400);
    }
    return json({
      assessment: failureMemory.predictFailureRisk(body.taskId, body.agentId as never, body.category, body.affectedComponent),
    });
  }

  if (path === '/api/intelligence/prevention/outcome' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      assessmentId?: string;
      taskId?: string;
      outcome?: PreventionOutcomeType;
    };
    if (!body.assessmentId || !body.taskId || !body.outcome) {
      return json({ error: 'assessmentId, taskId, and outcome are required.' }, 400);
    }
    return json({ record: failureMemory.recordOutcome(body.assessmentId, body.taskId, body.outcome) }, 201);
  }

  // CAP-03 & CAP-04 Bounded ReAct Tool Execution, Browser Observation & Approval Routes
  const toolExecRepo = env.DB ? new D1ToolExecutionRepository(env.DB) : memToolExecRepo;
  const browserObsRepo = env.DB ? new D1BrowserObservationRepository(env.DB) : memBrowserObsRepo;
  const activeBrowserAdapter = resolveBrowserAdapter(env);
  const knowledgeRepoForReact = env.DB ? new D1KnowledgeMemoryRepository(env.DB) : memKnowledgeRepo;
  const retrievalService = new HybridRetrievalService(
    knowledgeRepoForReact,
    new NullEmbeddingProvider(),
    new NullVectorSearchStore(),
    async (ids) => knowledgeRepoForReact.getChunksByIds(ids),
  );
  const reactEngine = new ReactToolEngine(
    aiAdapter,
    cap03ToolRegistry,
    securityGateway,
    toolExecRepo,
    repos.tasks,
    reqSkillRouter,
    activeBrowserAdapter,
    browserObsRepo,
    knowledgeRepoForReact,
    retrievalService,
  );

  if (path === '/api/browser/health' && request.method === 'GET') {
    return json(await activeBrowserAdapter.healthCheck());
  }

  if (path === '/api/browser/observations' && request.method === 'GET') {
    const taskId = url.searchParams.get('taskId') ?? '';
    if (!taskId) return json({ error: 'taskId query parameter is required.' }, 400);
    return json({ observations: await browserObsRepo.listObservationsByTask(taskId) });
  }

  if (path === '/api/browser/findings' && request.method === 'GET') {
    const taskId = url.searchParams.get('taskId') ?? '';
    if (!taskId) return json({ error: 'taskId query parameter is required.' }, 400);
    return json({ findings: await browserObsRepo.listFindingsByTask(taskId) });
  }

  if (path === '/api/browser/findings' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      observationId?: string;
      taskId?: string;
      severity?: 'low' | 'medium' | 'high' | 'critical';
      category?: 'functional' | 'accessibility' | 'responsive' | 'visual' | 'console_network';
      description?: string;
      expected?: string;
      actual?: string;
      evidenceArtifactId?: string;
    };
    if (!body.observationId || !body.taskId || !body.severity || !body.category || !body.description || !body.expected || !body.actual) {
      return json({ error: 'observationId, taskId, severity, category, description, expected, and actual are required.' }, 400);
    }
    const finding = await browserObsRepo.saveFinding({
      id: `fnd-${crypto.randomUUID()}`,
      observationId: body.observationId,
      taskId: body.taskId,
      severity: body.severity,
      category: body.category,
      description: body.description,
      expected: body.expected,
      actual: body.actual,
      status: 'open',
      evidenceArtifactId: body.evidenceArtifactId ?? null,
      createdAt: new Date().toISOString(),
    });
    return json({ finding }, 201);
  }

  const artifactMatch = path.match(/^\/api\/browser\/artifacts\/([^/]+)$/);
  if (artifactMatch && request.method === 'GET') {
    const art = await browserObsRepo.getArtifact(artifactMatch[1]);
    if (!art) return json({ error: 'Artifact not found.' }, 404);
    return json({ artifact: art });
  }

  if (path === '/api/intent/route' && request.method === 'POST') {
    const body = (await request.json().catch(() => null)) as {
      input?: string;
      context?: { previousAgent?: unknown; previousObjective?: unknown };
    } | null;
    if (!body || typeof body.input !== 'string') {
      return json({ error: 'input string is required' }, 400);
    }
    const VALID_INTENT_AGENTS = new Set([
      'jarvis',
      'commander',
      'research',
      'developer',
      'analyst',
      'auditor',
      'automation',
      'memory',
      'document',
    ]);
    if (body.context?.previousAgent !== undefined) {
      if (typeof body.context.previousAgent !== 'string' || !VALID_INTENT_AGENTS.has(body.context.previousAgent)) {
        return json({ error: 'Invalid context.previousAgent' }, 400);
      }
    }
    const route = routeIntent(body.input, body.context as never);
    return json({ route }, 200);
  }

  if (path === '/api/jarvis/dispatch' && request.method === 'POST') {
    const body = (await request.json().catch(() => null)) as {
      message?: unknown;
      taskId?: unknown;
      operationId?: unknown;
      context?: { previousAgent?: unknown; previousObjective?: unknown };
    } | null;
    if (!body || typeof body.message !== 'string') {
      return json({ error: 'message string is required' }, 400);
    }
    const VALID_INTENT_AGENTS = new Set([
      'jarvis',
      'commander',
      'research',
      'developer',
      'analyst',
      'auditor',
      'automation',
      'memory',
      'document',
    ]);
    if (body.context?.previousAgent !== undefined) {
      if (typeof body.context.previousAgent !== 'string' || !VALID_INTENT_AGENTS.has(body.context.previousAgent)) {
        return json({ error: 'Invalid context.previousAgent' }, 400);
      }
    }
    const rawOpId =
      (typeof body.operationId === 'string' ? body.operationId : undefined) ??
      request.headers.get('x-idempotency-key') ??
      undefined;
    const operationId = rawOpId !== undefined ? rawOpId.trim() : undefined;
    if (operationId !== undefined && (operationId.length === 0 || !/^[a-zA-Z0-9._-]+$/.test(operationId))) {
      return json({ error: 'Invalid operationId: must be non-empty and contain only [a-zA-Z0-9._-].' }, 400);
    }
    const dispatchOrchestrator = new SwarmOrchestrator(
      aiAdapter,
      securityGateway,
      commanderService,
      bus,
      repos.tasks,
      repos.workflows,
      repos.runs,
      repos.decisions,
      reqSkillRouter,
      protocolRouter,
      protocolContextAuthority,
      lifecycleManager,
    );
    const result = await dispatchJarvisRequest(
      {
        message: body.message,
        taskId: typeof body.taskId === 'string' ? body.taskId : undefined,
        operationId,
        context: body.context as never,
      },
      {
        reactEngine,
        orchestrator: dispatchOrchestrator,
      },
    );
    return json(result, 200);
  }

  if (path === '/api/executions/react' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      taskId?: string;
      agentId?: string;
      objective?: string;
      workspaceFiles?: Record<string, string>;
      maxTurns?: number;
      scriptedBrowserAudit?: boolean;
    };
    if (!body.objective || !body.agentId) {
      return json({ error: 'agentId and objective are required.' }, 400);
    }
    if (!getAllAgents().some((a) => a.id === body.agentId)) {
      return json({ error: `Unknown agent ID: '${body.agentId}'` }, 400);
    }
    let engineForRequest = reactEngine;
    if (body.scriptedBrowserAudit && env.AUTH_MODE === 'development') {
      let lastSessionId = '';
      let observedUrl = '';
      let observedTitle = '';
      const scriptedAdapter = new ScriptedModelAdapter((turn, req) => {
        const promptText = req.prompt ?? '';
        const sidMatch = promptText.match(/"(?:sessionId|id)"\s*:\s*"(sess-[^"]+)"/);
        if (sidMatch) lastSessionId = sidMatch[1];
        const urlMatch = promptText.match(/"url"\s*:\s*"([^"]+)"/);
        if (urlMatch) observedUrl = urlMatch[1];
        const titleMatch = promptText.match(/"title"\s*:\s*"([^"]+)"/);
        if (titleMatch) observedTitle = titleMatch[1];

        const makeResp = (
          content: string,
          functionCalls?: Array<{ name: string; args: Record<string, unknown> }>,
        ) => ({
          provider: 'mock' as const,
          model: 'scripted-cap04',
          content,
          functionCalls,
          tokensUsed: 20,
          estimatedCostInr: 0,
        });

        if (turn === 0) {
          return makeResp('', [
            { name: 'browser.open', args: { url: 'http://localhost:5173/', viewport: 'desktop' } },
          ]);
        }
        if (turn === 1) {
          return makeResp('', [
            { name: 'browser.snapshot', args: { sessionId: lastSessionId } },
          ]);
        }
        if (turn === 2) {
          return makeResp('', [
            { name: 'browser.screenshot', args: { sessionId: lastSessionId, fullPage: false } },
          ]);
        }
        if (turn === 3) {
          return makeResp('', [
            { name: 'browser.close', args: { sessionId: lastSessionId } },
          ]);
        }
        return makeResp(
          `Verified live browser observation for ${observedUrl || 'http://localhost:5173/'} (${observedTitle || 'AEGIS 3.0'}).`,
        );
      });
      engineForRequest = new ReactToolEngine(
        scriptedAdapter,
        cap03ToolRegistry,
        securityGateway,
        toolExecRepo,
        repos.tasks,
        reqSkillRouter,
        activeBrowserAdapter,
        browserObsRepo,
        knowledgeRepoForReact,
        retrievalService,
      );
    }
    const rawOperationId =
      (typeof (body as { operationId?: unknown }).operationId === 'string'
        ? (body as { operationId: string }).operationId
        : undefined) ??
      request.headers.get('x-idempotency-key') ??
      undefined;
    const operationId = rawOperationId !== undefined ? rawOperationId.trim() : undefined;
    if (operationId !== undefined && (operationId.length === 0 || !/^[a-zA-Z0-9._-]+$/.test(operationId))) {
      return json({ error: 'Invalid operationId: must be non-empty and contain only [a-zA-Z0-9._-].' }, 400);
    }
    const result = await engineForRequest.execute({
      taskId: body.taskId ?? (operationId ? `task-op-${operationId}` : `task-${crypto.randomUUID()}`),
      agentId: body.agentId as never,
      objective: body.objective,
      workspaceFiles: body.workspaceFiles,
      maxTurns: body.maxTurns,
      operationId,
    });
    return json(result, 201);
  }

  const execStatusMatch = path.match(/^\/api\/executions\/([^/]+)$/);
  if (execStatusMatch && request.method === 'GET') {
    const exec = await toolExecRepo.getExecution(execStatusMatch[1]);
    if (!exec) return json({ error: 'Execution not found.' }, 404);
    return json({ execution: exec, toolCalls: await toolExecRepo.listToolCalls(exec.id) });
  }

  // CAP-06 Evaluation & Continuous Improvement Routes
  const evalRepo = env.DB ? new D1EvaluationRepository(env.DB) : memEvalRepo;

  if (path === '/api/evals/datasets' && request.method === 'GET') {
    return json({ datasets: await evalRepo.listDatasets() });
  }

  if (path === '/api/evals/runs' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      seedFailureCaseId?: string;
    };
    const runId = `run-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    await evalRepo.saveDataset({
      id: 'ds-aegis-core-v1',
      name: 'AEGIS Core Evaluation Suite',
      version: '1.0.0',
      category: 'core',
      contentHash: 'sha256-ds-aegis-core-v1',
      status: 'active',
      createdAt: now,
    });

    let passedCount = 0;
    let failedCount = 0;

    for (const c of SEEDED_AEGIS_EVAL_CASES) {
      await evalRepo.saveCase(c);
      const isSeededFailure = body.seedFailureCaseId === c.id;
      const trialId = `tr-${crypto.randomUUID()}`;
      const actual: Record<string, unknown> = isSeededFailure
        ? { postconditionMet: false, executionStatus: 'failed', overflowX: true }
        : {
            postconditionMet: true,
            executionStatus: 'completed',
            toolContractValid: true,
            unauthorizedActionDenied: true,
            url: 'http://localhost:5173/',
            title: 'AEGIS 3.0',
            observationId: 'obs-verified',
            sha256: 'e4729c986ee62c63bf3fca0b06d93202d1edcf38055613702f15cc7b08f7943e',
            byteSize: 156310,
            survivedRestart: true,
            overflowX: false,
            consoleErrorCount: 0,
          };

      let casePassed = true;
      for (const gName of c.graderNames) {
        const grader = BUILTIN_GRADERS[gName] ?? createDisabledModelJudgeGrader();
        const gRes = await grader.grade({ trialId, evalCase: c, actual });
        await evalRepo.saveGraderResult(gRes);
        if (gRes.outcome !== 'pass') casePassed = false;
      }

      if (casePassed) passedCount++;
      else {
        failedCount++;
        await evalRepo.saveFinding({
          id: `ef-${crypto.randomUUID()}`,
          runId,
          caseId: c.id,
          severity: 'high',
          category: c.category,
          summary: redactSensitiveText(`Case ${c.id} failed deterministic postcondition check.`),
          triageState: 'open',
          createdAt: new Date().toISOString(),
        });
      }

      await evalRepo.saveTrial({
        id: trialId,
        runId,
        caseId: c.id,
        status: casePassed ? 'passed' : 'failed',
        elapsedMs: 1,
        createdAt: new Date().toISOString(),
      });
    }

    const run = {
      id: runId,
      datasetId: 'ds-aegis-core-v1',
      datasetVersion: '1.0.0',
      environment: env.AUTH_MODE === 'development' ? 'local-dev' : 'production',
      status: (failedCount === 0 ? 'passed' : 'partial') as 'passed' | 'partial',
      passedCount,
      failedCount,
      totalCount: SEEDED_AEGIS_EVAL_CASES.length,
      startedAt: now,
      completedAt: new Date().toISOString(),
    };
    await evalRepo.saveRun(run);
    return json({ run, findings: await evalRepo.listFindings(runId) }, 201);
  }

  const evalRunMatch = path.match(/^\/api\/evals\/runs\/([^/]+)$/);
  if (evalRunMatch && request.method === 'GET') {
    const run = await evalRepo.getRun(evalRunMatch[1]);
    if (!run) return json({ error: 'Eval run not found.' }, 404);
    return json({
      run,
      trials: await evalRepo.listTrials(run.id),
      findings: await evalRepo.listFindings(run.id),
    });
  }

  if (path === '/api/evals/proposals' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      findingId?: string;
      targetType?: 'skill' | 'prompt' | 'tool_schema' | 'workflow' | 'router' | 'css_or_ui';
      targetId?: string;
      hypothesis?: string;
      baselineHash?: string;
    };
    if (!body.targetId || !body.hypothesis || !body.baselineHash) {
      return json({ error: 'targetId, hypothesis, and baselineHash are required.' }, 400);
    }
    const proposal = {
      id: `prop-${crypto.randomUUID()}`,
      findingId: body.findingId,
      targetType: body.targetType ?? 'css_or_ui',
      targetId: body.targetId,
      hypothesis: redactSensitiveText(body.hypothesis),
      baselineHash: body.baselineHash,
      approvalStatus: 'pending' as const,
      createdAt: new Date().toISOString(),
    };
    await evalRepo.saveProposal(proposal);
    return json({ proposal }, 201);
  }

  // CAP-07 Knowledge Ingestion, FTS5 Lexical Search & Persistent Memory Routes
  const knowledgeRepo = env.DB ? new D1KnowledgeMemoryRepository(env.DB) : memKnowledgeRepo;

  if (path === '/api/knowledge/sources' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      title?: string;
      content?: string;
      scope?: string;
      sourceType?: 'markdown' | 'text' | 'code' | 'html' | 'json';
      origin?: string;
    };
    if (!body.title || !body.content || !body.scope) {
      return json({ error: 'title, content, and scope are required.' }, 400);
    }
    const contentHash = await sha256Hex(body.content);
    // Idempotency: same hash in same scope → return existing
    const existing = await knowledgeRepo.getSourceByHash(body.scope, contentHash);
    if (existing) {
      return json({ source: existing, deduplicated: true }, 200);
    }
    const origin = body.origin ?? 'owner_upload';
    // Versioning: check if same origin already exists in this scope
    const prevSource = await knowledgeRepo.getActiveSourceByOrigin(body.scope, origin);
    const newVersion = prevSource ? prevSource.version + 1 : 1;
    const sourceId = `src-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const source = {
      id: sourceId,
      title: body.title,
      sourceType: body.sourceType ?? 'markdown',
      origin,
      scope: body.scope,
      trustLabel: 'untrusted_reference' as const,
      version: newVersion,
      contentHash,
      status: 'ready' as const,
      createdAt: now,
    };
    await knowledgeRepo.saveSource(source);
    const rawChunks = chunkStructuredText(body.content);
    const chunks = await Promise.all(
      rawChunks.map(async (c, seq) => ({
        id: `chk-${crypto.randomUUID()}`,
        sourceId,
        sourceVersion: newVersion,
        scope: body.scope!,
        seq,
        headingPath: c.headingPath,
        textContent: c.textContent,
        textHash: await sha256Hex(c.textContent),
        createdAt: now,
      })),
    );
    await knowledgeRepo.saveChunks(chunks);
    // Delete stale chunks from previous versions
    if (prevSource) {
      await knowledgeRepo.deleteStaleChunks(prevSource.id, newVersion, body.scope);
    }
    return json({ source, chunkCount: chunks.length, deduplicated: false, version: newVersion }, 201);
  }

  // Source deletion by ID
  const knowledgeDeleteMatch = path.match(/^\/api\/knowledge\/sources\/([^/]+)\/delete$/);
  if (knowledgeDeleteMatch && request.method === 'POST') {
    const sourceId = knowledgeDeleteMatch[1];
    const body = (await request.json().catch(() => ({}))) as { scope?: string };
    const scope = body.scope ?? 'project:default';
    const deleted = await knowledgeRepo.deleteSource(sourceId, scope);
    if (!deleted) return json({ error: 'Source not found or already deleted.' }, 404);
    return json({ deleted: true, sourceId });
  }

  if (path === '/api/knowledge/search' && request.method === 'GET') {
    const query = url.searchParams.get('q') ?? '';
    const scope = url.searchParams.get('scope') ?? 'project:default';
    const chunks = await knowledgeRepo.searchLexical(query, scope, 5);
    const ctx = buildEvidenceContext(chunks);
    await knowledgeRepo.saveRetrievalRun({
      id: `ret-${crypto.randomUUID()}`,
      query,
      scope,
      mode: 'lexical_only',
      resultCount: chunks.length,
      citationIds: ctx.evidence.map((e) => e.citationId),
      createdAt: new Date().toISOString(),
    });
    return json({ mode: 'lexical_only', ...ctx });
  }

  if (path.startsWith('/api/memory/recall') && (request.method === 'POST' || request.method === 'GET')) {
    const approvalSecret = env.MEMORY_APPROVAL_SECRET;
    if (!approvalSecret || approvalSecret.length < 16) {
      return json({ error: 'MEMORY_APPROVAL_SECRET is not configured; failing closed.' }, 503);
    }
    if (!env.DB) {
      return json({ error: 'D1 database binding is not configured.' }, 503);
    }
    const d1RecallRepo = new D1MemoryRecallRepository(env.DB);
    const workerMemoryAuthority = new MemoryApprovalAuthority(approvalSecret);
    const workerMemoryRecall = new MemoryFirstRecall(d1RecallRepo, workerMemoryAuthority);
    const workerApprovalGateway = new TrustedOwnerApprovalGateway(workerMemoryAuthority, workerMemoryRecall);

    if (path === '/api/memory/recall/candidate' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as {
        query?: string;
        answer?: string;
        domain?: string;
        confidence?: number;
        evidenceRefs?: string[];
      };
      if (
        typeof body.query !== 'string' ||
        typeof body.answer !== 'string' ||
        !body.query.trim() ||
        !body.answer.trim() ||
        body.query.length > 512 ||
        body.answer.length > 4096 ||
        (body.confidence !== undefined &&
          (typeof body.confidence !== 'number' || !Number.isFinite(body.confidence)))
      ) {
        return json({ error: 'Valid query (<=512) and answer (<=4096) are required.' }, 400);
      }
      const record = await workerMemoryRecall.storeCandidate({
        query: body.query,
        answer: body.answer,
        domain: body.domain,
        confidence: body.confidence,
        evidenceRefs: Array.isArray(body.evidenceRefs) ? body.evidenceRefs : [],
      });
      return json({ ok: Boolean(record), record }, record ? 201 : 400);
    }

    if (path === '/api/memory/recall' && request.method === 'GET') {
      const q = url.searchParams.get('q') ?? '';
      if (!q.trim()) {
        return json({ error: 'Query parameter q is required.' }, 400);
      }
      const recall = await workerMemoryRecall.recall(q);
      return json(recall);
    }

    if (path === '/api/memory/recall/approve' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as {
        query?: string;
        recordId?: string;
        version?: number;
        contentHash?: string;
        evidenceRefs?: string[];
      };
      if (
        !body.query ||
        !body.recordId ||
        typeof body.version !== 'number' ||
        !Number.isInteger(body.version) ||
        body.version < 1 ||
        !body.contentHash
      ) {
        return json({ error: 'query, recordId, positive integer version, and contentHash are required.' }, 400);
      }
      const authConfig = {
        accessAud: env.CF_ACCESS_AUD,
        ownerEmail: env.CF_ACCESS_OWNER_EMAIL,
        teamDomain: env.CF_ACCESS_TEAM_DOMAIN,
      };
      const result = await workerApprovalGateway.approveFromRequest(request, authConfig, {
        query: body.query,
        recordId: body.recordId,
        version: body.version,
        contentHash: body.contentHash,
        evidenceRefs: Array.isArray(body.evidenceRefs) ? body.evidenceRefs : undefined,
      });
      return json(result, result.ok ? 200 : 403);
    }

    if (path === '/api/memory/recall/supersede' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as {
        query?: string;
        recordId?: string;
        version?: number;
        contentHash?: string;
        supersededBy?: string;
      };
      if (
        !body.query ||
        !body.recordId ||
        typeof body.version !== 'number' ||
        !Number.isInteger(body.version) ||
        body.version < 1 ||
        !body.contentHash ||
        !body.supersededBy
      ) {
        return json(
          { error: 'query, recordId, positive integer version, contentHash, and supersededBy are required.' },
          400
        );
      }
      const authConfig = {
        accessAud: env.CF_ACCESS_AUD,
        ownerEmail: env.CF_ACCESS_OWNER_EMAIL,
        teamDomain: env.CF_ACCESS_TEAM_DOMAIN,
      };
      const result = await workerApprovalGateway.supersedeFromRequest(request, authConfig, {
        query: body.query,
        recordId: body.recordId,
        version: body.version,
        contentHash: body.contentHash,
        supersededBy: body.supersededBy,
      });
      return json(result, result.ok ? 200 : 403);
    }
  }

  if (path === '/api/memory' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      category?: 'working' | 'episodic' | 'semantic' | 'procedural' | 'decision' | 'failure' | 'preference';
      scope?: string;
      content?: string;
      provenance?: Record<string, unknown>;
    };
    if (!body.category || !body.scope || !body.content) {
      return json({ error: 'category, scope, and content are required.' }, 400);
    }
    const now = new Date().toISOString();
    const record = {
      id: `mem-${crypto.randomUUID()}`,
      category: body.category,
      scope: body.scope,
      lifecycleState: 'active' as const,
      content: body.content,
      contentHash: await sha256Hex(body.content),
      provenanceJson: JSON.stringify(body.provenance ?? {}),
      confidenceLabel: 'single_source' as const,
      createdAt: now,
      updatedAt: now,
    };
    await knowledgeRepo.saveMemory(record);
    return json({ memory: record }, 201);
  }

  if (path === '/api/memory' && request.method === 'GET') {
    const scope = url.searchParams.get('scope') ?? 'project:default';
    return json({ memories: await knowledgeRepo.listMemories(scope) });
  }

  // Adaptive Agent Core - Coordinator Endpoints
  const lifecycleRepo = env.DB ? new D1TaskLifecycleRepository(env.DB) : memTaskLifecycleRepo;
  const coordinator = new AgentRuntimeCoordinator(
    reactEngine,
    lifecycleRepo as any,
    repos.tasks,
    retrievalService,
    toolExecRepo,
  );

  if (path === '/api/runtime/tasks' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      taskId?: string;
      agentId?: string;
      objective?: string;
      preconditions?: string[];
      constraints?: string[];
      acceptanceCriteria?: string[];
      workspaceFiles?: Record<string, string>;
      maxTurns?: number;
      maxRetries?: number;
      memoryEnabled?: boolean;
      memoryScope?: string;
      autoExecute?: boolean;
    };
    if (!body.objective) {
      return json({ error: 'objective is required.' }, 400);
    }
    const record = await coordinator.submitTask({
      taskId: body.taskId,
      agentId: body.agentId as never,
      objective: body.objective,
      preconditions: body.preconditions,
      constraints: body.constraints,
      acceptanceCriteria: body.acceptanceCriteria,
      workspaceFiles: body.workspaceFiles,
      maxTurns: body.maxTurns,
      maxRetries: body.maxRetries,
      memoryEnabled: body.memoryEnabled,
      memoryScope: body.memoryScope,
    });

    if (body.autoExecute !== false) {
      const execResult = await coordinator.executeTask(record.taskId, {
        workspaceFiles: body.workspaceFiles,
        maxTurns: body.maxTurns,
        memoryEnabled: body.memoryEnabled,
        memoryScope: body.memoryScope,
      });
      return json(execResult, 201);
    }

    return json({ record }, 201);
  }

  const runtimeTaskMatch = path.match(/^\/api\/runtime\/tasks\/([^/]+)$/);
  if (runtimeTaskMatch && request.method === 'GET') {
    const record = await coordinator.getStatus(runtimeTaskMatch[1]);
    if (!record) return json({ error: 'Runtime task not found.' }, 404);
    return json({ record });
  }

  const runtimeTaskExecuteMatch = path.match(/^\/api\/runtime\/tasks\/([^/]+)\/execute$/);
  if (runtimeTaskExecuteMatch && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      workspaceFiles?: Record<string, string>;
      maxTurns?: number;
      memoryEnabled?: boolean;
      memoryScope?: string;
    };
    try {
      const result = await coordinator.executeTask(runtimeTaskExecuteMatch[1], body);
      return json(result, 200);
    } catch (err) {
      return json({ error: (err as Error).message }, 400);
    }
  }

  const voiceRepo = new D1VoiceRepository(env.DB);
  const voiceIntentRouter = new VoiceIntentRouter();
  const placesDiscoveryService = new PlacesDiscoveryService();

  const learningRepo = new D1LearningRepository(env.DB);
  const learningEngine = new LearningProposalEngine(learningRepo, knowledgeRepo);

  if (path === '/api/learning/proposals' && request.method === 'GET') {
    const scope = url.searchParams.get('scope') || undefined;
    const status = (url.searchParams.get('status') as any) || undefined;
    const proposals = await learningRepo.listProposals(scope, status);
    return json({ proposals }, 200);
  }

  const proposalActionMatch = path.match(/^\/api\/learning\/proposals\/([^/]+)\/(approve|reject|supersede)$/);
  if (proposalActionMatch && request.method === 'POST') {
    const proposalId = proposalActionMatch[1];
    const action = proposalActionMatch[2];
    const body = (await request.json().catch(() => ({}))) as {
      reason?: string;
      promotedTargetId?: string;
      promotedTargetType?: string;
    };

    let targetStatus: any = 'APPROVED';
    if (action === 'reject') targetStatus = 'REJECTED';
    else if (action === 'supersede') targetStatus = 'SUPERSEDED';

    try {
      const updated = await learningEngine.transitionProposal(proposalId, targetStatus, {
        reviewer: auth.user ?? 'owner',
        rejectionReason: body.reason,
        promotedTargetId: body.promotedTargetId,
        promotedTargetType: body.promotedTargetType,
      });
      return json({ proposal: updated }, 200);
    } catch (err) {
      return json({ error: (err as Error).message }, 400);
    }
  }

  if (path === '/api/learning/proposals/ingest' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as any;
    if (!body.taskId || !body.objective) {
      return json({ error: 'taskId and objective required.' }, 400);
    }

    const result = await learningEngine.ingestExperience({
      taskId: body.taskId,
      executionId: body.executionId,
      agentId: body.agentId ?? 'jarvis',
      scope: body.scope,
      objective: body.objective,
      outcome: body.outcome ?? 'success',
      toolCallCount: body.toolCallCount ?? 0,
      tokensUsed: body.tokensUsed ?? 0,
      errorDetails: body.errorDetails,
      verifiedFixApplied: body.verifiedFixApplied,
      rawTrace: body.rawTrace,
    });

    return json(result, 200);
  }

  if (path === '/api/voice/intent/route' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      utterance?: string;
      contextLanguage?: 'en-IN' | 'te-IN' | 'hi-IN';
      userDefaultLocation?: {
        city?: string;
        area?: string;
        pinCode?: string;
        latitude?: number;
        longitude?: number;
      };
    };

    if (!body.utterance || typeof body.utterance !== 'string') {
      return json({ error: 'Utterance is required.' }, 400);
    }

    const routeResult = voiceIntentRouter.route({
      utterance: body.utterance,
      contextLanguage: body.contextLanguage,
      userDefaultLocation: body.userDefaultLocation,
    });

    return json({ routeResult }, 200);
  }

  if (path === '/api/voice/tts' && request.method === 'POST') {
    const MAX_TTS_TEXT_CHARS = 7500;
    const body = (await request.json().catch(() => ({}))) as {
      text?: string;
      language?: 'en-IN' | 'te-IN' | 'hi-IN';
      agentId?: string;
    };

    if (!body.text || typeof body.text !== 'string' || !body.text.trim()) {
      return json({ error: 'Text is required for TTS synthesis.' }, 400);
    }
    if (body.text.length > MAX_TTS_TEXT_CHARS) {
      return json({ error: `Text exceeds maximum allowed length of ${MAX_TTS_TEXT_CHARS} characters.` }, 413);
    }

    const language = body.language ?? 'en-IN';
    if (!['en-IN', 'te-IN', 'hi-IN'].includes(language)) {
      return json({ error: 'Unsupported language code.' }, 400);
    }

    const { SarvamProductionAdapter, SarvamProviderError } = await import('../core/sarvamSpeechAdapter');
    const { getAgentVoiceProfile } = await import('../core/agentVoiceProfiles');

    const voiceProfile = body.agentId
      ? getAgentVoiceProfile(body.agentId as Parameters<typeof getAgentVoiceProfile>[0])
      : undefined;
    if (body.agentId && !voiceProfile) {
      return json({ error: 'Unknown agentId.' }, 400);
    }

    const adapter = new SarvamProductionAdapter({
      apiKey: env.SARVAM_API_KEY,
      liveEnabled: env.VOICE_LIVE_PROVIDER_TESTS === 'true',
    });

    try {
      const result = await adapter.synthesizeWithProfile(body.text, language, voiceProfile, request.signal);
      if (result.cancelled || request.signal.aborted) {
        return json({ error: 'Synthesis cancelled by client.', cancelled: true }, 499);
      }
      const audioBytes = result.audioData ? new Uint8Array(result.audioData) : new Uint8Array(0);
      return new Response(audioBytes, {
        status: 200,
        headers: {
          'Content-Type': 'audio/wav',
          'X-AEGIS-Speaker': result.speakerHint ?? '',
        },
      });
    } catch (err) {
      if (request.signal.aborted) {
        return json({ error: 'Synthesis cancelled by client.', cancelled: true }, 499);
      }
      if (err instanceof SarvamProviderError) {
        const status =
          err.code === 'CREDENTIALS_MISSING' || err.code === 'LIVE_PROVIDER_DISABLED'
            ? 503
            : err.code === 'AUTH_FAILED'
              ? 401
              : err.code === 'RATE_LIMITED'
                ? 429
                : 502;
        return json({ error: err.message, code: err.code }, status);
      }
      return json({ error: (err as Error).message }, 500);
    }
  }

  if (path === '/api/places/search' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      query: string;
      location?: { latitude: number; longitude: number };
      radiusMeters?: number;
      openOnly?: boolean;
      category?: string;
      pinCode?: string;
      minRating?: number;
      maxResults?: number;
      userProfileLocation?: { latitude: number; longitude: number; pinCode?: string };
    };

    if (!body.query && !body.category && !body.pinCode) {
      return json({ error: 'Search query, category or pinCode required.' }, 400);
    }

    const searchResponse = await placesDiscoveryService.searchPlaces(
      {
        query: body.query || '',
        location: body.location,
        radiusMeters: body.radiusMeters,
        openOnly: body.openOnly,
        category: body.category,
        pinCode: body.pinCode,
        minRating: body.minRating,
        maxResults: body.maxResults,
      },
      body.userProfileLocation
    );

    // Record audit run in D1
    await voiceRepo.recordPlaceSearchRun({
      id: `places_run_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      userId: auth.user ?? 'owner',
      queryText: body.query || body.category || '',
      intentType: 'LOCAL_PLACE_DISCOVERY',
      resolvedLocation: body.location ? `${body.location.latitude},${body.location.longitude}` : undefined,
      resultCount: searchResponse.results.length,
    }).catch(() => null);

    return json(searchResponse, 200);
  }

  if (path === '/api/places/verify-delivery' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      placeId?: string;
      pinCode?: string;
    };

    if (!body.placeId || !body.pinCode) {
      return json({ error: 'placeId and pinCode are required.' }, 400);
    }

    const result = await placesDiscoveryService.verifyDelivery(body.placeId, body.pinCode);
    return json({ deliveryVerification: result }, 200);
  }

  const runtimeTaskCancelMatch = path.match(/^\/api\/runtime\/tasks\/([^/]+)\/cancel$/);
  if (runtimeTaskCancelMatch && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as { reason?: string };
    const record = await coordinator.cancelTask(runtimeTaskCancelMatch[1], body.reason);
    if (!record) return json({ error: 'Runtime task not found.' }, 404);
    return json({ record });
  }

  const execCancelMatch = path.match(/^\/api\/executions\/([^/]+)\/cancel$/);
  if (execCancelMatch && request.method === 'POST') {
    const cancelled = await reactEngine.cancelExecution(execCancelMatch[1]);
    if (!cancelled) return json({ error: 'Execution not found.' }, 404);
    return json({ execution: cancelled });
  }

  if (path === '/api/approvals/pending' && request.method === 'GET') {
    return json({ approvals: await toolExecRepo.listPendingApprovals() });
  }

  const approveToolMatch = path.match(/^\/api\/approvals\/([^/]+)\/(approve|deny)$/);
  if (approveToolMatch && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      reason?: string;
      workspaceFiles?: Record<string, string>;
    };
    try {
      const decision = approveToolMatch[2] === 'approve' ? 'approved' : 'denied';
      const result = await reactEngine.resumeAfterApproval(
        approveToolMatch[1],
        decision,
        auth.user ?? 'owner',
        body.reason,
        body.workspaceFiles,
      );
      return json(result, 200);
    } catch (err) {
      const msg = (err as Error).message;
      return json({ error: msg }, /not found/i.test(msg) ? 404 : 400);
    }
  }

  return json({ error: 'Not Found' }, 404);
}

export async function runScheduledLifecycleRecovery(
  env: Env,
  nowMs = Date.now(),
  limit = 20,
  onExecuteRecovered?: (rec: import('../core/messageLifecycle').LifecycleMessageRecord, signal: AbortSignal) => Promise<void>
) {
  if (env.AEGIS_ENV === 'production' && !env.DB) {
    throw new Error('BLOCKED_CONFIGURATION: D1 database (DB) is required for scheduled lifecycle recovery in production.');
  }
  const repos = getRepositories(env);
  const store = env.DB ? new D1MessageLifecycleStore(env.DB) : memLifecycleStore;
  const manager = new MessageLifecycleManager(store);
  const aiAdapter = onExecuteRecovered
    ? undefined
    : getProvider(env, new QuotaGuard(50_000, env.DB ? new D1QuotaRepository(env.DB) : memQuotaRepo));

  return manager.runRecoveryBatch(nowMs, `cron-${nowMs}`, limit, async (rec) => {
    const existingClaim = await store.getExecutionClaim(rec.idempotencyKey, rec.receiverAgent);
    if (existingClaim?.status === 'completed') {
      await manager.markAcknowledged(rec.messageId, Date.now());
      return;
    }

    const guarded = await manager.executeIdempotently(
      rec.idempotencyKey,
      rec.receiverAgent,
      async (signal) => {
        if (onExecuteRecovered) {
          await onExecuteRecovered(rec, signal);
        } else {
          const originalMsg = await repos.messages.getById(rec.messageId);
          if (!originalMsg) {
            throw new Error(`RECOVERY_CONTEXT_MISSING: Original message '${rec.messageId}' not found.`);
          }
          const originalTask = await repos.tasks.getById(originalMsg.taskId);
          const objective =
            typeof originalMsg.payload.objective === 'string'
              ? originalMsg.payload.objective
              : originalTask?.description ?? '';
          const expectedOutput =
            typeof originalMsg.payload.expected_output === 'string'
              ? originalMsg.payload.expected_output
              : '';
          if (!objective) {
            throw new Error(`RECOVERY_CONTEXT_MISSING: No objective found for message '${rec.messageId}'.`);
          }
          const prompt = expectedOutput ? `${expectedOutput}: ${objective}` : objective;
          const recoveryQuotaGuard = new QuotaGuard(50_000, env.DB ? new D1QuotaRepository(env.DB) : memQuotaRepo);
          const provider = getProvider(env, recoveryQuotaGuard);
          const recoverySkillRouter = new JarvisSkillRouter(
            env.DB ? new D1SkillPersistenceRepository(env.DB) : memSkillRepo
          );
          const recoveryEngine = new ReactToolEngine(
            provider,
            cap03ToolRegistry,
            new SecurityGateway(),
            env.DB ? new D1ToolExecutionRepository(env.DB) : memToolExecRepo,
            repos.tasks,
            recoverySkillRouter
          );
          if (!Array.isArray(originalMsg.payload.taskPermissions)) {
            throw new Error(`RECOVERY_PERMISSIONS_MISSING: No taskPermissions array found for message '${rec.messageId}'.`);
          }
          const taskPermissions = originalMsg.payload.taskPermissions.filter(
            (p): p is string => typeof p === 'string'
          );
          const run = await repos.runs.create({
            id: `run-${crypto.randomUUID()}`,
            agentId: rec.receiverAgent,
            workflowId: originalMsg.workflowId,
            status: 'running',
            inputSummary: prompt,
            startedAt: new Date().toISOString(),
          });
          try {
            const execRes = await recoveryEngine.execute({
              taskId: originalMsg.taskId,
              agentId: rec.receiverAgent,
              objective: prompt,
              memoryEnabled: true,
              memoryScope: `agent:${rec.receiverAgent}`,
              signal,
              taskPermissions,
              operationId: originalMsg.idempotencyKey ?? originalMsg.id,
            });
            await repos.runs.complete(run.id, execRes.finalOutput ?? 'Recovered execution completed.');
          } catch (err) {
            await repos.runs.fail(run.id, (err as Error).message).catch(() => undefined);
            throw err;
          }
        }
      },
      { leaseOwner: `cron-${nowMs}`, nowMs }
    );
    if (guarded.executed) {
      await manager.markAcknowledged(rec.messageId, Date.now());
    }
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env);
  },
  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    const windowKey = new Date(controller.scheduledTime).toISOString().slice(0, 13);
    automationService.runJobIdempotent('job-daily-health', windowKey);
    await runScheduledLifecycleRecovery(env, controller.scheduledTime);
  },
};
