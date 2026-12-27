export type AgentId =
  | 'jarvis'
  | 'commander'
  | 'research'
  | 'developer'
  | 'analyst'
  | 'auditor'
  | 'automation'
  | 'memory'
  | 'document'
  | 'business_development';

export type AuthorityTier = 'executive' | 'orchestrator' | 'specialist' | 'auditor';

export type AgentStatus = 'operational' | 'busy' | 'paused' | 'error';

export interface AgentDefinition {
  id: AgentId;
  code: string;
  name: string;
  role: string;
  authorityTier: AuthorityTier;
  status: AgentStatus;
  capabilities: string[];
}

export interface SkillDefinition {
  id: string;
  name: string;
  ownerAgent: AgentId;
  version: string;
  description: string;
  requiredPermissions: string[];
  status: 'active' | 'disabled';
}

export type TaskStatus = 'pending' | 'in_progress' | 'paused_quota' | 'completed' | 'failed';
export type TaskPriority = 'low' | 'normal' | 'high' | 'critical';

export interface TaskRecord {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assignedAgent: AgentId;
  requestedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id?: number;
  agentId: AgentId;
  action: string;
  resource: string;
  decision: 'ALLOW' | 'DENY';
  reason: string;
  createdAt: string;
}

export interface UsageSnapshot {
  date: string;
  requestsCount: number;
  tokensUsed: number;
  tokenBudget: number;
  status: 'ok' | 'exhausted';
}

export interface AIRequest {
  agentId: AgentId;
  prompt: string;
  maxTokens?: number;
  idempotencyKey?: string;
  allowToolCalls?: boolean;
  toolDeclarations?: Array<{ name: string; description: string; parameters: Record<string, unknown> }>;
  signal?: AbortSignal;
}

export type GeminiCompletionStatus =
  | 'COMPLETE'
  | 'PARTIAL_MAX_TOKENS'
  | 'FUNCTION_CALL'
  | 'SAFETY'
  | 'RECITATION'
  | 'BLOCKLIST'
  | 'PROHIBITED_CONTENT'
  | 'MAX_TOKENS'
  | 'UNEXPECTED_TOOL_CALL'
  | 'MALFORMED_FUNCTION_CALL'
  | 'EMPTY_USER_VISIBLE_TEXT'
  | 'PROMPT_BLOCKED'
  | 'UNKNOWN_COMPLETION';

export interface GeminiFunctionCall {
  name: string;
  args?: Record<string, unknown>;
  thoughtSignature?: string;
}

export interface GeminiUsageMetadata {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  totalTokenCount?: number;
  thoughtsTokenCount?: number;
}

export interface AIResponse {
  provider: 'mock' | 'gemini' | 'workers-ai';
  content: string;
  tokensUsed: number;
  pausedForQuota?: boolean;
  model?: string;
  responseId?: string;
  modelVersion?: string;
  finishReason?: string;
  completionStatus?: GeminiCompletionStatus;
  usageMetadata?: GeminiUsageMetadata;
  functionCalls?: GeminiFunctionCall[];
  correlationId?: string;
}
