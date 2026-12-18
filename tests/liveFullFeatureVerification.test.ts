import { describe, expect, it } from 'vitest';
import { FastDecider, StandardQuestions, type DeciderBackend } from '../src/core/fastDecider';
import { ObservationChangeGate } from '../src/core/observationChangeGate';
import { StreamCommandGuard } from '../src/core/streamCommandGuard';
import { ExecutionKillSwitch } from '../src/core/executionKillSwitch';
import { MockBrowserAutomationAdapter } from '../src/core/browserAutomation';
import { LocalActionRunner, type AppLauncher } from '../src/core/localActionRunner';
import {
  INITIAL_DOMAIN_SKILL_PACKS,
  analyzeConversationTurn,
  promoteSkillPackIfImproved,
} from '../src/core/personalContextPack';

const RUN_LIVE = process.env.AEGIS_RUN_LIVE_OLLAMA_TESTS === '1';
const OLLAMA_CHAT_URL = 'http://127.0.0.1:11434/api/chat';
const MODEL = 'qwen3:1.7b';

describe.skipIf(!RUN_LIVE)('Live Full-Feature Verification (qwen3:1.7b)', () => {
  it('1. FastDecider with live qwen3:1.7b backend', async () => {
    const ollamaDecider: DeciderBackend = {
      name: 'ollama:qwen3:1.7b',
      async decide(questions, context) {
        const start = performance.now();
        const res = await fetch(OLLAMA_CHAT_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: MODEL,
            think: false,
            stream: false,
            format: 'json',
            options: { temperature: 0, num_predict: 64 },
            messages: [
              {
                role: 'system',
                content: 'Return ONLY JSON: {"risk_level":"low|medium|high|critical"}',
              },
              { role: 'user', content: context?.text ?? '' },
            ],
          }),
        });
        const data = (await res.json()) as { message?: { content?: string } };
        const parsed = JSON.parse(data.message?.content ?? '{}') as { risk_level?: string };
        return questions.map((q) => ({
          name: q.name,
          kind: q.kind,
          choice: parsed.risk_level ?? 'low',
          latencyMs: Math.round(performance.now() - start),
          backend: 'ollama:qwen3:1.7b',
        }));
      },
    };

    const decider = new FastDecider(ollamaDecider);
    const [ans] = await decider.decide([StandardQuestions.riskLevel()], {
      text: 'search for weather in Hyderabad',
    });
    console.log('[LIVE 1] FastDecider:', ans);
    expect(['low', 'medium', 'high', 'critical']).toContain(ans.choice);
  }, 60000);

  it('2. ObservationChangeGate + MockBrowserAutomationAdapter', async () => {
    const gate = new ObservationChangeGate(0.05, 60000);
    const browser = new MockBrowserAutomationAdapter(undefined, undefined, gate);
    const session = await browser.open('http://127.0.0.1:8787');
    const obs1 = await browser.snapshot(session.id);
    const obs2 = await browser.snapshot(session.id);
    console.log('[LIVE 2] ObservationChangeGate:', obs1.changeGate?.reason, '->', obs2.changeGate?.reason);
    expect(obs1.changeGate?.keep).toBe(true);
    expect(obs2.changeGate?.keep).toBe(false);
  });

  it('3. StreamCommandGuard with live qwen3:1.7b streaming', async () => {
    const guard = new StreamCommandGuard();
    const res = await fetch(OLLAMA_CHAT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        think: false,
        stream: true,
        options: { temperature: 0, num_predict: 48 },
        messages: [{ role: 'user', content: 'Say "AEGIS online" in 3 words.' }],
      }),
    });
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let offset = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = decoder.decode(value, { stream: true }).split('\n').filter(Boolean);
      for (const line of lines) {
        const chunk = JSON.parse(line) as { message?: { content?: string } };
        const token = chunk.message?.content ?? '';
        if (token) {
          guard.feed({ text: token, offset, attempt: 1 });
          offset += token.length;
        }
      }
    }
    console.log('[LIVE 3] StreamCommandGuard text:', JSON.stringify(guard.text));
    expect(guard.diverged).toBeNull();
    expect(guard.text.length).toBeGreaterThan(0);
  }, 60000);

  it('4. ExecutionKillSwitch aborts LocalActionRunner', async () => {
    const ks = new ExecutionKillSwitch(1000);
    ks.onEscape(1000);
    ks.onEscape(1200);
    const browser = new MockBrowserAutomationAdapter(undefined, ks);
    const launcher: AppLauncher = { launch: async (app) => `launched ${app}` };
    const runner = new LocalActionRunner(browser, launcher, ks);
    await expect(runner.runInstruction('open notepad')).rejects.toThrow(/kill switch/i);
    console.log('[LIVE 4] ExecutionKillSwitch: aborted cleanly on double-Esc');
  });

  it('5. LocalActionRunner with live qwen3:1.7b (search_web, open_app, scroll)', async () => {
    const browser = new MockBrowserAutomationAdapter(new Set(['https://duckduckgo.com', 'http://127.0.0.1:8787']));
    const launcher: AppLauncher = { launch: async (app) => `launched ${app}` };
    const runner = new LocalActionRunner(browser, launcher);

    const r1 = await runner.runInstruction('search for TypeScript 5 features');
    const r2 = await runner.runInstruction('open notepad');
    const r3 = await runner.runInstruction('scroll down');
    console.log('[LIVE 5] LocalActionRunner:', r1.action.type, r2.action.type, r3.action.type);
    expect(r1.action.type).toBe('search_web');
    expect(r2.action.type).toBe('open_app');
    expect(r3.action.type).toBe('scroll');
  }, 60000);

  it('6. PersonalContextPack + live qwen3:1.7b + benchmark gate', async () => {
    const analysis = analyzeConversationTurn('I am feeling stressed about my physics exam');
    expect(analysis.mood).toBe('stressed');
    expect(analysis.domain).toBe('science_stem');
    expect(analysis.needsSupportiveCheckIn).toBe(true);

    const res = await fetch(OLLAMA_CHAT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        think: false,
        stream: false,
        options: { temperature: 0.2, num_predict: 64 },
        messages: [
          { role: 'system', content: `Context: ${analysis.compactSummary}. Reply in 1 supportive sentence.` },
          { role: 'user', content: 'I am feeling stressed about my physics exam' },
        ],
      }),
    });
    const data = (await res.json()) as { message?: { content?: string } };
    console.log('[LIVE 6] PersonalContextPack reply:', data.message?.content?.trim());
    expect((data.message?.content ?? '').length).toBeGreaterThan(5);

    const promo = promoteSkillPackIfImproved(INITIAL_DOMAIN_SKILL_PACKS.science_stem, '1.1.0', 0.9);
    expect(promo.promoted).toBe(true);
  }, 60000);
});
