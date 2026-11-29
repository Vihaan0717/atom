export interface BrowserSession {
  id: string;
  targetUrl: string;
  pageTitle: string;
  status: 'idle' | 'active' | 'closed';
  actionLogs: string[];
  consoleErrors: string[];
}

export interface BrowserAutomationAdapter {
  readonly mode: 'mock' | 'playwright';
  createSession(targetUrl: string): Promise<BrowserSession>;
  performAction(sessionId: string, action: string): Promise<BrowserSession>;
}

const ALLOWED_DOMAINS = new Set(['localhost', '127.0.0.1', 'example.com', 'github.com']);

export class MockBrowserAutomationAdapter implements BrowserAutomationAdapter {
  readonly mode = 'mock' as const;
  private sessions = new Map<string, BrowserSession>();

  async createSession(targetUrl: string): Promise<BrowserSession> {
    const url = new URL(targetUrl);
    if (!ALLOWED_DOMAINS.has(url.hostname)) {
      throw new Error(`Domain '${url.hostname}' is not in the approved browser allowlist.`);
    }
    const session: BrowserSession = {
      id: `brw-${crypto.randomUUID()}`,
      targetUrl,
      pageTitle: `Mock Page (${url.hostname})`,
      status: 'active',
      actionLogs: [`Navigated to ${targetUrl}`],
      consoleErrors: [],
    };
    this.sessions.set(session.id, session);
    return session;
  }

  async performAction(sessionId: string, action: string): Promise<BrowserSession> {
    const s = this.sessions.get(sessionId);
    if (!s) throw new Error('Browser session not found.');
    s.actionLogs.push(action);
    return s;
  }

  listSessions(): BrowserSession[] {
    return Array.from(this.sessions.values());
  }
}
