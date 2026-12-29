import { QuotaPersistenceError, type QuotaRepository } from './cap02Repositories';
import type {
  AIRequest,
  AIResponse,
  GeminiCompletionStatus,
  GeminiFunctionCall,
  GeminiUsageMetadata,
  UsageSnapshot,
} from './types';

export interface NormalizedToolCall {
  callId: string;
  toolName: string;
  arguments: Record<string, unknown>;
  provider?: string;
}

export type NormalizedModelTurn =
  | { kind: 'message'; content: string }
  | { kind: 'tool_calls'; content?: string; calls: NormalizedToolCall[] }
  | { kind: 'finished'; content: string }
  | { kind: 'refusal'; reason: string }
  | { kind: 'invalid'; reason: string };

/**
 * Normalizes provider-specific AIResponse into a provider-independent turn.
 * Never infers tool calls from plain assistant prose.
 */
export function normalizeModelTurn(res: AIResponse, maxCallsPerTurn = 3): NormalizedModelTurn {
  if (res.completionStatus === 'SAFETY' || res.completionStatus === 'PROHIBITED_CONTENT' || res.completionStatus === 'PROMPT_BLOCKED') {
    return { kind: 'refusal', reason: `Provider refused generation (${res.completionStatus}).` };
  }

  const rawCalls = res.functionCalls;
  if (Array.isArray(rawCalls) && rawCalls.length > 0) {
    if (rawCalls.length > maxCallsPerTurn) {
      return { kind: 'invalid', reason: `Too many tool calls in one turn (${rawCalls.length} > ${maxCallsPerTurn}).` };
    }
    const calls: NormalizedToolCall[] = [];
    const seenIds = new Set<string>();
    for (let i = 0; i < rawCalls.length; i++) {
      const fc = rawCalls[i];
      if (!fc || typeof fc.name !== 'string' || !fc.name.trim()) {
        return { kind: 'invalid', reason: `Malformed tool call at index ${i}: missing tool name.` };
      }
      if (fc.args !== undefined && (typeof fc.args !== 'object' || fc.args === null || Array.isArray(fc.args))) {
        return { kind: 'invalid', reason: `Malformed arguments for tool '${fc.name}': expected JSON object.` };
      }
      const serialized = JSON.stringify(fc.args ?? {});
      if (serialized.length > 8192) {
        return { kind: 'invalid', reason: `Tool call arguments exceed 8192 byte limit for '${fc.name}'.` };
      }
      const callId = `call-${i}-${fc.name}`;
      if (seenIds.has(callId)) {
        return { kind: 'invalid', reason: `Duplicate tool call ID '${callId}'.` };
      }
      seenIds.add(callId);
      calls.push({
        callId,
        toolName: fc.name.trim(),
        arguments: (fc.args ?? {}) as Record<string, unknown>,
        provider: res.provider,
      });
    }
    return { kind: 'tool_calls', content: res.content || undefined, calls };
  }

  if (typeof res.content === 'string' && res.content.trim().length > 0) {
    return { kind: 'finished', content: res.content };
  }

  return { kind: 'invalid', reason: 'Empty or unrecognized model response.' };
}

export interface AIProviderAdapter {
  readonly name: 'mock' | 'gemini' | 'workers-ai';
  generate(request: AIRequest): Promise<AIResponse>;
  generateStructured<T>(request: AIRequest): Promise<{ data: T | null; raw: AIResponse }>;
  healthCheck(): Promise<{ ok: boolean; provider: string; detail?: string }>;
}

/**
 * Redacts sensitive personal/financial/credential patterns before external inference.
 */
export function redactSensitiveContent(text: string): { redacted: string; hadRedactions: boolean } {
  let hadRedactions = false;
  let redacted = text;

  const patterns: Array<[RegExp, string]> = [
    [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]'],
    [/\b\d{12,16}\b/g, '[REDACTED_NUMBER]'],
    [/\b(?:AIza|sk-|ghp_|gho_)[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_KEY]'],
    [/(?:password|pin|upi|secret|token)\s*[:=]\s*\S+/gi, '[REDACTED_CREDENTIAL]'],
  ];

  for (const [regex, replacement] of patterns) {
    if (regex.test(redacted)) {
      hadRedactions = true;
      redacted = redacted.replace(regex, replacement);
    }
  }

  return { redacted, hadRedactions };
}

/**
 * Tracks daily UTC free-tier token usage and pauses execution when exhausted.
 * When backed by a QuotaRepository (D1), reads/writes are durable, atomic,
 * idempotent, and fail-closed on persistence errors.
 */
export class QuotaGuard {
  private requestsCount = 0;
  private tokensUsed = 0;
  private currentUtcDate = new Date().toISOString().slice(0, 10);

  constructor(
    private readonly dailyTokenBudget: number = 50_000,
    private readonly repo?: QuotaRepository,
    private readonly scopeKey: string = 'global',
  ) {}

  private rolloverIfNeeded(utcDate: string): void {
    if (this.currentUtcDate !== utcDate) {
      this.currentUtcDate = utcDate;
      this.requestsCount = 0;
      this.tokensUsed = 0;
    }
  }

  canConsume(estimatedTokens: number): boolean {
    const today = new Date().toISOString().slice(0, 10);
    this.rolloverIfNeeded(today);
    return this.tokensUsed + estimatedTokens <= this.dailyTokenBudget;
  }

  record(tokens: number): void {
    const today = new Date().toISOString().slice(0, 10);
    this.rolloverIfNeeded(today);
    this.requestsCount += 1;
    this.tokensUsed += tokens;
  }

  getSnapshot(): UsageSnapshot {
    const date = new Date().toISOString().slice(0, 10);
    this.rolloverIfNeeded(date);
    return {
      date,
      requestsCount: this.requestsCount,
      tokensUsed: this.tokensUsed,
      tokenBudget: this.dailyTokenBudget,
      status: this.tokensUsed >= this.dailyTokenBudget ? 'exhausted' : 'ok',
    };
  }

  async canConsumeAsync(estimatedTokens: number, utcDate = new Date().toISOString().slice(0, 10)): Promise<boolean> {
    if (!this.repo) {
      this.rolloverIfNeeded(utcDate);
      return this.tokensUsed + estimatedTokens <= this.dailyTokenBudget;
    }
    const { allowed, snapshot } = await this.repo.canConsume(utcDate, estimatedTokens, this.dailyTokenBudget);
    this.currentUtcDate = snapshot.date;
    this.requestsCount = snapshot.requestsCount;
    this.tokensUsed = snapshot.tokensUsed;
    return allowed;
  }

  async recordAsync(
    tokens: number,
    meta: { idempotencyKey?: string; provider?: string; model?: string; agentId?: string; utcDate?: string } = {},
  ): Promise<{ deduplicated: boolean; snapshot: UsageSnapshot }> {
    const utcDate = meta.utcDate ?? new Date().toISOString().slice(0, 10);
    if (!this.repo) {
      this.rolloverIfNeeded(utcDate);
      this.requestsCount += 1;
      this.tokensUsed += Math.round(tokens);
      return { deduplicated: false, snapshot: this.getSnapshot() };
    }
    const idempotencyKey = meta.idempotencyKey ?? `qevt-${crypto.randomUUID()}`;
    const res = await this.repo.recordUsageAtomic({
      idempotencyKey,
      scopeKey: this.scopeKey,
      utcDate,
      provider: meta.provider ?? 'unknown',
      model: meta.model ?? 'default',
      agentId: meta.agentId ?? 'system',
      tokensUsed: tokens,
      defaultBudget: this.dailyTokenBudget,
    });
    this.currentUtcDate = res.snapshot.date;
    this.requestsCount = res.snapshot.requestsCount;
    this.tokensUsed = res.snapshot.tokensUsed;
    return res;
  }

  async getSnapshotAsync(utcDate = new Date().toISOString().slice(0, 10)): Promise<UsageSnapshot> {
    if (!this.repo) {
      this.rolloverIfNeeded(utcDate);
      return this.getSnapshot();
    }
    const snapshot = await this.repo.getDailySnapshot(utcDate, this.dailyTokenBudget);
    this.currentUtcDate = snapshot.date;
    this.requestsCount = snapshot.requestsCount;
    this.tokensUsed = snapshot.tokensUsed;
    return snapshot;
  }
}

/**
 * Deterministic zero-cost model adapter for Phase 1 & 2 development and CI tests.
 */
export class MockModelAdapter implements AIProviderAdapter {
  readonly name = 'mock' as const;

  constructor(private readonly quotaGuard: QuotaGuard) { }

  async generate(request: AIRequest): Promise<AIResponse> {
    const estimatedTokens = Math.max(32, Math.ceil(request.prompt.length / 4) + 24);

    if (!(await this.quotaGuard.canConsumeAsync(estimatedTokens))) {
      return {
        provider: 'mock',
        content:
          'Free-tier daily token quota exhausted. Task has been paused and persisted. No paid fallback will be triggered.',
        tokensUsed: 0,
        pausedForQuota: true,
      };
    }

    await this.quotaGuard.recordAsync(estimatedTokens, {
      idempotencyKey: request.idempotencyKey,
      provider: 'mock',
      model: 'mock',
      agentId: request.agentId,
    });

    return {
      provider: 'mock',
      content: `[JARVIS/Mock] Understood. Processed request for agent '${request.agentId}': "${request.prompt.slice(0, 120)}"`,
      tokensUsed: estimatedTokens,
      pausedForQuota: false,
    };
  }

  async generateStructured<T>(request: AIRequest): Promise<{ data: T | null; raw: AIResponse }> {
    const raw = await this.generate(request);
    return { data: null, raw };
  }

  async healthCheck(): Promise<{ ok: boolean; provider: string; detail?: string }> {
    return { ok: true, provider: 'mock', detail: 'Deterministic zero-cost mock adapter ready.' };
  }
}

export class ProviderError extends Error {
  constructor(
    public readonly details: {
      provider: string;
      model: string;
      errorCode: string;
      httpStatus: number;
      retryable: boolean;
      safeMessage: string;
    },
  ) {
    super(details.safeMessage);
    this.name = 'ProviderError';
  }
}

export interface GeminiConfig {
  apiKey: string;
  model: string;
  timeoutMs?: number;
}

/**
 * Optional Google Gemini Developer API adapter using server-side fetch.
 * Respects QuotaGuard, redacts sensitive data, and never falls back to paid inference.
 */
export class GeminiModelAdapter implements AIProviderAdapter {
  readonly name = 'gemini' as const;
  private readonly timeoutMs: number;

  constructor(
    private readonly config: GeminiConfig,
    private readonly quotaGuard: QuotaGuard,
  ) {
    if (!config.apiKey) {
      throw new Error('GEMINI_API_KEY is required for GeminiModelAdapter.');
    }
    if (!config.model) {
      throw new Error('GEMINI_MODEL is required for GeminiModelAdapter.');
    }
    this.timeoutMs = config.timeoutMs ?? 15_000;
  }

  async generate(request: AIRequest): Promise<AIResponse> {
    const estimatedTokens = Math.max(64, Math.ceil(request.prompt.length / 4) + 64);
    if (!(await this.quotaGuard.canConsumeAsync(estimatedTokens))) {
      return {
        provider: 'gemini',
        content: 'Free-tier daily token quota exhausted. Task paused; no paid fallback will be triggered.',
        tokensUsed: 0,
        pausedForQuota: true,
      };
    }

    const { redacted } = redactSensitiveContent(request.prompt);
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      this.config.model,
    )}:generateContent`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const onCallerAbort = () => controller.abort(request.signal?.reason);
    if (request.signal) {
      if (request.signal.aborted) {
        controller.abort(request.signal.reason);
      } else {
        request.signal.addEventListener('abort', onCallerAbort, { once: true });
      }
    }

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.config.apiKey,
        },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: redacted }] }],
          generationConfig: { maxOutputTokens: request.maxTokens ?? 512 },
        }),
      });

      if (res.status === 429) {
        return {
          provider: 'gemini',
          content: 'Gemini free-tier rate limit (HTTP 429) reached. Task paused.',
          tokensUsed: 0,
          pausedForQuota: true,
        };
      }

      const contentType = res.headers.get('content-type') ?? '';
      const rawText = await res.text();
      if (request.signal?.aborted) {
        throw new ProviderError({
          provider: 'gemini',
          model: this.config.model,
          errorCode: 'REQUEST_CANCELLED',
          httpStatus: 499,
          retryable: false,
          safeMessage: 'Caller aborted Gemini request.',
        });
      }
      if (!contentType.includes('application/json')) {
        throw new ProviderError({
          provider: 'gemini',
          model: this.config.model,
          errorCode: 'UPSTREAM_NON_JSON',
          httpStatus: res.status || 502,
          retryable: res.status >= 500,
          safeMessage: `Gemini returned non-JSON response (HTTP ${res.status}).`,
        });
      }

      let data: GeminiRawResponse;
      try {
        data = JSON.parse(rawText) as GeminiRawResponse;
      } catch {
        throw new ProviderError({
          provider: 'gemini',
          model: this.config.model,
          errorCode: 'INVALID_JSON',
          httpStatus: res.status || 502,
          retryable: false,
          safeMessage: 'Gemini returned invalid JSON.',
        });
      }

      if (!res.ok) {
        throw new ProviderError({
          provider: 'gemini',
          model: this.config.model,
          errorCode: data.error?.status ?? `HTTP_${res.status}`,
          httpStatus: res.status,
          retryable: res.status >= 500,
          safeMessage: data.error?.message ?? `Gemini API error: HTTP ${res.status}`,
        });
      }

      const parsed = parseGeminiResponse(data, this.config.model);
      if (parsed.functionCalls.length > 0 && !parsed.text.trim() && !request.allowToolCalls) {
        throw new ProviderError({
          provider: 'gemini',
          model: this.config.model,
          errorCode: 'MODEL_TOOL_CALL_UNSUPPORTED',
          httpStatus: 422,
          retryable: false,
          safeMessage: `Model returned ${parsed.functionCalls.length} functionCall(s), but tool execution is not enabled for this request.`,
        });
      }

      const tokensUsed = parsed.usageMetadata?.totalTokenCount ?? estimatedTokens;
      await this.quotaGuard.recordAsync(tokensUsed, {
        idempotencyKey: request.idempotencyKey ?? (parsed.responseId ? `gemini:${parsed.responseId}` : undefined),
        provider: 'gemini',
        model: this.config.model,
        agentId: request.agentId,
      });

      return {
        provider: 'gemini',
        model: this.config.model,
        content: parsed.text,
        tokensUsed,
        pausedForQuota: false,
        responseId: parsed.responseId,
        modelVersion: parsed.modelVersion,
        finishReason: parsed.finishReason,
        completionStatus: parsed.completionStatus,
        usageMetadata: parsed.usageMetadata,
        functionCalls: parsed.functionCalls.length > 0 ? parsed.functionCalls : undefined,
      };
    } catch (err) {
      if (err instanceof ProviderError || err instanceof QuotaPersistenceError) {
        throw err;
      }
      if (request.signal?.aborted) {
        throw new ProviderError({
          provider: 'gemini',
          model: this.config.model,
          errorCode: 'REQUEST_CANCELLED',
          httpStatus: 499,
          retryable: false,
          safeMessage: 'Caller aborted Gemini request.',
        });
      }
      if ((err as { name?: string })?.name === 'AbortError') {
        throw new ProviderError({
          provider: 'gemini',
          model: this.config.model,
          errorCode: 'PROVIDER_TIMEOUT',
          httpStatus: 504,
          retryable: true,
          safeMessage: `Gemini request timed out after ${this.timeoutMs}ms.`,
        });
      }
      throw new ProviderError({
        provider: 'gemini',
        model: this.config.model,
        errorCode: 'NETWORK_ERROR',
        httpStatus: 502,
        retryable: true,
        safeMessage: 'Gemini upstream network request failed.',
      });
    } finally {
      clearTimeout(timer);
      request.signal?.removeEventListener('abort', onCallerAbort);
    }
  }

  async generateStructured<T>(request: AIRequest): Promise<{ data: T | null; raw: AIResponse }> {
    const raw = await this.generate(request);
    if (raw.pausedForQuota) {
      return { data: null, raw };
    }
    try {
      const parsed = JSON.parse(raw.content) as T;
      return { data: parsed, raw };
    } catch {
      return { data: null, raw };
    }
  }

  async healthCheck(): Promise<{ ok: boolean; provider: string; detail?: string }> {
    return {
      ok: Boolean(this.config.apiKey && this.config.model),
      provider: 'gemini',
      detail: `Configured model: ${this.config.model}`,
    };
  }
}

export interface GeminiRawPart {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: {
    name?: string;
    args?: Record<string, unknown>;
  };
  [key: string]: unknown;
}

export interface GeminiRawResponse {
  error?: { status?: string; message?: string };
  responseId?: string;
  modelVersion?: string;
  promptFeedback?: {
    blockReason?: string;
  };
  candidates?: Array<{
    content?: {
      parts?: GeminiRawPart[];
    };
    finishReason?: string;
    finishMessage?: string;
    safetyRatings?: unknown[];
  }>;
  usageMetadata?: GeminiUsageMetadata;
}

export interface ParsedGeminiResponse {
  text: string;
  functionCalls: GeminiFunctionCall[];
  finishReason?: string;
  completionStatus: GeminiCompletionStatus;
  responseId?: string;
  modelVersion?: string;
  usageMetadata?: GeminiUsageMetadata;
  partTypes: string[];
}

const BLOCK_FINISH_REASONS = new Set<GeminiCompletionStatus>([
  'SAFETY',
  'RECITATION',
  'BLOCKLIST',
  'PROHIBITED_CONTENT',
  'UNEXPECTED_TOOL_CALL',
  'MALFORMED_FUNCTION_CALL',
]);

/**
 * Extracts user-facing multipart text, function calls, and completion diagnostics
 * from a Gemini generateContent JSON payload while excluding thought parts.
 */
export function parseGeminiResponse(data: GeminiRawResponse, model: string): ParsedGeminiResponse {
  if (!data || typeof data !== 'object') {
    throw new ProviderError({
      provider: 'gemini',
      model,
      errorCode: 'UNKNOWN_COMPLETION',
      httpStatus: 502,
      retryable: false,
      safeMessage: 'Malformed Gemini API response: expected JSON object.',
    });
  }

  const blockReason = data.promptFeedback?.blockReason;
  const candidates = Array.isArray(data.candidates) ? data.candidates : [];

  if (candidates.length === 0) {
    if (blockReason) {
      throw new ProviderError({
        provider: 'gemini',
        model,
        errorCode: 'PROMPT_BLOCKED',
        httpStatus: 422,
        retryable: false,
        safeMessage: `Gemini blocked the prompt (blockReason: ${blockReason}).`,
      });
    }
    throw new ProviderError({
      provider: 'gemini',
      model,
      errorCode: 'EMPTY_USER_VISIBLE_TEXT',
      httpStatus: 502,
      retryable: false,
      safeMessage: 'Gemini returned no candidates.',
    });
  }

  const candidate = candidates[0];
  const finishReason = candidate?.finishReason;
  const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];

  const textParts: string[] = [];
  const functionCalls: GeminiFunctionCall[] = [];
  const partTypes: string[] = [];

  for (const part of parts) {
    if (!part || typeof part !== 'object') continue;

    if (part.thought === true) {
      partTypes.push('thought');
      continue;
    }

    if (part.functionCall && typeof part.functionCall.name === 'string' && part.functionCall.name.trim()) {
      partTypes.push('functionCall');
      functionCalls.push({
        name: part.functionCall.name,
        args: part.functionCall.args,
        thoughtSignature: typeof part.thoughtSignature === 'string' ? part.thoughtSignature : undefined,
      });
      continue;
    }

    if (typeof part.text === 'string') {
      partTypes.push('text');
      if (part.text.length > 0) {
        textParts.push(part.text);
      }
      continue;
    }

    partTypes.push('non-text');
  }

  const text = textParts.join('');
  const hasText = text.trim().length > 0;

  if (finishReason && BLOCK_FINISH_REASONS.has(finishReason as GeminiCompletionStatus)) {
    throw new ProviderError({
      provider: 'gemini',
      model,
      errorCode: finishReason,
      httpStatus: 422,
      retryable: false,
      safeMessage: `Gemini stopped generation with finishReason: ${finishReason}.`,
    });
  }

  if (finishReason === 'MAX_TOKENS') {
    if (!hasText && functionCalls.length === 0) {
      throw new ProviderError({
        provider: 'gemini',
        model,
        errorCode: 'MAX_TOKENS',
        httpStatus: 422,
        retryable: false,
        safeMessage: 'Gemini reached MAX_TOKENS without producing user-visible text.',
      });
    }
    return {
      text,
      functionCalls,
      finishReason,
      completionStatus: 'PARTIAL_MAX_TOKENS',
      responseId: data.responseId,
      modelVersion: data.modelVersion,
      usageMetadata: data.usageMetadata,
      partTypes,
    };
  }

  if (!hasText && functionCalls.length > 0) {
    return {
      text,
      functionCalls,
      finishReason,
      completionStatus: 'FUNCTION_CALL',
      responseId: data.responseId,
      modelVersion: data.modelVersion,
      usageMetadata: data.usageMetadata,
      partTypes,
    };
  }

  if (!hasText) {
    throw new ProviderError({
      provider: 'gemini',
      model,
      errorCode: finishReason ? 'UNKNOWN_COMPLETION' : 'EMPTY_USER_VISIBLE_TEXT',
      httpStatus: 502,
      retryable: false,
      safeMessage: finishReason
        ? `Gemini returned no user-visible text (finishReason: ${finishReason}).`
        : 'Gemini returned no user-visible text.',
    });
  }

  return {
    text,
    functionCalls,
    finishReason,
    completionStatus: 'COMPLETE',
    responseId: data.responseId,
    modelVersion: data.modelVersion,
    usageMetadata: data.usageMetadata,
    partTypes,
  };
}

/**
 * Deterministic scripted adapter for local/integration testing of multi-turn ReAct tool loops.
 */
export class ScriptedModelAdapter implements AIProviderAdapter {
  readonly name = 'mock' as const;
  private turn = 0;

  constructor(
    private readonly handler: (turn: number, request: AIRequest) => AIResponse | Promise<AIResponse>,
  ) {}

  getProviderName(): 'mock' {
    return 'mock';
  }

  async healthCheck() {
    return { ok: true, provider: 'mock' as const, detail: 'Scripted adapter ready.' };
  }

  async generate(request: AIRequest): Promise<AIResponse> {
    const currentTurn = this.turn++;
    return this.handler(currentTurn, request);
  }

  async generateStructured<T>(request: AIRequest): Promise<{ data: T | null; raw: AIResponse }> {
    const raw = await this.generate(request);
    try {
      return { data: JSON.parse(raw.content) as T, raw };
    } catch {
      return { data: null, raw };
    }
  }
}
