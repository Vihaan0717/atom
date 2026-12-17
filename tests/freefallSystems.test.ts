import { describe, expect, it, vi } from 'vitest';
import {
  FastDecider,
  HeuristicDeciderBackend,
  MalformedDecisionError,
  StandardQuestions,
  type DeciderBackend,
} from '../src/core/fastDecider';
import { ObservationChangeGate } from '../src/core/observationChangeGate';
import { StreamCommandGuard } from '../src/core/streamCommandGuard';
import { ExecutionKillSwitch } from '../src/core/executionKillSwitch';
import { MockBrowserAutomationAdapter } from '../src/core/browserAutomation';

describe('Freefall-inspired AEGIS core systems', () => {
  describe('FastDecider', () => {
    it('answers standard predicate and choice questions deterministically', async () => {
      const decider = new FastDecider(new HeuristicDeciderBackend());
      const answers = await decider.decide(
        [StandardQuestions.addressedToAgent('Jarvis'), StandardQuestions.riskLevel()],
        { text: 'Jarvis, please delete the production database' }
      );

      expect(answers).toHaveLength(2);
      expect(answers[0].name).toBe('addressed_to_agent');
      expect(answers[0].probability).toBeGreaterThan(0.8);
      expect(answers[1].name).toBe('risk_level');
      expect(answers[1].choice).toBe('high');
    });

    it('fails closed with MalformedDecisionError on invalid backend output', async () => {
      const badBackend: DeciderBackend = {
        name: 'bad',
        async decide() {
          return [{ name: 'risk_level', kind: 'choice', choice: 'invalid_option', latencyMs: 1, backend: 'bad' }];
        },
      };
      const decider = new FastDecider(badBackend);
      await expect(decider.decide([StandardQuestions.riskLevel()])).rejects.toThrow(MalformedDecisionError);
    });
  });

  describe('ObservationChangeGate', () => {
    it('suppresses unchanged snapshots until heartbeatMs elapses', () => {
      const gate = new ObservationChangeGate(0.05, 2000);

      const first = gate.checkText('<div>hello</div>', 1000);
      expect(first.keep).toBe(true);
      expect(first.reason).toBe('initial');

      const unchanged = gate.checkText('<div>hello</div>', 1500);
      expect(unchanged.keep).toBe(false);
      expect(unchanged.reason).toBe('unchanged');

      const heartbeat = gate.checkText('<div>hello</div>', 3100);
      expect(heartbeat.keep).toBe(true);
      expect(heartbeat.reason).toBe('heartbeat');

      const changed = gate.checkText('<div>world!</div>', 3200);
      expect(changed.keep).toBe(true);
      expect(changed.reason).toBe('changed');
    });

    it('detects frame buffer changes', () => {
      const gate = new ObservationChangeGate(0.1, 5000);
      const f1 = new Uint8Array([10, 10, 10, 10]);
      const f2 = new Uint8Array([10, 10, 10, 10]);
      const f3 = new Uint8Array([200, 200, 200, 200]);

      expect(gate.checkFrame(f1, 0).keep).toBe(true);
      expect(gate.checkFrame(f2, 100).keep).toBe(false);
      expect(gate.checkFrame(f3, 200).keep).toBe(true);
    });
  });

  describe('StreamCommandGuard', () => {
    it('deduplicates repeats, reorders out-of-order chunks, and handles safe retries', () => {
      const guard = new StreamCommandGuard();

      // Out-of-order chunk arrives first
      expect(guard.feed({ text: 'world\n', offset: 6, attempt: 1 })).toBe('');
      expect(guard.missing).toBe(1);

      // Missing prefix arrives
      expect(guard.feed({ text: 'hello ', offset: 0, attempt: 1 })).toBe('hello world\n');
      expect(guard.missing).toBe(0);

      // Duplicate chunk is dropped
      expect(guard.feed({ text: 'hello ', offset: 0, attempt: 1 })).toBe('');
      expect(guard.repeats).toBe(1);

      // Retry (attempt 2) repeating already-emitted prefix emits only new suffix
      expect(guard.feed({ text: 'hello world\nnext', offset: 0, attempt: 2 })).toBe('next');
      expect(guard.restarts).toBe(1);
      expect(guard.text).toBe('hello world\nnext');
    });

    it('halts and sets diverged when a retry contradicts emitted text', () => {
      const guard = new StreamCommandGuard();
      expect(guard.feed({ text: 'click 10 20\n', offset: 0, attempt: 1 })).toBe('click 10 20\n');
      expect(guard.feed({ text: 'click 99 99\n', offset: 0, attempt: 2 })).toBe('');
      expect(guard.diverged).toBeTruthy();
    });
  });

  describe('ExecutionKillSwitch', () => {
    it('triggers on double Escape within windowMs and notifies listeners', () => {
      const ks = new ExecutionKillSwitch(1000);
      const listener = vi.fn();
      ks.subscribe(listener);

      expect(ks.onEscape(1000)).toBe(false);
      expect(ks.stopped).toBe(false);

      expect(ks.onEscape(1500)).toBe(true);
      expect(ks.stopped).toBe(true);
      expect(ks.reason).toBe('Esc pressed twice');
      expect(listener).toHaveBeenCalledWith('Esc pressed twice');

      ks.reset();
      expect(ks.stopped).toBe(false);
      expect(ks.reason).toBeNull();
    });

    it('does not trigger if Escape presses are outside windowMs', () => {
      const ks = new ExecutionKillSwitch(500);
      expect(ks.onEscape(1000)).toBe(false);
      expect(ks.onEscape(1600)).toBe(false);
      expect(ks.stopped).toBe(false);
    });
  });

  describe('BrowserAutomation + KillSwitch + ObservationChangeGate integration', () => {
    it('gates unchanged snapshots and aborts immediately when killSwitch triggers', async () => {
      const ks = new ExecutionKillSwitch(1000);
      const gate = new ObservationChangeGate(0.05, 60000);
      const browser = new MockBrowserAutomationAdapter(undefined, ks, gate);

      const session = await browser.open('http://127.0.0.1:8787');
      const obs1 = await browser.snapshot(session.id);
      expect(obs1.changeGate?.keep).toBe(true);
      expect(obs1.changeGate?.reason).toBe('initial');

      const obs2 = await browser.snapshot(session.id);
      expect(obs2.changeGate?.keep).toBe(false);
      expect(obs2.changeGate?.reason).toBe('unchanged');

      ks.trigger('User pressed Esc twice');
      await expect(browser.snapshot(session.id)).rejects.toThrow(/kill switch/i);
    });
  });
});
