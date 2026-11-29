import fs from 'node:fs/promises';
import path from 'node:path';

const BRIDGE_URL = process.env.PLAYWRIGHT_BRIDGE_URL || 'http://127.0.0.1:9333';
const TOKEN = process.env.PLAYWRIGHT_BRIDGE_TOKEN;

if (!TOKEN) {
  throw new Error('PLAYWRIGHT_BRIDGE_TOKEN is required');
}

async function callBridge(endpoint, body) {
  const res = await fetch(`${BRIDGE_URL}${endpoint}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TOKEN}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(`Bridge ${endpoint} failed (${res.status}): ${JSON.stringify(data)}`);
  }
  return data;
}

async function auditTarget(name, url) {
  const viewports = [
    { label: 'desktop', width: 1440, height: 900 },
    { label: 'tablet', width: 768, height: 1024 },
    { label: 'mobile', width: 390, height: 844 },
  ];

  const opened = await callBridge('/open', { url, viewport: { width: 1440, height: 900 } });
  const sessionId = opened.sessionId;
  const results = [];

  try {
    for (const vp of viewports) {
      await callBridge('/resize', { sessionId, width: vp.width, height: vp.height });
      await callBridge('/action', { sessionId, action: 'wait', ms: 300 });
      const snap = await callBridge('/snapshot', { sessionId });
      const shot = await callBridge('/screenshot', {
        sessionId,
        name: `${name}-${vp.label}.png`,
        fullPage: false,
      });
      results.push({
        viewport: vp.label,
        width: vp.width,
        height: vp.height,
        snapshot: snap.snapshot,
        screenshot: shot.path,
      });
    }

    const consoleRes = await callBridge('/console', { sessionId });
    const netRes = await callBridge('/network', { sessionId });

    return {
      name,
      url,
      status: opened.status,
      title: opened.title,
      viewports: results,
      consoleErrors: consoleRes.logs.filter((l) => l.type === 'error' || l.type === 'pageerror'),
      failedRequests: netRes.events.filter((e) => !e.ok && e.status >= 400),
    };
  } finally {
    await callBridge('/close', { sessionId });
  }
}

async function main() {
  const health = await callBridge('/health');
  const aegis = await auditTarget('aegis', 'http://localhost:5173/');
  const greensprout = await auditTarget('greensprout', 'http://localhost:4174/');

  const report = {
    timestamp: new Date().toISOString(),
    bridgeHealth: health,
    targets: [aegis, greensprout],
  };

  const outPath = path.resolve(process.cwd(), 'artifacts', 'live-browser', 'e2e-results.json');
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, JSON.stringify(report, null, 2), 'utf8');
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
