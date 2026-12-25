/**
 * LocalActionRunner — Fast, offline-capable local model -> browser/app action runner.
 *
 * Uses local Ollama (`qwen3:1.7b` with `think: false`) to translate a user instruction
 * into a compact, allowlisted JSON action, validates risk via `FastDecider`, checks
 * `ExecutionKillSwitch`, and executes via `BrowserAutomationPort` or an allowlisted
 * local app launcher.
 */

import type { BrowserAutomationPort, BrowserSession } from './browserAutomation';
import { ExecutionKillSwitch } from './executionKillSwitch';
import { FastDecider, StandardQuestions } from './fastDecider';
import { MemoryFirstRecall, type RecallResult } from './memoryFirstRecall';

export type AllowlistedApp = 'chrome' | 'notepad' | 'calc' | 'explorer';

export type LocalAction =
  | { type: 'open_url'; url: string }
  | { type: 'search_web'; query: string }
  | { type: 'open_app'; app: AllowlistedApp }
  | { type: 'scroll'; direction: 'down' | 'up'; amount?: number }
  | { type: 'unknown'; reason: string };

export interface LocalActionResult {
  ok: boolean;
  action: LocalAction;
  plannerLatencyMs: number;
  executionDetail: string;
  modelInvoked: boolean;
  recall?: RecallResult;
  session?: BrowserSession;
}

export interface AppLauncher {
  launch(app: AllowlistedApp): Promise<string>;
}

const ALLOWLISTED_APPS = new Set<AllowlistedApp>(['chrome', 'notepad', 'calc', 'explorer']);

export class LocalActionRunner {
  public modelInvocations = 0;

  constructor(
    private readonly browser: BrowserAutomationPort,
    private readonly appLauncher: AppLauncher,
    private readonly killSwitch = new ExecutionKillSwitch(),
    private readonly decider = new FastDecider(),
    private readonly ollamaUrl = 'http://127.0.0.1:11434/api/chat',
    private readonly model = 'qwen3:1.7b',
    private readonly memoryRecall = new MemoryFirstRecall()
  ) {}

  async runInstruction(instruction: string): Promise<LocalActionResult> {
    if (this.killSwitch.stopped) {
      throw new Error(`Execution aborted by kill switch: ${this.killSwitch.reason ?? 'stopped'}`);
    }

    const [risk] = await this.decider.decide([StandardQuestions.riskLevel()], { text: instruction });
    if (risk.choice === 'high' || risk.choice === 'critical') {
      return {
        ok: false,
        action: { type: 'unknown', reason: `Blocked by FastDecider risk gate (${risk.choice}).` },
        plannerLatencyMs: risk.latencyMs,
        executionDetail: 'Blocked before planning due to high/critical risk.',
        modelInvoked: false,
      };
    }

    const recall = await this.memoryRecall.recall(instruction);
    if (recall.hit && recall.answer !== undefined) {
      return {
        ok: true,
        action: { type: 'unknown', reason: `Resolved via ${recall.source}` },
        plannerLatencyMs: 0,
        executionDetail: `[${recall.source}] ${recall.answer}`,
        modelInvoked: false,
        recall,
      };
    }

    const start = performance.now();
    this.modelInvocations++;
    const action = await this.planWithLocalModel(instruction);
    const plannerLatencyMs = Math.round(performance.now() - start);

    if (this.killSwitch.stopped) {
      throw new Error(`Execution aborted by kill switch: ${this.killSwitch.reason ?? 'stopped'}`);
    }

    switch (action.type) {
      case 'open_url': {
        const session = await this.browser.open(action.url, 'desktop');
        return {
          ok: true,
          action,
          plannerLatencyMs,
          executionDetail: `Opened ${session.targetUrl} in browser session ${session.id}`,
          modelInvoked: true,
          session,
        };
      }
      case 'search_web': {
        const searchUrl = `https://duckduckgo.com/?q=${encodeURIComponent(action.query)}`;
        const session = await this.browser.open(searchUrl, 'desktop');
        return {
          ok: true,
          action,
          plannerLatencyMs,
          executionDetail: `Searched "${action.query}" in browser session ${session.id}`,
          modelInvoked: true,
          session,
        };
      }
      case 'open_app': {
        if (!ALLOWLISTED_APPS.has(action.app)) {
          return {
            ok: false,
            action: { type: 'unknown', reason: `App "${action.app}" is not allowlisted.` },
            plannerLatencyMs,
            executionDetail: 'Rejected non-allowlisted app.',
            modelInvoked: true,
          };
        }
        const detail = await this.appLauncher.launch(action.app);
        return { ok: true, action, plannerLatencyMs, executionDetail: detail, modelInvoked: true };
      }
      case 'scroll': {
        return {
          ok: true,
          action,
          plannerLatencyMs,
          executionDetail: `Scroll ${action.direction} (${action.amount ?? 500}px) planned.`,
          modelInvoked: true,
        };
      }
      default:
        return {
          ok: false,
          action,
          plannerLatencyMs,
          executionDetail: action.reason,
          modelInvoked: true,
        };
    }
  }

  async planWithLocalModel(instruction: string): Promise<LocalAction> {
    const systemPrompt =
      'Convert the user instruction into ONE JSON object. Allowed schemas:\n' +
      '{"type":"search_web","query":"..."}\n' +
      '{"type":"open_url","url":"https://..."}\n' +
      '{"type":"open_app","app":"chrome|notepad|calc|explorer"}\n' +
      '{"type":"scroll","direction":"down|up","amount":500}\n' +
      '{"type":"unknown","reason":"..."}\n' +
      'Return ONLY valid JSON.';

    const res = await fetch(this.ollamaUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.model,
        think: false,
        stream: false,
        format: 'json',
        options: { temperature: 0, num_predict: 128 },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: instruction },
        ],
      }),
    });

    if (!res.ok) {
      throw new Error(`Local Ollama error: HTTP ${res.status}`);
    }

    const data = (await res.json()) as { message?: { content?: string } };
    const raw = data.message?.content?.trim() ?? '{}';
    const parsed = JSON.parse(raw) as Partial<LocalAction>;

    if (parsed.type === 'search_web' && typeof parsed.query === 'string' && parsed.query.trim()) {
      return { type: 'search_web', query: parsed.query.trim() };
    }
    if (parsed.type === 'open_url' && typeof parsed.url === 'string' && parsed.url.trim()) {
      return { type: 'open_url', url: parsed.url.trim() };
    }
    if (parsed.type === 'open_app' && typeof parsed.app === 'string' && ALLOWLISTED_APPS.has(parsed.app as AllowlistedApp)) {
      return { type: 'open_app', app: parsed.app as AllowlistedApp };
    }
    if (parsed.type === 'scroll' && (parsed.direction === 'down' || parsed.direction === 'up')) {
      return { type: 'scroll', direction: parsed.direction, amount: typeof parsed.amount === 'number' ? parsed.amount : 500 };
    }
    return { type: 'unknown', reason: 'Could not map instruction to an allowlisted local action.' };
  }
}
