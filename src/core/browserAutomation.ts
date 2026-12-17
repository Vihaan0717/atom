import { redactSensitiveContent } from './aiAdapter';
import { computeSha256Hex } from './jarvisSkillRouter';
import { ObservationChangeGate, type ChangeGateResult } from './observationChangeGate';
import { ExecutionKillSwitch } from './executionKillSwitch';

export interface BrowserSession {
  id: string;
  targetUrl: string;
  pageTitle: string;
  status: 'idle' | 'active' | 'closed';
  actionLogs: string[];
  consoleErrors: string[];
  viewport?: ViewportProfile;
  snapshotId?: string;
}

export type ViewportProfile = 'desktop' | 'tablet' | 'mobile';

export const VIEWPORT_DIMENSIONS: Record<ViewportProfile, { width: number; height: number }> = {
  desktop: { width: 1280, height: 800 },
  tablet: { width: 768, height: 1024 },
  mobile: { width: 390, height: 844 },
};

export interface BrowserObservation {
  sessionId: string;
  provider: 'mock' | 'playwright-bridge';
  url: string;
  title: string;
  viewport: ViewportProfile;
  snapshotId: string;
  ariaSummary: string;
  consoleErrors: string[];
  networkErrors: Array<{ url: string; status: number; method: string }>;
  horizontalOverflow: boolean;
  capturedAt: string;
  redacted: boolean;
  changeGate?: ChangeGateResult;
}

export interface BrowserScreenshotResult {
  sessionId: string;
  provider: 'mock' | 'playwright-bridge';
  artifactKey: string;
  mimeType: 'image/png';
  byteSize: number;
  sha256: string;
  viewport: ViewportProfile;
  fullPage: boolean;
  capturedAt: string;
}

export interface BrowserProviderHealth {
  ok: boolean;
  provider: 'mock' | 'playwright-bridge';
  available: boolean;
  detail: string;
  allowedOrigins: string[];
}

export interface BrowserAutomationAdapter {
  readonly mode: 'mock' | 'playwright';
  createSession(targetUrl: string): Promise<BrowserSession>;
  performAction(sessionId: string, action: string): Promise<BrowserSession>;
}

export interface BrowserAutomationPort extends BrowserAutomationAdapter {
  healthCheck(): Promise<BrowserProviderHealth>;
  open(targetUrl: string, viewport?: ViewportProfile): Promise<BrowserSession>;
  snapshot(sessionId: string): Promise<BrowserObservation>;
  screenshot(sessionId: string, fullPage?: boolean): Promise<BrowserScreenshotResult>;
  inspectConsole(sessionId: string): Promise<string[]>;
  inspectNetwork(sessionId: string): Promise<Array<{ url: string; status: number; method: string }>>;
  click(sessionId: string, locator: string): Promise<BrowserObservation>;
  fill(sessionId: string, locator: string, value: string): Promise<BrowserObservation>;
  resizeViewport(sessionId: string, viewport: ViewportProfile): Promise<BrowserObservation>;
  close(sessionId: string): Promise<void>;
}

const DEFAULT_ALLOWED_ORIGINS = new Set([
  'http://localhost:5173',
  'http://localhost:4174',
  'http://127.0.0.1:8787',
  'https://github.com',
  'https://example.com',
]);

const ALLOWED_DOMAINS = new Set(['localhost', '127.0.0.1', 'example.com', 'github.com']);

const PRIVATE_OR_METADATA_IP = /^(10\.|127\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|0\.0\.0\.0|::1|fc00:|fe80:)/i;

export function validateBrowserTargetUrl(
  rawUrl: string,
  allowedOrigins: Set<string> = DEFAULT_ALLOWED_ORIGINS,
): { ok: true; url: URL } | { ok: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: 'Malformed URL.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: `Disallowed URL scheme '${parsed.protocol}'.` };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'Credentials in URL are forbidden.' };
  }
  if (!allowedOrigins.has(parsed.origin) && !ALLOWED_DOMAINS.has(parsed.hostname)) {
    if (PRIVATE_OR_METADATA_IP.test(parsed.hostname)) {
      return { ok: false, reason: `Blocked private/metadata IP '${parsed.hostname}'.` };
    }
    return { ok: false, reason: `Origin '${parsed.origin}' is not in the approved browser allowlist.` };
  }
  return { ok: true, url: parsed };
}

export class MockBrowserAutomationAdapter implements BrowserAutomationPort {
  readonly mode = 'mock' as const;
  private sessions = new Map<string, BrowserSession>();

  constructor(
    private readonly allowedOrigins: Set<string> = DEFAULT_ALLOWED_ORIGINS,
    private readonly killSwitch?: ExecutionKillSwitch,
    private readonly changeGate?: ObservationChangeGate
  ) {}

  private assertNotKilled(): void {
    if (this.killSwitch?.stopped) {
      throw new Error(`Browser execution aborted by kill switch: ${this.killSwitch.reason ?? 'stopped'}`);
    }
  }

  async healthCheck(): Promise<BrowserProviderHealth> {
    return {
      ok: true,
      provider: 'mock',
      available: true,
      detail: 'Deterministic mock browser adapter ready (not real Chromium evidence).',
      allowedOrigins: Array.from(this.allowedOrigins),
    };
  }

  async createSession(targetUrl: string): Promise<BrowserSession> {
    return this.open(targetUrl, 'desktop');
  }

  async open(targetUrl: string, viewport: ViewportProfile = 'desktop'): Promise<BrowserSession> {
    this.assertNotKilled();
    const check = validateBrowserTargetUrl(targetUrl, this.allowedOrigins);
    if (!check.ok) {
      throw new Error(check.reason);
    }
    const session: BrowserSession = {
      id: `brw-${crypto.randomUUID()}`,
      targetUrl: check.url.toString(),
      pageTitle: `Mock Page (${check.url.hostname})`,
      status: 'active',
      actionLogs: [`Navigated to ${check.url.toString()}`],
      consoleErrors: [],
      viewport,
      snapshotId: `snap-${crypto.randomUUID()}`,
    };
    this.sessions.set(session.id, session);
    return session;
  }

  async performAction(sessionId: string, action: string): Promise<BrowserSession> {
    this.assertNotKilled();
    const s = this.sessions.get(sessionId);
    if (!s || s.status === 'closed') throw new Error('Browser session not found or closed.');
    s.actionLogs.push(action);
    s.snapshotId = `snap-${crypto.randomUUID()}`;
    return s;
  }

  async snapshot(sessionId: string): Promise<BrowserObservation> {
    this.assertNotKilled();
    const s = this.sessions.get(sessionId);
    if (!s || s.status === 'closed') throw new Error('Browser session not found or closed.');
    s.snapshotId = `snap-${crypto.randomUUID()}`;
    const rawAria = `banner "Primary Nav" | main > heading "${s.pageTitle}" | actions: ${s.actionLogs.length}`;
    const ariaSummary = redactSensitiveContent(rawAria).redacted;
    const gateResult = this.changeGate?.checkText(ariaSummary, Date.now());
    return {
      sessionId: s.id,
      provider: 'mock',
      url: s.targetUrl,
      title: s.pageTitle,
      viewport: s.viewport ?? 'desktop',
      snapshotId: s.snapshotId,
      ariaSummary,
      consoleErrors: [...s.consoleErrors],
      networkErrors: [],
      horizontalOverflow: false,
      capturedAt: new Date().toISOString(),
      redacted: true,
      ...(gateResult ? { changeGate: gateResult } : {}),
    };
  }

  async screenshot(sessionId: string, fullPage = false): Promise<BrowserScreenshotResult> {
    this.assertNotKilled();
    const s = this.sessions.get(sessionId);
    if (!s || s.status === 'closed') throw new Error('Browser session not found or closed.');
    const syntheticPayload = `mock-png:${s.id}:${s.viewport ?? 'desktop'}:${fullPage}`;
    const sha256 = await computeSha256Hex(syntheticPayload);
    return {
      sessionId: s.id,
      provider: 'mock',
      artifactKey: `browser/${s.id}/${sha256.slice(0, 16)}.png`,
      mimeType: 'image/png',
      byteSize: syntheticPayload.length,
      sha256,
      viewport: s.viewport ?? 'desktop',
      fullPage,
      capturedAt: new Date().toISOString(),
    };
  }

  async inspectConsole(sessionId: string): Promise<string[]> {
    const s = this.sessions.get(sessionId);
    if (!s || s.status === 'closed') throw new Error('Browser session not found or closed.');
    return s.consoleErrors.map((e) => redactSensitiveContent(e).redacted);
  }

  async inspectNetwork(sessionId: string): Promise<Array<{ url: string; status: number; method: string }>> {
    const s = this.sessions.get(sessionId);
    if (!s || s.status === 'closed') throw new Error('Browser session not found or closed.');
    return [];
  }

  async click(sessionId: string, locator: string): Promise<BrowserObservation> {
    await this.performAction(sessionId, `click:${locator}`);
    return this.snapshot(sessionId);
  }

  async fill(sessionId: string, locator: string, value: string): Promise<BrowserObservation> {
    await this.performAction(sessionId, `fill:${locator}=${redactSensitiveContent(value).redacted}`);
    return this.snapshot(sessionId);
  }

  async resizeViewport(sessionId: string, viewport: ViewportProfile): Promise<BrowserObservation> {
    const s = this.sessions.get(sessionId);
    if (!s || s.status === 'closed') throw new Error('Browser session not found or closed.');
    s.viewport = viewport;
    return this.snapshot(sessionId);
  }

  async close(sessionId: string): Promise<void> {
    const s = this.sessions.get(sessionId);
    if (s) s.status = 'closed';
  }

  listSessions(): BrowserSession[] {
    return Array.from(this.sessions.values());
  }
}

/**
 * Optional loopback-authenticated HTTP bridge to a separate local Node Playwright runner.
 * Reports unavailable cleanly when no bridge process is running.
 */
export class LocalPlaywrightBridgeAdapter implements BrowserAutomationPort {
  readonly mode = 'playwright' as const;

  constructor(
    private readonly bridgeUrl = 'http://127.0.0.1:9333',
    private readonly bridgeToken?: string,
    private readonly allowedOrigins: Set<string> = DEFAULT_ALLOWED_ORIGINS,
  ) {}

  async healthCheck(): Promise<BrowserProviderHealth> {
    if (!this.bridgeToken) {
      return {
        ok: false,
        provider: 'playwright-bridge',
        available: false,
        detail: 'Local Playwright bridge token not configured; bridge disabled.',
        allowedOrigins: Array.from(this.allowedOrigins),
      };
    }
    try {
      const res = await fetch(`${this.bridgeUrl}/health`, {
        headers: { Authorization: `Bearer ${this.bridgeToken}` },
      });
      return {
        ok: res.ok,
        provider: 'playwright-bridge',
        available: res.ok,
        detail: res.ok ? 'Playwright bridge reachable.' : `Bridge returned HTTP ${res.status}.`,
        allowedOrigins: Array.from(this.allowedOrigins),
      };
    } catch {
      return {
        ok: false,
        provider: 'playwright-bridge',
        available: false,
        detail: 'Local Playwright bridge process is not running.',
        allowedOrigins: Array.from(this.allowedOrigins),
      };
    }
  }

  private async callBridge<T>(path: string, body?: unknown): Promise<T> {
    if (!this.bridgeToken) {
      throw new Error('Playwright bridge unavailable: missing loopback auth token.');
    }
    const res = await fetch(`${this.bridgeUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.bridgeToken}`,
      },
      body: JSON.stringify(body ?? {}),
    });
    if (!res.ok) throw new Error(`Playwright bridge error: HTTP ${res.status}`);
    return (await res.json()) as T;
  }

  async createSession(targetUrl: string): Promise<BrowserSession> {
    return this.open(targetUrl, 'desktop');
  }

  async open(targetUrl: string, viewport: ViewportProfile = 'desktop'): Promise<BrowserSession> {
    const check = validateBrowserTargetUrl(targetUrl, this.allowedOrigins);
    if (!check.ok) throw new Error(check.reason);
    const data = await this.callBridge<BrowserSession & { sessionId?: string; ok?: boolean }>('/open', {
      url: check.url.toString(),
      viewport,
    });
    const resolvedId = data.id || data.sessionId;
    if (!resolvedId || resolvedId.length < 4) {
      throw new Error('Playwright bridge /open returned invalid or missing sessionId.');
    }
    return {
      ...data,
      id: resolvedId,
    };
  }

  async performAction(sessionId: string, action: string): Promise<BrowserSession> {
    return this.callBridge<BrowserSession>('/action', { sessionId, action });
  }

  async snapshot(sessionId: string): Promise<BrowserObservation> {
    return this.callBridge<BrowserObservation>('/snapshot', { sessionId });
  }

  async screenshot(sessionId: string, fullPage = false): Promise<BrowserScreenshotResult> {
    return this.callBridge<BrowserScreenshotResult>('/screenshot', { sessionId, fullPage });
  }

  async inspectConsole(sessionId: string): Promise<string[]> {
    return this.callBridge<string[]>('/console', { sessionId });
  }

  async inspectNetwork(sessionId: string): Promise<Array<{ url: string; status: number; method: string }>> {
    return this.callBridge<Array<{ url: string; status: number; method: string }>>('/network', { sessionId });
  }

  async click(sessionId: string, locator: string): Promise<BrowserObservation> {
    return this.callBridge<BrowserObservation>('/click', { sessionId, locator });
  }

  async fill(sessionId: string, locator: string, value: string): Promise<BrowserObservation> {
    return this.callBridge<BrowserObservation>('/fill', { sessionId, locator, value });
  }

  async resizeViewport(sessionId: string, viewport: ViewportProfile): Promise<BrowserObservation> {
    return this.callBridge<BrowserObservation>('/resize', { sessionId, viewport });
  }

  async close(sessionId: string): Promise<void> {
    await this.callBridge('/close', { sessionId });
  }
}
