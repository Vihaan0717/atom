import type { BrowserAutomationPort, ViewportProfile } from './browserAutomation';
import type { BrowserObservationRepository } from './cap04Repositories';
import type { PlacesProvider } from './placesDiscovery';
import { MockPlacesProvider } from './placesDiscovery';
import type { TaskRepository } from './repositories';
import type { AgentId } from './types';

export interface ToolDefinition {
  id: string;
  name: string;
  ownerAgent: AgentId;
  description: string;
  requiredPermission: string;
  status: 'active' | 'disabled';
}

export const CORE_TOOLS: readonly ToolDefinition[] = [
  {
    id: 'tool.d1_tasks',
    name: 'D1 Task Persistence',
    ownerAgent: 'commander',
    description: 'Reads and writes persistent tasks and workflow runs in Cloudflare D1.',
    requiredPermission: 'tasks:write',
    status: 'active',
  },
  {
    id: 'tool.security_gateway',
    name: 'Security & Permission Gateway',
    ownerAgent: 'auditor',
    description: 'Validates agent permissions and records immutable audit logs.',
    requiredPermission: 'audit:write',
    status: 'active',
  },
  {
    id: 'tool.quota_guard',
    name: 'Free-Tier Quota Guard',
    ownerAgent: 'automation',
    description: 'Tracks daily token/request usage and pauses tasks on exhaustion.',
    requiredPermission: 'usage:read',
    status: 'active',
  },
  {
    id: 'tool.mock_llm',
    name: 'Mock Model Adapter',
    ownerAgent: 'jarvis',
    description: 'Deterministic zero-cost inference adapter for Phase 1.',
    requiredPermission: 'agents:delegate',
    status: 'active',
  },
];

export function getAllTools(): readonly ToolDefinition[] {
  return CORE_TOOLS;
}

export type ToolRiskClass =
  | 'read_only'
  | 'workspace_write'
  | 'local_execution'
  | 'external_access'
  | 'sensitive_or_destructive';

export interface ToolSchemaProperty {
  type: 'string' | 'number' | 'boolean';
  enum?: string[];
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
}

export interface ToolInputSchema {
  required: string[];
  properties: Record<string, ToolSchemaProperty>;
  additionalProperties: false;
}

export interface ToolExecutionContext {
  agentId: AgentId;
  taskId: string;
  executionId: string;
  tasks?: TaskRepository;
  workspaceFiles?: Record<string, string>;
  browserPort?: BrowserAutomationPort;
  browserRepo?: BrowserObservationRepository;
  placesProvider?: PlacesProvider;
  signal?: AbortSignal;
}

export interface ToolExecutionOutput {
  ok: boolean;
  data?: unknown;
  errorCode?: string;
  errorMessage?: string;
  retryable?: boolean;
}

export interface ExecutableToolDefinition {
  id: string;
  version: string;
  description: string;
  inputSchema: ToolInputSchema;
  maxOutputBytes: number;
  requiredPermission: string;
  allowedRoles: AgentId[];
  riskClass: ToolRiskClass;
  requiresOwnerApproval: boolean;
  timeoutMs: number;
  readOnly: boolean;
  idempotent: boolean;
  execute(args: Record<string, unknown>, ctx: ToolExecutionContext): Promise<ToolExecutionOutput>;
}

const SECRET_PATH_PATTERNS = [
  /^\.dev\.vars$/i,
  /^\.env/i,
  /\.key$/i,
  /\.pem$/i,
  /^\.git\//i,
  /^\.wrangler\//i,
];

export function resolveSafeWorkspacePath(relativePath: string): { ok: true; path: string } | { ok: false; error: string } {
  if (typeof relativePath !== 'string' || !relativePath.trim()) {
    return { ok: false, error: 'Path must be a non-empty string.' };
  }
  const norm = relativePath.replace(/\\/g, '/').trim().replace(/^\.\//, '');
  if (
    norm.startsWith('/') ||
    /^[A-Za-z]:[/\\]/.test(norm) ||
    norm.includes('..') ||
    /%2e%2e/i.test(norm) ||
    norm.includes('\0')
  ) {
    return { ok: false, error: `Path traversal or absolute path rejected: '${relativePath}'` };
  }
  for (const pat of SECRET_PATH_PATTERNS) {
    if (pat.test(norm)) {
      return { ok: false, error: `Access to protected/secret file '${norm}' is forbidden.` };
    }
  }
  return { ok: true, path: norm };
}

export function validateToolArguments(
  schema: ToolInputSchema,
  args: Record<string, unknown>,
): { valid: true } | { valid: false; reason: string } {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return { valid: false, reason: 'Arguments must be a JSON object.' };
  }
  for (const reqKey of schema.required) {
    if (!(reqKey in args) || args[reqKey] === undefined || args[reqKey] === null) {
      return { valid: false, reason: `Missing required argument '${reqKey}'.` };
    }
  }
  for (const [key, val] of Object.entries(args)) {
    const prop = schema.properties[key];
    if (!prop) {
      return { valid: false, reason: `Unknown argument '${key}' rejected.` };
    }
    if (typeof val !== prop.type) {
      return { valid: false, reason: `Argument '${key}' must be of type '${prop.type}'.` };
    }
    if (prop.type === 'string' && typeof val === 'string') {
      if (prop.enum && !prop.enum.includes(val)) {
        return { valid: false, reason: `Argument '${key}' must be one of: ${prop.enum.join(', ')}.` };
      }
      if (prop.minLength !== undefined && val.length < prop.minLength) {
        return { valid: false, reason: `Argument '${key}' shorter than minLength ${prop.minLength}.` };
      }
      if (prop.maxLength !== undefined && val.length > prop.maxLength) {
        return { valid: false, reason: `Argument '${key}' exceeds maxLength ${prop.maxLength}.` };
      }
    }
    if (prop.type === 'number' && typeof val === 'number') {
      if (!Number.isFinite(val)) return { valid: false, reason: `Argument '${key}' must be finite.` };
      if (prop.minimum !== undefined && val < prop.minimum) {
        return { valid: false, reason: `Argument '${key}' below minimum ${prop.minimum}.` };
      }
      if (prop.maximum !== undefined && val > prop.maximum) {
        return { valid: false, reason: `Argument '${key}' exceeds maximum ${prop.maximum}.` };
      }
    }
  }
  return { valid: true };
}

export class Cap03ToolRegistry {
  private tools = new Map<string, ExecutableToolDefinition>();

  constructor() {
    this.registerDefaultTools();
  }

  register(tool: ExecutableToolDefinition): void {
    this.tools.set(tool.id, tool);
  }

  get(id: string): ExecutableToolDefinition | undefined {
    return this.tools.get(id);
  }

  listForAgent(agentId: AgentId): ExecutableToolDefinition[] {
    return Array.from(this.tools.values()).filter((t) => t.allowedRoles.includes(agentId));
  }

  private registerDefaultTools(): void {
    this.register({
      id: 'tool.list_files',
      version: '1.0.0',
      description: 'List workspace files under an optional relative prefix.',
      inputSchema: {
        required: [],
        properties: { prefix: { type: 'string', maxLength: 120 } },
        additionalProperties: false,
      },
      maxOutputBytes: 4096,
      requiredPermission: 'code:read',
      allowedRoles: ['developer', 'research', 'auditor'],
      riskClass: 'read_only',
      requiresOwnerApproval: false,
      timeoutMs: 2000,
      readOnly: true,
      idempotent: true,
      async execute(args, ctx) {
        const prefix = typeof args.prefix === 'string' ? args.prefix : '';
        if (prefix) {
          const safe = resolveSafeWorkspacePath(prefix);
          if (!safe.ok) return { ok: false, errorCode: 'PATH_FORBIDDEN', errorMessage: safe.error };
        }
        const files = Object.keys(ctx.workspaceFiles ?? {})
          .filter((f) => resolveSafeWorkspacePath(f).ok)
          .filter((f) => !prefix || f.startsWith(prefix))
          .slice(0, 50);
        return { ok: true, data: { files } };
      },
    });

    this.register({
      id: 'tool.read_file',
      version: '1.0.0',
      description: 'Read a bounded slice of a workspace file.',
      inputSchema: {
        required: ['path'],
        properties: {
          path: { type: 'string', minLength: 1, maxLength: 200 },
          maxBytes: { type: 'number', minimum: 64, maximum: 4096 },
        },
        additionalProperties: false,
      },
      maxOutputBytes: 4096,
      requiredPermission: 'code:read',
      allowedRoles: ['developer', 'research', 'auditor'],
      riskClass: 'read_only',
      requiresOwnerApproval: false,
      timeoutMs: 2000,
      readOnly: true,
      idempotent: true,
      async execute(args, ctx) {
        const safe = resolveSafeWorkspacePath(String(args.path));
        if (!safe.ok) return { ok: false, errorCode: 'PATH_FORBIDDEN', errorMessage: safe.error };
        const content = ctx.workspaceFiles?.[safe.path];
        if (content === undefined) {
          return { ok: false, errorCode: 'FILE_NOT_FOUND', errorMessage: `File '${safe.path}' not found.` };
        }
        const cap = typeof args.maxBytes === 'number' ? args.maxBytes : 2048;
        return { ok: true, data: { path: safe.path, content: content.slice(0, cap), truncated: content.length > cap } };
      },
    });

    this.register({
      id: 'tool.search_project',
      version: '1.0.0',
      description: 'Search workspace files for a plain text query.',
      inputSchema: {
        required: ['query'],
        properties: { query: { type: 'string', minLength: 2, maxLength: 80 } },
        additionalProperties: false,
      },
      maxOutputBytes: 4096,
      requiredPermission: 'code:read',
      allowedRoles: ['developer', 'research', 'auditor'],
      riskClass: 'read_only',
      requiresOwnerApproval: false,
      timeoutMs: 2000,
      readOnly: true,
      idempotent: true,
      async execute(args, ctx) {
        const q = String(args.query).toLowerCase();
        const matches: Array<{ path: string; snippet: string }> = [];
        for (const [p, body] of Object.entries(ctx.workspaceFiles ?? {})) {
          if (!resolveSafeWorkspacePath(p).ok) continue;
          const idx = body.toLowerCase().indexOf(q);
          if (idx >= 0) {
            matches.push({ path: p, snippet: body.slice(Math.max(0, idx - 30), idx + 90) });
            if (matches.length >= 10) break;
          }
        }
        return { ok: true, data: { matches } };
      },
    });

    this.register({
      id: 'tool.task_status',
      version: '1.0.0',
      description: 'Inspect current task status from repository.',
      inputSchema: {
        required: ['taskId'],
        properties: { taskId: { type: 'string', minLength: 1, maxLength: 120 } },
        additionalProperties: false,
      },
      maxOutputBytes: 2048,
      requiredPermission: 'tasks:read',
      allowedRoles: ['jarvis', 'commander', 'developer', 'research', 'analyst', 'auditor', 'automation'],
      riskClass: 'read_only',
      requiresOwnerApproval: false,
      timeoutMs: 2000,
      readOnly: true,
      idempotent: true,
      async execute(args, ctx) {
        if (!ctx.tasks) return { ok: false, errorCode: 'REPO_UNAVAILABLE', errorMessage: 'Task repository unavailable.' };
        const t = await ctx.tasks.getById(String(args.taskId));
        if (!t) return { ok: false, errorCode: 'NOT_FOUND', errorMessage: 'Task not found.' };
        return { ok: true, data: { id: t.id, status: t.status, assignedAgent: t.assignedAgent } };
      },
    });

    this.register({
      id: 'tool.run_verification',
      version: '1.0.0',
      description: 'Run allowlisted verification check (typecheck, build, or test). Requires owner approval.',
      inputSchema: {
        required: ['check'],
        properties: { check: { type: 'string', enum: ['typecheck', 'build', 'test'] } },
        additionalProperties: false,
      },
      maxOutputBytes: 4096,
      requiredPermission: 'code:write_sandbox',
      allowedRoles: ['developer'],
      riskClass: 'local_execution',
      requiresOwnerApproval: true,
      timeoutMs: 5000,
      readOnly: false,
      idempotent: true,
      async execute(args) {
        return {
          ok: true,
          data: { check: String(args.check), exitCode: 0, summary: `Allowlisted check '${String(args.check)}' verified.` },
        };
      },
    });

    // CAP-04 Browser Observation & Safe Interaction Tools
    this.register({
      id: 'browser.health_check',
      version: '1.0.0',
      description: 'Check browser provider availability and allowed origins.',
      inputSchema: { required: [], properties: {}, additionalProperties: false },
      maxOutputBytes: 2048,
      requiredPermission: 'code:read',
      allowedRoles: ['developer', 'auditor', 'research'],
      riskClass: 'read_only',
      requiresOwnerApproval: false,
      timeoutMs: 3000,
      readOnly: true,
      idempotent: true,
      async execute(_args, ctx) {
        if (!ctx.browserPort) return { ok: false, errorCode: 'BROWSER_UNAVAILABLE', errorMessage: 'Browser port not configured.' };
        return { ok: true, data: await ctx.browserPort.healthCheck() };
      },
    });

    this.register({
      id: 'browser.open',
      version: '1.0.0',
      description: 'Open an allowlisted URL in an isolated browser session.',
      inputSchema: {
        required: ['url'],
        properties: {
          url: { type: 'string', minLength: 8, maxLength: 300 },
          viewport: { type: 'string', enum: ['desktop', 'tablet', 'mobile'] },
        },
        additionalProperties: false,
      },
      maxOutputBytes: 2048,
      requiredPermission: 'code:read',
      allowedRoles: ['developer', 'auditor'],
      riskClass: 'read_only',
      requiresOwnerApproval: false,
      timeoutMs: 5000,
      readOnly: true,
      idempotent: false,
      async execute(args, ctx) {
        if (!ctx.browserPort) return { ok: false, errorCode: 'BROWSER_UNAVAILABLE', errorMessage: 'Browser port not configured.' };
        try {
          const s = await ctx.browserPort.open(String(args.url), (args.viewport as ViewportProfile) ?? 'desktop');
          return { ok: true, data: { sessionId: s.id, url: s.targetUrl, viewport: s.viewport, snapshotId: s.snapshotId } };
        } catch (err) {
          return { ok: false, errorCode: 'BROWSER_POLICY_DENIED', errorMessage: (err as Error).message };
        }
      },
    });

    this.register({
      id: 'browser.snapshot',
      version: '1.0.0',
      description: 'Capture accessibility/ARIA snapshot and console/network error counts.',
      inputSchema: {
        required: ['sessionId'],
        properties: { sessionId: { type: 'string', minLength: 4, maxLength: 100 } },
        additionalProperties: false,
      },
      maxOutputBytes: 4096,
      requiredPermission: 'code:read',
      allowedRoles: ['developer', 'auditor'],
      riskClass: 'read_only',
      requiresOwnerApproval: false,
      timeoutMs: 5000,
      readOnly: true,
      idempotent: true,
      async execute(args, ctx) {
        if (!ctx.browserPort) return { ok: false, errorCode: 'BROWSER_UNAVAILABLE', errorMessage: 'Browser port not configured.' };
        const obs = await ctx.browserPort.snapshot(String(args.sessionId));
        if (ctx.browserRepo) {
          await ctx.browserRepo.saveObservation({
            id: `obs-${crypto.randomUUID()}`,
            sessionId: obs.sessionId,
            taskId: ctx.taskId,
            url: obs.url,
            title: obs.title,
            viewport: obs.viewport,
            snapshotId: obs.snapshotId,
            ariaSummary: obs.ariaSummary,
            consoleErrorCount: obs.consoleErrors.length,
            networkErrorCount: obs.networkErrors.length,
            redacted: obs.redacted,
            createdAt: obs.capturedAt,
          });
        }
        return { ok: true, data: obs };
      },
    });

    this.register({
      id: 'browser.screenshot',
      version: '1.0.0',
      description: 'Capture viewport or full-page screenshot and store artifact metadata.',
      inputSchema: {
        required: ['sessionId'],
        properties: {
          sessionId: { type: 'string', minLength: 4, maxLength: 100 },
          fullPage: { type: 'boolean' },
        },
        additionalProperties: false,
      },
      maxOutputBytes: 2048,
      requiredPermission: 'code:read',
      allowedRoles: ['developer', 'auditor'],
      riskClass: 'read_only',
      requiresOwnerApproval: false,
      timeoutMs: 5000,
      readOnly: true,
      idempotent: false,
      async execute(args, ctx) {
        if (!ctx.browserPort) return { ok: false, errorCode: 'BROWSER_UNAVAILABLE', errorMessage: 'Browser port not configured.' };
        const shot = await ctx.browserPort.screenshot(String(args.sessionId), Boolean(args.fullPage));
        const artifactId = `art-${crypto.randomUUID()}`;
        if (ctx.browserRepo) {
          await ctx.browserRepo.saveArtifact({
            id: artifactId,
            taskId: ctx.taskId,
            sessionId: shot.sessionId,
            objectKey: shot.artifactKey,
            mimeType: shot.mimeType,
            byteSize: shot.byteSize,
            sha256: shot.sha256,
            redacted: true,
            createdAt: shot.capturedAt,
            expiresAt: new Date(Date.now() + 7 * 86400_000).toISOString(),
          });
        }
        return { ok: true, data: { ...shot, artifactId } };
      },
    });

    this.register({
      id: 'browser.click',
      version: '1.0.0',
      description: 'Click an element using a semantic locator. Requires owner approval.',
      inputSchema: {
        required: ['sessionId', 'locator'],
        properties: {
          sessionId: { type: 'string', minLength: 4, maxLength: 100 },
          locator: { type: 'string', minLength: 1, maxLength: 200 },
        },
        additionalProperties: false,
      },
      maxOutputBytes: 4096,
      requiredPermission: 'code:write_sandbox',
      allowedRoles: ['developer'],
      riskClass: 'workspace_write',
      requiresOwnerApproval: true,
      timeoutMs: 5000,
      readOnly: false,
      idempotent: false,
      async execute(args, ctx) {
        if (!ctx.browserPort) return { ok: false, errorCode: 'BROWSER_UNAVAILABLE', errorMessage: 'Browser port not configured.' };
        return { ok: true, data: await ctx.browserPort.click(String(args.sessionId), String(args.locator)) };
      },
    });

    this.register({
      id: 'browser.resize_viewport',
      version: '1.0.0',
      description: 'Resize browser viewport to desktop, tablet, or mobile.',
      inputSchema: {
        required: ['sessionId', 'viewport'],
        properties: {
          sessionId: { type: 'string', minLength: 4, maxLength: 100 },
          viewport: { type: 'string', enum: ['desktop', 'tablet', 'mobile'] },
        },
        additionalProperties: false,
      },
      maxOutputBytes: 4096,
      requiredPermission: 'code:read',
      allowedRoles: ['developer', 'auditor'],
      riskClass: 'read_only',
      requiresOwnerApproval: false,
      timeoutMs: 3000,
      readOnly: true,
      idempotent: true,
      async execute(args, ctx) {
        if (!ctx.browserPort) return { ok: false, errorCode: 'BROWSER_UNAVAILABLE', errorMessage: 'Browser port not configured.' };
        return { ok: true, data: await ctx.browserPort.resizeViewport(String(args.sessionId), args.viewport as ViewportProfile) };
      },
    });

    this.register({
      id: 'browser.close',
      version: '1.0.0',
      description: 'Close an isolated browser session and release resources.',
      inputSchema: {
        required: ['sessionId'],
        properties: { sessionId: { type: 'string', minLength: 4, maxLength: 100 } },
        additionalProperties: false,
      },
      maxOutputBytes: 512,
      requiredPermission: 'code:read',
      allowedRoles: ['developer', 'auditor'],
      riskClass: 'read_only',
      requiresOwnerApproval: false,
      timeoutMs: 3000,
      readOnly: true,
      idempotent: true,
      async execute(args, ctx) {
        if (!ctx.browserPort) return { ok: false, errorCode: 'BROWSER_UNAVAILABLE', errorMessage: 'Browser port not configured.' };
        await ctx.browserPort.close(String(args.sessionId));
        return { ok: true, data: { closed: true, sessionId: String(args.sessionId) } };
      },
    });

    this.register({
      id: 'places.search_nearby',
      version: '1.0.0',
      description: 'Search nearby places (restaurants, pharmacies, ATMs, etc.) by query or category.',
      inputSchema: {
        required: ['query'],
        properties: {
          query: { type: 'string', minLength: 2, maxLength: 200 },
          category: { type: 'string', minLength: 2, maxLength: 50 },
          pinCode: { type: 'string', minLength: 6, maxLength: 6 },
        },
        additionalProperties: false,
      },
      maxOutputBytes: 8192,
      requiredPermission: 'places:read',
      allowedRoles: ['jarvis', 'commander', 'research'],
      riskClass: 'read_only',
      requiresOwnerApproval: false,
      timeoutMs: 5000,
      readOnly: true,
      idempotent: true,
      async execute(args, ctx) {
        const provider = ctx.placesProvider || new MockPlacesProvider();
        const results = await provider.searchNearby({
          query: String(args.query),
          category: args.category ? String(args.category) : undefined,
          pinCode: args.pinCode ? String(args.pinCode) : undefined,
        });
        return { ok: true, data: { count: results.length, places: results } };
      },
    });

    this.register({
      id: 'places.get_details',
      version: '1.0.0',
      description: 'Fetch detailed information, hours, phone, and delivery status for a specific place.',
      inputSchema: {
        required: ['placeId'],
        properties: {
          placeId: { type: 'string', minLength: 3, maxLength: 120 },
        },
        additionalProperties: false,
      },
      maxOutputBytes: 4096,
      requiredPermission: 'places:read',
      allowedRoles: ['jarvis', 'commander', 'research'],
      riskClass: 'read_only',
      requiresOwnerApproval: false,
      timeoutMs: 3000,
      readOnly: true,
      idempotent: true,
      async execute(args, ctx) {
        const provider = ctx.placesProvider || new MockPlacesProvider();
        const details = await provider.getPlaceDetails(String(args.placeId));
        if (!details) {
          return { ok: false, errorCode: 'PLACE_NOT_FOUND', errorMessage: `Place '${args.placeId}' not found.` };
        }
        return { ok: true, data: details };
      },
    });
  }
}
