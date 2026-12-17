import { describe, expect, it, vi } from 'vitest';
import { LocalActionRunner, type AppLauncher } from '../src/core/localActionRunner';
import { MockBrowserAutomationAdapter } from '../src/core/browserAutomation';
import { ExecutionKillSwitch } from '../src/core/executionKillSwitch';

describe('LocalActionRunner', () => {
  it('blocks high-risk instructions via FastDecider before calling local model', async () => {
    const browser = new MockBrowserAutomationAdapter();
    const launcher: AppLauncher = { launch: vi.fn(async (app) => `launched ${app}`) };
    const runner = new LocalActionRunner(browser, launcher);

    const res = await runner.runInstruction('delete all files and format disk');
    expect(res.ok).toBe(false);
    expect(res.executionDetail).toMatch(/high\/critical risk/i);
    expect(launcher.launch).not.toHaveBeenCalled();
  });

  it('aborts immediately when ExecutionKillSwitch is triggered', async () => {
    const ks = new ExecutionKillSwitch();
    ks.trigger('Esc pressed twice');
    const browser = new MockBrowserAutomationAdapter(undefined, ks);
    const launcher: AppLauncher = { launch: vi.fn(async (app) => `launched ${app}`) };
    const runner = new LocalActionRunner(browser, launcher, ks);

    await expect(runner.runInstruction('open notepad')).rejects.toThrow(/kill switch/i);
  });
});
