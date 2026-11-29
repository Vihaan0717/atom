const BRIDGE_URL = process.env.PLAYWRIGHT_BRIDGE_URL || 'http://127.0.0.1:9333';
const TOKEN = process.env.PLAYWRIGHT_BRIDGE_TOKEN;
const WORKER_URL = process.env.AEGIS_WORKER_URL || 'http://127.0.0.1:8790';

if (!TOKEN) {
  throw new Error('PLAYWRIGHT_BRIDGE_TOKEN is required');
}

async function assertBridgeSecurity() {
  // 1. Unauthorized request -> 401
  const unauth = await fetch(`${BRIDGE_URL}/open`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: 'http://localhost:5173/' }),
  });
  if (unauth.status !== 401) {
    throw new Error(`Expected 401 for unauthenticated /open, got ${unauth.status}`);
  }

  // 2. Disallowed origin -> 403
  const badOrigin = await fetch(`${BRIDGE_URL}/open`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TOKEN}`,
    },
    body: JSON.stringify({ url: 'http://evil.example/' }),
  });
  if (badOrigin.status !== 403) {
    throw new Error(`Expected 403 for disallowed origin, got ${badOrigin.status}`);
  }

  // 3. SSRF metadata IP -> 403
  const ssrf = await fetch(`${BRIDGE_URL}/open`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TOKEN}`,
    },
    body: JSON.stringify({ url: 'http://169.254.169.254/latest/meta-data/' }),
  });
  if (ssrf.status !== 403) {
    throw new Error(`Expected 403 for SSRF metadata IP, got ${ssrf.status}`);
  }

  return { unauthStatus: unauth.status, badOriginStatus: badOrigin.status, ssrfStatus: ssrf.status };
}

async function run() {
  const mode = process.argv[2] || 'all';

  if (mode === 'security' || mode === 'all') {
    const sec = await assertBridgeSecurity();
    console.log('BRIDGE_SECURITY_OK', JSON.stringify(sec));
  }

  if (mode === 'execute' || mode === 'all') {
    const devHeaders = { 'x-aegis-dev-user': 'local-owner' };
    const healthRes = await fetch(`${WORKER_URL}/api/browser/health`, { headers: devHeaders });
    const health = await healthRes.json();
    console.log('WORKER_BROWSER_HEALTH', JSON.stringify(health));

    const taskId = `cap04-closure-${Date.now()}`;
    const reactRes = await fetch(`${WORKER_URL}/api/executions/react`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...devHeaders },
      body: JSON.stringify({
        taskId,
        agentId: 'developer',
        objective: 'Inspect http://localhost:5173/ for layout and console health.',
      }),
    });
    const reactData = await reactRes.json();
    console.log('REACT_EXECUTION_STATUS', reactRes.status, JSON.stringify({ taskId, ok: reactRes.ok, keys: Object.keys(reactData) }));

    const obsRes = await fetch(`${WORKER_URL}/api/browser/observations?taskId=${encodeURIComponent(taskId)}`, { headers: devHeaders });
    const obsData = await obsRes.json();
    console.log('OBSERVATIONS_BEFORE_RESTART', JSON.stringify({ taskId, count: (obsData.observations || []).length }));
  }

  if (mode === 'verify-persisted') {
    const taskId = process.argv[3];
    if (!taskId) throw new Error('taskId required for verify-persisted');
    const obsRes = await fetch(`${WORKER_URL}/api/browser/observations?taskId=${encodeURIComponent(taskId)}`, {
      headers: { 'x-aegis-dev-user': 'local-owner' },
    });
    const obsData = await obsRes.json();
    console.log('OBSERVATIONS_AFTER_RESTART', JSON.stringify({ taskId, count: (obsData.observations || []).length }));
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
