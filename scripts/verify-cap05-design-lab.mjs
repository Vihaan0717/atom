import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { chromium } from 'playwright';

const LAB_DIR = path.resolve(process.cwd(), 'prototypes', 'design-lab');
const ARTIFACT_DIR = path.resolve(process.cwd(), 'artifacts', 'cap05-design-lab');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
};

function startStaticServer() {
  const server = http.createServer(async (req, res) => {
    const reqPath = (req.url || '/').split('?')[0];
    const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
    const full = path.join(LAB_DIR, rel);
    if (!full.startsWith(LAB_DIR)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
    try {
      const data = await fs.readFile(full);
      const ext = path.extname(full);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

async function main() {
  await fs.mkdir(ARTIFACT_DIR, { recursive: true });
  const { server, url } = await startStaticServer();
  const browser = await chromium.launch({ headless: true });

  try {
    const viewports = [
      { label: 'desktop', width: 1440, height: 900 },
      { label: 'tablet', width: 768, height: 1024 },
      { label: 'mobile', width: 390, height: 844 },
      { label: 'reflow320', width: 320, height: 640 },
    ];

    const results = [];
    for (const vp of viewports) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        reducedMotion: vp.label === 'mobile' ? 'reduce' : 'no-preference',
      });
      const page = await context.newPage();
      const consoleErrors = [];
      page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
      page.on('pageerror', (e) => consoleErrors.push(e.message));

      await page.goto(url, { waitUntil: 'networkidle' });
      const metrics = await page.evaluate(() => ({
        title: document.title,
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
      }));

      if (vp.label === 'desktop') {
        await page.click('#faq .faq-btn');
        const expanded = await page.getAttribute('#faq .faq-btn', 'aria-expanded');
        if (expanded !== 'true') throw new Error('FAQ accordion failed to expand');

        await page.fill('#work-email', 'invalid');
        await page.click('#access-form button[type="submit"]');
        const errState = await page.getAttribute('#form-status', 'data-state');
        if (errState !== 'error') throw new Error('Form validation did not report error');

        await page.fill('#work-email', 'alex@team.example');
        await page.click('#access-form button[type="submit"]');
        const okState = await page.getAttribute('#form-status', 'data-state');
        if (okState !== 'success') throw new Error('Form submission did not report success');
      }

      const shotPath = path.join(ARTIFACT_DIR, `design-lab-${vp.label}.png`);
      const buf = await page.screenshot({ path: shotPath, fullPage: false });
      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');

      results.push({
        viewport: vp.label,
        ...metrics,
        consoleErrors,
        screenshotSha256: sha256,
        byteLength: buf.length,
      });
      await context.close();
    }

    console.log('DESIGN_LAB_E2E_OK', JSON.stringify(results, null, 2));
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
