import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import {
  MockBrowserAutomationAdapter,
  type BrowserSession,
  type ViewportProfile,
} from '../core/browserAutomation';
import { ExecutionKillSwitch } from '../core/executionKillSwitch';
import { LocalActionRunner, type AllowlistedApp, type AppLauncher } from '../core/localActionRunner';

class WindowsDesktopBrowserAdapter extends MockBrowserAutomationAdapter {
  override async open(targetUrl: string, viewport: ViewportProfile = 'desktop'): Promise<BrowserSession> {
    const session = await super.open(targetUrl, viewport);
    spawn('cmd', ['/c', 'start', 'chrome', session.targetUrl], {
      detached: true,
      stdio: 'ignore',
    }).unref();
    return session;
  }
}

const windowsAppLauncher: AppLauncher = {
  async launch(app: AllowlistedApp): Promise<string> {
    spawn('cmd', ['/c', 'start', '', app], {
      detached: true,
      stdio: 'ignore',
    }).unref();
    return `Launched ${app} on Windows desktop.`;
  },
};

async function main(): Promise<void> {
  const killSwitch = new ExecutionKillSwitch();
  const browser = new WindowsDesktopBrowserAdapter(
    new Set(['https://duckduckgo.com', 'https://www.google.com', 'http://127.0.0.1:8787']),
    killSwitch
  );
  const runner = new LocalActionRunner(browser, windowsAppLauncher, killSwitch);
  const rl = createInterface({ input, output });

  console.log('AEGIS Local Runner (qwen3:1.7b, think:false). Type an instruction, "kill", or "exit".');

  try {
    while (true) {
      const line = (await rl.question('aegis> ')).trim();
      if (!line) continue;
      if (line === 'exit' || line === 'quit') break;
      if (line === 'kill') {
        killSwitch.trigger('User typed kill');
        console.log('Kill switch triggered.');
        continue;
      }

      try {
        const result = await runner.runInstruction(line);
        console.log(
          `[${result.ok ? 'OK' : 'BLOCKED'}] (${result.plannerLatencyMs}ms) ${result.executionDetail}`
        );
      } catch (err) {
        console.error('[ERROR]', err instanceof Error ? err.message : String(err));
      }
    }
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
