import { AgentCommunicationBus } from '../core/agentBus';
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
  D1ToolExecutionRepository,
  InMemoryToolExecutionRepository,
} from '../core/cap03Repositories';
import {
  D1BrowserObservationRepository,
  InMemoryBrowserObservationRepository,
} from '../core/cap04Repositories';
import { ReactToolEngine } from '../core/reactToolEngine';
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
  AEGIS_DAILY_TOKEN_BUDGET?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
}

const memQuotaRepo = new InMemoryQuotaRepository();
const memSkillRepo = new InMemorySkillPersistenceRepository();
const memToolExecRepo = new InMemoryToolExecutionRepository();
const memBrowserObsRepo = new InMemoryBrowserObservationRepository();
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
  const bus = new AgentCommunicationBus(repos.messages);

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
  const reactEngine = new ReactToolEngine(
    aiAdapter,
    cap03ToolRegistry,
    securityGateway,
    toolExecRepo,
    repos.tasks,
    reqSkillRouter,
    activeBrowserAdapter,
    browserObsRepo,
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
      );
    }
    const result = await engineForRequest.execute({
      taskId: body.taskId ?? `task-${crypto.randomUUID()}`,
      agentId: body.agentId as never,
      objective: body.objective,
      workspaceFiles: body.workspaceFiles,
      maxTurns: body.maxTurns,
    });
    return json(result, 201);
  }

  const execStatusMatch = path.match(/^\/api\/executions\/([^/]+)$/);
  if (execStatusMatch && request.method === 'GET') {
    const exec = await toolExecRepo.getExecution(execStatusMatch[1]);
    if (!exec) return json({ error: 'Execution not found.' }, 404);
    return json({ execution: exec, toolCalls: await toolExecRepo.listToolCalls(exec.id) });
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env);
  },
  async scheduled(controller: ScheduledController, _env: Env): Promise<void> {
    const windowKey = new Date(controller.scheduledTime).toISOString().slice(0, 13);
    automationService.runJobIdempotent('job-daily-health', windowKey);
  },
};
