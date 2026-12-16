/**
 * ObservationChangeGate — Change-gated, timestamped observation filter with heartbeat fallback.
 *
 * Inspired by Freefall's `capture/gate.py`: avoids flooding LLM planners or evaluators
 * with identical DOM/screen observations while guaranteeing a fresh heartbeat observation
 * after `heartbeatMs` so the agent never acts on a stale view.
 */

export interface ChangeGateResult {
  keep: boolean;
  changed: boolean;
  score: number;
  reason: 'initial' | 'changed' | 'heartbeat' | 'unchanged';
}

export class ObservationChangeGate {
  private lastSignature: string | null = null;
  private lastBytes: Uint8Array | null = null;
  private lastKeptAtMs: number | null = null;

  constructor(
    private readonly threshold = 0.02,
    private readonly heartbeatMs = 2000
  ) {
    if (threshold < 0) {
      throw new RangeError('threshold must be >= 0');
    }
    if (heartbeatMs <= 0) {
      throw new RangeError('heartbeatMs must be > 0');
    }
  }

  /**
   * Check a text/DOM snapshot. Score is normalized character-level difference ratio in [0, 1].
   */
  checkText(snapshot: string, nowMs: number): ChangeGateResult {
    const score = this.lastSignature === null ? 1 : normalizedTextDiff(this.lastSignature, snapshot);
    const changed = this.lastSignature === null || score >= this.threshold;
    const heartbeat = this.lastKeptAtMs === null || nowMs - this.lastKeptAtMs >= this.heartbeatMs;
    const keep = changed || heartbeat;

    let reason: ChangeGateResult['reason'] = 'unchanged';
    if (this.lastSignature === null) {
      reason = 'initial';
    } else if (changed) {
      reason = 'changed';
    } else if (heartbeat) {
      reason = 'heartbeat';
    }

    if (keep) {
      this.lastSignature = snapshot;
      this.lastKeptAtMs = nowMs;
    }

    return { keep, changed, score, reason };
  }

  /**
   * Check a numeric/pixel frame buffer. Score is mean absolute difference normalized to [0, 1].
   */
  checkFrame(frame: Uint8Array, nowMs: number): ChangeGateResult {
    const score = this.lastBytes === null ? 1 : meanAbsDiffNormalized(this.lastBytes, frame);
    const changed = this.lastBytes === null || score >= this.threshold;
    const heartbeat = this.lastKeptAtMs === null || nowMs - this.lastKeptAtMs >= this.heartbeatMs;
    const keep = changed || heartbeat;

    let reason: ChangeGateResult['reason'] = 'unchanged';
    if (this.lastBytes === null) {
      reason = 'initial';
    } else if (changed) {
      reason = 'changed';
    } else if (heartbeat) {
      reason = 'heartbeat';
    }

    if (keep) {
      this.lastBytes = new Uint8Array(frame);
      this.lastKeptAtMs = nowMs;
    }

    return { keep, changed, score, reason };
  }

  reset(): void {
    this.lastSignature = null;
    this.lastBytes = null;
    this.lastKeptAtMs = null;
  }
}

function normalizedTextDiff(a: string, b: string): number {
  if (a === b) return 0;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 0;
  const minLen = Math.min(a.length, b.length);
  let diffs = Math.abs(a.length - b.length);
  for (let i = 0; i < minLen; i++) {
    if (a.charCodeAt(i) !== b.charCodeAt(i)) {
      diffs++;
    }
  }
  return diffs / maxLen;
}

function meanAbsDiffNormalized(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length) return 1;
  if (a.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    sum += Math.abs(a[i] - b[i]);
  }
  return sum / (a.length * 255);
}
