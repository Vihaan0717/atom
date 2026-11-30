/**
 * AEGIS Local Model Sidecar (Node.js Loopback Process)
 * Binds strictly to 127.0.0.1. Requires Bearer Token Authentication.
 * Exposes narrow, validated API: /health, /models, /capabilities, /chat, /cancel, /metrics.
 * Rejects 0.0.0.0 binding, non-loopback clients, arbitrary proxying, and excessive concurrency.
 */

import http from 'http';
import { ModelCapabilityRegistry } from '../core/modelCapabilityRegistry';

export interface SidecarConfig {
  port: number;
  host: '127.0.0.1';
  authToken: string;
  ollamaEndpoint: string;
}

export interface SidecarMetrics {
  totalRequests: number;
  totalTokensGenerated: number;
  averageLatencyMs: number;
  activeGenerations: number;
  errorsCount: number;
}

export class LocalModelSidecar {
  private server: http.Server | null = null;
  private registry = new ModelCapabilityRegistry();
  private activeAbortControllers = new Map<string, AbortController>();
  private metrics: SidecarMetrics = {
    totalRequests: 0,
    totalTokensGenerated: 0,
    averageLatencyMs: 0,
    activeGenerations: 0,
    errorsCount: 0,
  };

  constructor(private readonly config: SidecarConfig) {
    if (config.host !== '127.0.0.1') {
      throw new Error(`Security Violation: Local sidecar must bind strictly to 127.0.0.1. Received: ${config.host}`);
    }
  }

  public async start(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => this.handleRequest(req, res));

      this.server.on('error', (err) => {
        reject(err);
      });

      this.server.listen(this.config.port, this.config.host, () => {
        resolve();
      });
    });
  }

  public async stop(): Promise<void> {
    // Abort active generations
    for (const controller of this.activeAbortControllers.values()) {
      controller.abort();
    }
    this.activeAbortControllers.clear();

    return new Promise((resolve) => {
      if (this.server) {
        this.server.close(() => resolve());
      } else {
        resolve();
      }
    });
  }

  public getMetrics(): SidecarMetrics {
    return { ...this.metrics };
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    this.metrics.totalRequests++;

    // Security: Check remote address is loopback
    const remote = req.socket.remoteAddress;
    if (remote !== '127.0.0.1' && remote !== '::1' && remote !== '::ffff:127.0.0.1') {
      this.metrics.errorsCount++;
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Access denied: loopback client required.' }));
      return;
    }

    const url = new URL(req.url || '/', `http://${this.config.host}:${this.config.port}`);
    const pathname = url.pathname;

    // Public health check without token
    if (pathname === '/health' && req.method === 'GET') {
      let upstreamOk = false;
      try {
        const check = await fetch(`${this.config.ollamaEndpoint}/api/version`, {
          signal: AbortSignal.timeout(1500),
        });
        upstreamOk = check.ok;
      } catch {
        upstreamOk = false;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ok',
          sidecar: 'healthy',
          upstreamOllama: upstreamOk ? 'connected' : 'unreachable',
          timestamp: new Date().toISOString(),
        })
      );
      return;
    }

    // Require Bearer Token on all other endpoints
    const authHeader = req.headers['authorization'];
    if (!authHeader || authHeader !== `Bearer ${this.config.authToken}`) {
      this.metrics.errorsCount++;
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized: valid sidecar Bearer token required.' }));
      return;
    }

    if (pathname === '/models' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ models: this.registry.listModels() }));
      return;
    }

    if (pathname === '/capabilities' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ hostProfile: this.registry.getHostProfile() }));
      return;
    }

    if (pathname === '/metrics' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ metrics: this.getMetrics() }));
      return;
    }

    if (pathname === '/cancel' && req.method === 'POST') {
      const body = await this.readJsonBody<{ requestId: string }>(req);
      if (body?.requestId && this.activeAbortControllers.has(body.requestId)) {
        this.activeAbortControllers.get(body.requestId)!.abort();
        this.activeAbortControllers.delete(body.requestId);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ cancelled: true, requestId: body.requestId }));
      } else {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Active request not found.' }));
      }
      return;
    }

    if (pathname === '/chat' && req.method === 'POST') {
      // Concurrency lock (single generation max)
      if (this.metrics.activeGenerations >= 1) {
        this.metrics.errorsCount++;
        res.writeHead(429, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Sidecar busy: concurrency limit reached (max 1 generation).' }));
        return;
      }

      const body = await this.readJsonBody<{
        model: string;
        messages: Array<{ role: string; content: string }>;
        tools?: unknown[];
        requestId?: string;
      }>(req);

      if (!body || !body.model || !body.messages) {
        this.metrics.errorsCount++;
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid request body: model and messages required.' }));
        return;
      }

      const requestId = body.requestId || `req_${Date.now()}`;
      const abortController = new AbortController();
      this.activeAbortControllers.set(requestId, abortController);
      this.metrics.activeGenerations++;

      const start = Date.now();
      try {
        const ollamaRes = await fetch(`${this.config.ollamaEndpoint}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: body.model,
            messages: body.messages,
            tools: body.tools,
            stream: false,
          }),
          signal: abortController.signal,
        });

        const data = await ollamaRes.json();
        const latency = Date.now() - start;
        this.metrics.totalTokensGenerated += ((data as any)?.eval_count || 10);
        this.metrics.averageLatencyMs = Math.round((this.metrics.averageLatencyMs + latency) / 2);

        res.writeHead(ollamaRes.status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(data));
      } catch (err) {
        this.metrics.errorsCount++;
        const isAbort = (err as Error).name === 'AbortError';
        res.writeHead(isAbort ? 499 : 502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: isAbort ? 'Request cancelled' : (err as Error).message }));
      } finally {
        this.activeAbortControllers.delete(requestId);
        this.metrics.activeGenerations = Math.max(0, this.metrics.activeGenerations - 1);
      }
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Endpoint not found.' }));
  }

  private async readJsonBody<T>(req: http.IncomingMessage): Promise<T | null> {
    return new Promise((resolve) => {
      let data = '';
      req.on('data', (chunk) => {
        data += chunk;
        if (data.length > 512 * 1024) {
          // 512KB cap
          req.destroy();
          resolve(null);
        }
      });
      req.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch {
          resolve(null);
        }
      });
    });
  }
}
