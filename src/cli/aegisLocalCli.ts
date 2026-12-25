import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import {
  MockBrowserAutomationAdapter,
  type BrowserObservation,
  type BrowserSession,
  type ViewportProfile,
} from '../core/browserAutomation';
import { ExecutionKillSwitch } from '../core/executionKillSwitch';
import { LocalActionRunner, type AllowlistedApp, type AppLauncher } from '../core/localActionRunner';
import { MemoryApprovalAuthority, MemoryFirstRecall } from '../core/memoryFirstRecall';
import { ObservationChangeGate } from '../core/observationChangeGate';
import { LocalKeyProvider } from '../node/localKeyProvider';
import { LocalFileMemoryRepository, getDefaultLocalMemoryPath } from '../node/localMemoryStore';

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

async function analyzeObservation(obs: BrowserObservation): Promise<string> {
  try {
    const res = await fetch('http://127.0.0.1:11434/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'qwen3:1.7b',
        think: false,
        stream: false,
        options: { temperature: 0.1, num_predict: 96 },
        messages: [
          {
            role: 'system',
            content: 'Summarize what the page shows and any console/layout issues in 1-2 short sentences.',
          },
          {
            role: 'user',
            content: `URL: ${obs.url}\nTitle: ${obs.title}\nARIA: ${obs.ariaSummary}\nConsoleErrors: ${obs.consoleErrors.length}\nOverflow: ${obs.horizontalOverflow}`,
          },
        ],
      }),
    });
    if (!res.ok) return `Observation captured (Ollama HTTP ${res.status}).`;
    const data = (await res.json()) as { message?: { content?: string } };
    return data.message?.content?.trim() || 'Observation captured.';
  } catch {
    return 'Observation captured (local analysis unavailable).';
  }
}

async function main(): Promise<void> {
  const killSwitch = new ExecutionKillSwitch();
  const changeGate = new ObservationChangeGate(0.02, 5000);
  const browser = new WindowsDesktopBrowserAdapter(
    new Set(['https://duckduckgo.com', 'https://www.google.com', 'http://127.0.0.1:8787']),
    killSwitch,
    changeGate
  );
  const memoryPath = getDefaultLocalMemoryPath();
  const keyProvider = new LocalKeyProvider();
  const signingKey = keyProvider.getOrCreateKeyForDatabase(memoryPath);
  const authority = new MemoryApprovalAuthority(signingKey);
  const memoryRepo = new LocalFileMemoryRepository(memoryPath, 5000, signingKey);
  const memoryRecall = new MemoryFirstRecall(memoryRepo, authority);
  const runner = new LocalActionRunner(
    browser,
    windowsAppLauncher,
    killSwitch,
    undefined,
    undefined,
    undefined,
    memoryRecall
  );
  const rl = createInterface({ input, output });
  const experiences: Array<{ instruction: string; ok: boolean; action: string; lesson: string }> = [];

  console.log(
    'AEGIS Local Runner (qwen3:1.7b, think:false). Type an instruction, "history", "kill", or "exit".'
  );

  try {
    while (true) {
      const line = (await rl.question('aegis> ')).trim();
      if (!line) continue;
      if (line === 'exit' || line === 'quit') break;
      if (line === 'history') {
        console.log(`Recorded experiences (${experiences.length}):`);
        for (const exp of experiences) {
          console.log(`- [${exp.ok ? 'OK' : 'FAIL'}] "${exp.instruction}" -> ${exp.action} | ${exp.lesson}`);
        }
        continue;
      }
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

        let lesson = result.executionDetail;
        if (result.session) {
          const obs = await browser.snapshot(result.session.id);
          console.log(
            `[OBSERVE] ${obs.url} | errors=${obs.consoleErrors.length} | gate=${obs.changeGate?.reason ?? 'none'}`
          );
          const analysis = await analyzeObservation(obs);
          console.log(`[ANALYZE] ${analysis}`);
          lesson = analysis;
        }

        experiences.push({
          instruction: line,
          ok: result.ok,
          action: result.action.type,
          lesson,
        });
        console.log(`[LEARN] Recorded experience #${experiences.length}.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error('[ERROR]', msg);
        experiences.push({ instruction: line, ok: false, action: 'error', lesson: msg });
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
