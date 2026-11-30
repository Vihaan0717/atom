import type { AIProviderAdapter } from './aiAdapter';
import type { AIRequest, AIResponse } from './types';

export interface LocalModelConfig {
  endpoint: string; // e.g., 'http://127.0.0.1:11434' (Ollama) or 'http://127.0.0.1:8080' (llama.cpp)
  token?: string;
  model: string;
  timeoutMs?: number;
  maxTokens?: number;
  temperature?: number;
}

export interface LocalModelHealth {
  ok: boolean;
  endpoint: string;
  loadedModel?: string;
  latencyMs: number;
  error?: string;
}

export class LocalModelAdapter implements AIProviderAdapter {
  readonly name = 'mock' as const; // Matches internal AIProviderAdapter discriminator

  constructor(private readonly config: LocalModelConfig) {}

  async healthCheck(): Promise<{ ok: boolean; provider: 'mock'; latencyMs: number; error?: string }> {
    const start = Date.now();
    try {
      const url = `${this.config.endpoint.replace(/\/$/, '')}/health`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2000);
      const res = await fetch(url, {
        headers: this.config.token ? { Authorization: `Bearer ${this.config.token}` } : {},
        signal: controller.signal,
      });
      clearTimeout(timer);
      const latencyMs = Date.now() - start;
      return { ok: res.ok, provider: 'mock', latencyMs };
    } catch (err) {
      return { ok: false, provider: 'mock', latencyMs: Date.now() - start, error: (err as Error).message };
    }
  }

  async generate(request: AIRequest): Promise<AIResponse> {
    const timeoutMs = this.config.timeoutMs ?? 5000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const payload = {
      model: this.config.model,
      prompt: request.prompt,
      tools: request.toolDeclarations,
      max_tokens: this.config.maxTokens ?? 1024,
      temperature: this.config.temperature ?? 0.1,
    };

    try {
      const url = `${this.config.endpoint.replace(/\/$/, '')}/v1/chat/completions`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.config.token ? { Authorization: `Bearer ${this.config.token}` } : {}),
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!res.ok) {
        throw new Error(`Local model HTTP error: ${res.status}`);
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string; tool_calls?: unknown[] } }>;
        usage?: { total_tokens?: number };
      };

      const choice = data.choices?.[0]?.message;
      const content = choice?.content ?? '';
      const functionCalls = (choice?.tool_calls as never[]) ?? [];

      return {
        provider: 'mock',
        content,
        functionCalls,
        tokensUsed: data.usage?.total_tokens ?? 20,
        pausedForQuota: false,
      };
    } catch (err) {
      clearTimeout(timer);
      const isTimeout = (err as Error).name === 'AbortError';
      return {
        provider: 'mock',
        content: isTimeout
          ? 'Local inference timed out; task boundary reached.'
          : `Local model error: ${(err as Error).message}`,
        tokensUsed: 0,
        pausedForQuota: false,
      };
    }
  }

  async generateStructured<T>(request: AIRequest): Promise<{ data: T | null; raw: AIResponse }> {
    const raw = await this.generate(request);
    let data: T | null = null;
    try {
      data = JSON.parse(raw.content) as T;
    } catch {
      data = null;
    }
    return { data, raw };
  }
}
