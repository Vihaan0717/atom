import fs from 'node:fs/promises';
import crypto from 'node:crypto';

const BRIDGE_URL = process.env.PLAYWRIGHT_BRIDGE_URL || 'http://127.0.0.1:9333';
const TOKEN = process.env.PLAYWRIGHT_BRIDGE_TOKEN;
if (!TOKEN) throw new Error('PLAYWRIGHT_BRIDGE_TOKEN is required');

async function post(path, body) {
  const res = await fetch(`${BRIDGE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  return { status: res.status, ok: res.ok, data };
}

async function main() {
  const openRes = await post('/open', { url: 'http://localhost:5173/', viewport: 'desktop' });
  if (!openRes.ok || !openRes.data.sessionId || openRes.data.sessionId.length < 4) {
    throw new Error(`Direct /open failed: ${JSON.stringify(openRes)}`);
  }
  const sessionId = openRes.data.sessionId;
  console.log('DIRECT_OPEN_OK', JSON.stringify({ status: openRes.status, sessionId, url: openRes.data.url, title: openRes.data.title }));

  try {
    const snapRes = await post('/snapshot', { sessionId });
    if (!snapRes.ok || !snapRes.data.url || !snapRes.data.title || !snapRes.data.domMetrics) {
      throw new Error(`Direct /snapshot failed: ${JSON.stringify(snapRes)}`);
    }
    console.log('DIRECT_SNAPSHOT_OK', JSON.stringify({
      status: snapRes.status,
      url: snapRes.data.url,
      title: snapRes.data.title,
      accessibilitySummary: snapRes.data.accessibilitySummary,
    }));

    const shotRes = await post('/screenshot', { sessionId, fullPage: false });
    if (!shotRes.ok || !shotRes.data.path || !shotRes.data.sha256 || !shotRes.data.width || !shotRes.data.height) {
      throw new Error(`Direct /screenshot failed: ${JSON.stringify(shotRes)}`);
    }
    const buf = await fs.readFile(shotRes.data.path);
    const magic = buf.subarray(0, 8).toString('hex');
    if (magic !== '89504e470d0a1a0a') {
      throw new Error(`Invalid PNG magic bytes: ${magic}`);
    }
    const actualSha = crypto.createHash('sha256').update(buf).digest('hex');
    if (actualSha !== shotRes.data.sha256) {
      throw new Error(`SHA-256 mismatch: ${actualSha} !== ${shotRes.data.sha256}`);
    }
    console.log('DIRECT_SCREENSHOT_OK', JSON.stringify({
      status: shotRes.status,
      artifactId: shotRes.data.artifactId,
      width: shotRes.data.width,
      height: shotRes.data.height,
      byteLength: shotRes.data.byteLength,
      sha256: shotRes.data.sha256,
    }));
  } finally {
    const closeRes = await post('/close', { sessionId });
    if (!closeRes.ok) throw new Error(`Direct /close failed: ${JSON.stringify(closeRes)}`);
    const afterClose = await post('/snapshot', { sessionId });
    if (afterClose.status !== 404) {
      throw new Error(`Expected 404 after /close, got ${afterClose.status}`);
    }
    console.log('DIRECT_CLOSE_OK', JSON.stringify({ status: closeRes.status, afterCloseStatus: afterClose.status }));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
