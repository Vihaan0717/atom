import { LocalPlaywrightBridgeAdapter } from '../src/core/browserAutomation.ts';

const BRIDGE_URL = process.env.PLAYWRIGHT_BRIDGE_URL || 'http://127.0.0.1:9333';
const TOKEN = process.env.PLAYWRIGHT_BRIDGE_TOKEN;
if (!TOKEN) throw new Error('PLAYWRIGHT_BRIDGE_TOKEN is required');

async function main() {
  const adapter = new LocalPlaywrightBridgeAdapter(BRIDGE_URL, TOKEN);
  const session = await adapter.open('http://localhost:5173/', 'desktop');
  console.log('ADAPTER_OPEN_OK', JSON.stringify({ id: session.id, url: session.targetUrl, viewport: session.viewport }));

  try {
    const obs = await adapter.snapshot(session.id);
    console.log('ADAPTER_SNAPSHOT_OK', JSON.stringify({
      url: obs.url,
      title: obs.title,
      accessibilitySummary: obs.accessibilitySummary,
      domMetrics: obs.domMetrics,
    }));

    const shot = await adapter.screenshot(session.id, false);
    console.log('ADAPTER_SCREENSHOT_OK', JSON.stringify({
      artifactId: shot.artifactId,
      sha256: shot.sha256,
      width: shot.width,
      height: shot.height,
      byteLength: shot.byteLength,
    }));
  } finally {
    await adapter.close(session.id);
    console.log('ADAPTER_CLOSE_OK', JSON.stringify({ id: session.id }));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
