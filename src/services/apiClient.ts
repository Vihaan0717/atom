export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiClientConfig {
  baseUrl?: string;
  timeoutMs?: number;
  devUser?: string;
  fetchImpl?: typeof fetch;
}

export class ApiClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly devUser: string;
  private readonly fetchImpl: typeof fetch;

  constructor(config: ApiClientConfig = {}) {
    this.baseUrl = (config.baseUrl ?? '').replace(/\/$/, '');
    this.timeoutMs = config.timeoutMs ?? 15_000;
    this.devUser = config.devUser ?? 'local-owner';
    this.fetchImpl = config.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const correlationId = `req-${crypto.randomUUID()}`;

    try {
      const headers: Record<string, string> = {
        'x-aegis-correlation-id': correlationId,
        'x-aegis-dev-user': this.devUser,
      };
      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }

      const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const text = await res.text();
      let parsed: unknown = {};
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          throw new ApiError(res.status, 'Invalid JSON response from AEGIS Worker.');
        }
      }

      if (!res.ok) {
        const msg = (parsed as { error?: string })?.error ?? `HTTP ${res.status}`;
        throw new ApiError(res.status, msg);
      }

      return parsed as T;
    } finally {
      clearTimeout(timer);
    }
  }

  get<T>(path: string): Promise<T> {
    return this.request<T>('GET', path);
  }

  post<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>('POST', path, body);
  }

  delete<T>(path: string): Promise<T> {
    return this.request<T>('DELETE', path);
  }
}
