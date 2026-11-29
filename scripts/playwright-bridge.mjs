import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const HOST = '127.0.0.1';
const PORT = Number(process.env.PLAYWRIGHT_BRIDGE_PORT || 9333);
const TOKEN = process.env.PLAYWRIGHT_BRIDGE_TOKEN || crypto.randomBytes(24).toString('hex');
const ALLOWED_ORIGINS = new Set(
  (process.env.PLAYWRIGHT_ALLOWED_ORIGINS ||
    'http://localhost:5173,http://127.0.0.1:5173,http://localhost:4174,http://127.0.0.1:4174')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
);

const ARTIFACT_DIR = path.resolve(process.cwd(), 'artifacts', 'live-browser');

const VIEWPORT_MAP = {
  desktop: { width: 1440, height: 900 },
  tablet: { width: 768, height: 1024 },
  mobile: { width: 390, height: 844 },
};

function resolveViewport(vp) {
  if (typeof vp === 'string' && VIEWPORT_MAP[vp]) {
    return { name: vp, size: VIEWPORT_MAP[vp] };
  }
  if (vp && typeof vp === 'object' && typeof vp.width === 'number' && typeof vp.height === 'number') {
    return { name: 'custom', size: { width: vp.width, height: vp.height } };
  }
  return { name: 'desktop', size: VIEWPORT_MAP.desktop };
}
let browser = null;
const sessions = new Map();

function isAllowedUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return ALLOWED_ORIGINS.has(parsed.origin);
  } catch {
    return false;
  }
}

async function ensureBrowser() {
  if (!browser) {
    browser = await chromium.launch({ headless: true });
  }
  return browser;
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);

    if (req.method === 'GET' && url.pathname === '/health') {
      return sendJson(res, 200, {
        ok: true,
        adapter: 'local-playwright-bridge',
        sessions: sessions.size,
        browserConnected: Boolean(browser && browser.isConnected()),
      });
    }

    const auth = req.headers.authorization || '';
    if (auth !== `Bearer ${TOKEN}`) {
      return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
    }

    if (req.method !== 'POST') {
      return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    }

    const body = await readJson(req);

    if (url.pathname === '/open') {
      const targetUrl = String(body.url || '');
      if (!isAllowedUrl(targetUrl)) {
        return sendJson(res, 403, { ok: false, error: `Origin not allowed: ${targetUrl}` });
      }
      const b = await ensureBrowser();
      const { name: viewportName, size: viewportSize } = resolveViewport(body.viewport);
      const context = await b.newContext({ viewport: viewportSize });
      const page = await context.newPage();
      const consoleLogs = [];
      const networkEvents = [];

      page.on('console', (msg) => {
        consoleLogs.push({
          type: msg.type(),
          text: msg.text(),
          timestamp: new Date().toISOString(),
        });
      });
      page.on('pageerror', (err) => {
        consoleLogs.push({
          type: 'pageerror',
          text: err.message,
          timestamp: new Date().toISOString(),
        });
      });
      page.on('response', (resp) => {
        networkEvents.push({
          url: resp.url(),
          status: resp.status(),
          method: resp.request().method(),
          ok: resp.ok(),
        });
      });

      const response = await page.goto(targetUrl, { waitUntil: 'networkidle', timeout: 20000 });
      const sessionId = `sess-${crypto.randomUUID()}`;
      const createdAt = new Date().toISOString();
      const title = await page.title();
      sessions.set(sessionId, { context, page, consoleLogs, networkEvents, viewportName });

      return sendJson(res, 200, {
        ok: true,
        id: sessionId,
        sessionId,
        targetUrl: page.url(),
        url: page.url(),
        title,
        viewport: viewportName,
        status: 'open',
        httpStatus: response ? response.status() : 200,
        createdAt,
      });
    }

    const session = sessions.get(body.sessionId);
    if (!session) {
      return sendJson(res, 404, { ok: false, error: 'Session not found' });
    }
    const { page, context, consoleLogs, networkEvents } = session;

    if (url.pathname === '/resize') {
      await page.setViewportSize({
        width: Number(body.width || 1440),
        height: Number(body.height || 900),
      });
      return sendJson(res, 200, { ok: true, viewport: page.viewportSize() });
    }

    if (url.pathname === '/click') {
      await page.locator(String(body.selector)).first().click({ timeout: 10000 });
      return sendJson(res, 200, { ok: true });
    }

    if (url.pathname === '/fill') {
      await page.locator(String(body.selector)).first().fill(String(body.value ?? ''), { timeout: 10000 });
      return sendJson(res, 200, { ok: true });
    }

    if (url.pathname === '/action') {
      const action = String(body.action || '');
      if (action === 'click' && body.selector) {
        await page.locator(String(body.selector)).first().click({ timeout: 10000 });
      } else if (action === 'fill' && body.selector) {
        await page.locator(String(body.selector)).first().fill(String(body.value ?? ''), { timeout: 10000 });
      } else if (action === 'wait') {
        await page.waitForTimeout(Number(body.ms || 300));
      }
      return sendJson(res, 200, { ok: true, url: page.url() });
    }

    if (url.pathname === '/snapshot') {
      const snapshot = await page.evaluate(() => {
        const title = document.title;
        const h1 = document.querySelector('h1')?.textContent?.trim() || null;
        const bodyTextLen = (document.body?.innerText || '').trim().length;
        const overflowX = document.documentElement.scrollWidth > window.innerWidth;
        return {
          title,
          h1,
          bodyTextLen,
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          overflowX,
          buttonCount: document.querySelectorAll('button').length,
          linkCount: document.querySelectorAll('a').length,
        };
      });
      const consoleErrors = consoleLogs
        .filter((l) => l.type === 'error' || l.type === 'pageerror')
        .map((l) => l.text);
      const networkFailures = networkEvents
        .filter((e) => !e.ok && e.status >= 400)
        .map((e) => `${e.method} ${e.url} -> ${e.status}`);
      return sendJson(res, 200, {
        ok: true,
        sessionId: body.sessionId,
        snapshotId: `snap-${crypto.randomUUID()}`,
        url: page.url(),
        title: snapshot.title,
        viewport: session.viewportName || 'desktop',
        ariaSummary: `h1=${snapshot.h1 || 'none'}; buttons=${snapshot.buttonCount}; links=${snapshot.linkCount}; overflowX=${snapshot.overflowX}`,
        accessibilitySummary: `h1=${snapshot.h1 || 'none'}; buttons=${snapshot.buttonCount}; links=${snapshot.linkCount}; overflowX=${snapshot.overflowX}`,
        domMetrics: {
          innerWidth: snapshot.innerWidth,
          scrollWidth: snapshot.scrollWidth,
          overflowX: snapshot.overflowX,
          buttonCount: snapshot.buttonCount,
          linkCount: snapshot.linkCount,
          bodyTextLen: snapshot.bodyTextLen,
        },
        consoleErrors,
        networkErrors: networkFailures,
        networkFailures,
        redacted: true,
        capturedAt: new Date().toISOString(),
        snapshot,
      });
    }

    if (url.pathname === '/screenshot') {
      await fs.mkdir(ARTIFACT_DIR, { recursive: true });
      const artifactId = `art-${crypto.randomUUID()}`;
      const name = String(body.name || `${artifactId}.png`).replace(/[^a-zA-Z0-9._-]/g, '_');
      const filePath = path.join(ARTIFACT_DIR, name);
      const buf = await page.screenshot({ path: filePath, fullPage: Boolean(body.fullPage) });
      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
      const width = buf.length >= 24 ? buf.readUInt32BE(16) : 0;
      const height = buf.length >= 24 ? buf.readUInt32BE(20) : 0;
      const now = new Date().toISOString();
      return sendJson(res, 200, {
        ok: true,
        artifactId,
        artifactKey: filePath,
        sessionId: body.sessionId,
        path: filePath,
        sha256,
        width,
        height,
        byteSize: buf.length,
        byteLength: buf.length,
        mimeType: 'image/png',
        capturedAt: now,
        createdAt: now,
      });
    }

    if (url.pathname === '/console') {
      return sendJson(res, 200, { ok: true, logs: consoleLogs });
    }

    if (url.pathname === '/network') {
      return sendJson(res, 200, { ok: true, events: networkEvents });
    }

    if (url.pathname === '/close') {
      await context.close();
      sessions.delete(body.sessionId);
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 404, { ok: false, error: 'Unknown endpoint' });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});

async function shutdown() {
  for (const [, s] of sessions) {
    await s.context.close().catch(() => {});
  }
  sessions.clear();
  if (browser) {
    await browser.close().catch(() => {});
    browser = null;
  }
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, HOST, () => {
  console.log(`PLAYWRIGHT_BRIDGE_READY http://${HOST}:${PORT}`);
});
