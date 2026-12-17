import { describe, expect, it } from 'vitest';
import { LocalActionRunner, type AppLauncher } from '../src/core/localActionRunner';
import { MockBrowserAutomationAdapter } from '../src/core/browserAutomation';

const RUN_LIVE = process.env.AEGIS_RUN_LIVE_OLLAMA_TESTS === '1';

describe.skipIf(!RUN_LIVE)('Live LocalActionRunner (qwen3:1.7b)', () => {
  it('plans search_web and open_app with qwen3:1.7b (think:false)', async () => {
    const browser = new MockBrowserAutomationAdapter(new Set(['https://duckduckgo.com', 'http://127.0.0.1:8787']));
    const launched: string[] = [];
    const launcher: AppLauncher = {
      launch: async (app) => {
        launched.push(app);
        return `launched ${app}`;
      },
    };
    const runner = new LocalActionRunner(browser, launcher);

    const searchRes = await runner.runInstruction('search for AEGIS AI agent architecture');
    console.log('[LIVE LocalActionRunner] search:', searchRes.action, `${searchRes.plannerLatencyMs}ms`);
    expect(searchRes.ok).toBe(true);
    expect(searchRes.action.type).toBe('search_web');

    const appRes = await runner.runInstruction('open notepad');
    console.log('[LIVE LocalActionRunner] app:', appRes.action, `${appRes.plannerLatencyMs}ms`);
    expect(appRes.ok).toBe(true);
    expect(appRes.action).toEqual({ type: 'open_app', app: 'notepad' });
    expect(launched).toEqual(['notepad']);
  }, 60000);
});
