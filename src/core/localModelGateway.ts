/**
 * Local Model Gateway for AEGIS Adaptive Core (Milestone A2)
 * Decouples local inference runtimes (Ollama, mock, and future llama.cpp)
 * Normalizes tool declarations, outputs, structured responses, and latency telemetry.
 */

import type { AIProviderAdapter } from './aiAdapter';
import type { AIRequest, AIResponse, GeminiFunctionCall } from './types';

export interface LocalGatewayRequest extends AIRequest {
  model: string;
  stream?: boolean;
  think?: boolean;
  timeoutMs?: number;
  jsonSchema?: Record<string, unknown>;
  temperature?: number;
}

export interface LocalGatewayResponse extends AIResponse {
  latencyMs: number;
  modelLoadTimeMs?: number;
  generationTimeMs?: number;
  promptTokens?: number;
  completionTokens?: number;
  tokensPerSecond?: number;
}

export interface LocalModelProviderAdapter extends AIProviderAdapter {
  listInstalledModels(): Promise<string[]>;
  isModelInstalled(modelId: string): Promise<boolean>;
}

export class OllamaLocalModelAdapter implements LocalModelProviderAdapter {
  readonly name = 'mock' as const; // Satisfies AEGIS provider discriminator

  constructor(
    private readonly endpoint: string = 'http://127.0.0.1:11434',
    private readonly bearerToken?: string,
    private readonly defaultTimeoutMs: number = 8000
  ) {}

  public async healthCheck(): Promise<{ ok: boolean; provider: 'mock'; latencyMs: number; error?: string }> {
    const start = Date.now();
    try {
      const url = `${this.endpoint.replace(/\/$/, '')}/api/version`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2000);

      const res = await fetch(url, {
        headers: this.bearerToken ? { Authorization: `Bearer ${this.bearerToken}` } : {},
        signal: controller.signal,
      });
      clearTimeout(timer);
      const latencyMs = Date.now() - start;
      return { ok: res.ok, provider: 'mock', latencyMs };
    } catch (err) {
      return { ok: false, provider: 'mock', latencyMs: Date.now() - start, error: (err as Error).message };
    }
  }

  public async listInstalledModels(): Promise<string[]> {
    try {
      const url = `${this.endpoint.replace(/\/$/, '')}/api/tags`;
      const res = await fetch(url, {
        headers: this.bearerToken ? { Authorization: `Bearer ${this.bearerToken}` } : {},
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { models?: Array<{ name: string }> };
      return data.models?.map((m) => m.name) || [];
    } catch {
      return [];
    }
  }

  public async isModelInstalled(modelId: string): Promise<boolean> {
    const models = await this.listInstalledModels();
    return models.some((m) => m === modelId || m.startsWith(`${modelId}:`));
  }

  public async generate(request: LocalGatewayRequest): Promise<LocalGatewayResponse> {
    const start = Date.now();
    const timeoutMs = request.timeoutMs ?? this.defaultTimeoutMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    // Format tools for Ollama API
    const tools = request.toolDeclarations?.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }));

    const payload: Record<string, unknown> = {
      model: request.model,
      messages: [{ role: 'user', content: request.prompt }],
      stream: false,
      options: {
        temperature: request.temperature ?? 0.1,
      },
    };

    if (tools && tools.length > 0) {
      payload.tools = tools;
    }

    if (request.jsonSchema) {
      payload.format = request.jsonSchema;
    }

    if (request.think !== undefined) {
      payload.think = request.think;
    }

    try {
      const url = `${this.endpoint.replace(/\/$/, '')}/api/chat`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.bearerToken ? { Authorization: `Bearer ${this.bearerToken}` } : {}),
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!res.ok) {
        throw new Error(`Ollama HTTP Error: ${res.status}`);
      }

      const data = (await res.json()) as {
        message?: {
          content?: string;
          tool_calls?: Array<{
            function: {
              name: string;
              arguments: Record<string, unknown> | string;
            };
          }>;
        };
        prompt_eval_count?: number;
        eval_count?: number;
        total_duration?: number;
        load_duration?: number;
      };

      const latencyMs = Date.now() - start;
      const content = data.message?.content || '';

      // Normalize tool calls
      const functionCalls: GeminiFunctionCall[] = [];
      if (data.message?.tool_calls) {
        for (const tc of data.message.tool_calls) {
          let parsedArgs: Record<string, unknown> = {};
          if (typeof tc.function.arguments === 'string') {
            try {
              parsedArgs = JSON.parse(tc.function.arguments);
            } catch {
              parsedArgs = { raw: tc.function.arguments };
            }
          } else if (typeof tc.function.arguments === 'object' && tc.function.arguments !== null) {
            parsedArgs = tc.function.arguments;
          }

          functionCalls.push({
            name: tc.function.name,
            args: parsedArgs,
          });
        }
      }

      const evalDurationNs = (data as any).eval_duration as number | undefined;
      const tokensPerSecond =
        data.eval_count && evalDurationNs && evalDurationNs > 0
          ? Number(((data.eval_count / evalDurationNs) * 1e9).toFixed(2))
          : undefined;

      return {
        provider: 'mock',
        content,
        functionCalls,
        tokensUsed: (data.prompt_eval_count || 0) + (data.eval_count || 0),
        pausedForQuota: false,
        latencyMs,
        promptTokens: data.prompt_eval_count,
        completionTokens: data.eval_count,
        tokensPerSecond,
        generationTimeMs: data.total_duration ? Math.round(data.total_duration / 1e6) : undefined,
        modelLoadTimeMs: data.load_duration ? Math.round(data.load_duration / 1e6) : undefined,
      };
    } catch (err) {
      clearTimeout(timer);
      const latencyMs = Date.now() - start;
      const isTimeout = (err as Error).name === 'AbortError';

      return {
        provider: 'mock',
        content: isTimeout
          ? 'Local inference timeout; aborted cleanly.'
          : `Local model error: ${(err as Error).message}`,
        functionCalls: [],
        tokensUsed: 0,
        pausedForQuota: false,
        latencyMs,
      };
    }
  }

  public async generateStructured<T>(request: LocalGatewayRequest): Promise<{ data: T | null; raw: LocalGatewayResponse }> {
    const raw = await this.generate(request);
    if (!raw.content) return { data: null, raw };
    try {
      const data = JSON.parse(raw.content) as T;
      return { data, raw };
    } catch {
      return { data: null, raw };
    }
  }
}
