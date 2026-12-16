/**
 * ExecutionKillSwitch — Instant human-override & double-Escape kill switch.
 *
 * Inspired by Freefall's `safety/killswitch.py`:
 * Allows immediate, deterministic halting of active agent loops, voice sessions,
 * or browser automation when the user presses Escape twice within `windowMs`
 * or triggers an explicit abort.
 */

export type KillSwitchListener = (reason: string) => void;

export class ExecutionKillSwitch {
  private lastEscAtMs: number | null = null;
  private isStopped = false;
  private stopReason: string | null = null;
  private listeners = new Set<KillSwitchListener>();

  constructor(private readonly windowMs = 1000) {
    if (windowMs <= 0) {
      throw new RangeError('windowMs must be > 0');
    }
  }

  get stopped(): boolean {
    return this.isStopped;
  }

  get reason(): string | null {
    return this.stopReason;
  }

  /**
   * Record an Escape key-down event at `nowMs`. Returns true if this triggered the kill switch.
   */
  onEscape(nowMs: number): boolean {
    if (this.lastEscAtMs !== null && nowMs >= this.lastEscAtMs && nowMs - this.lastEscAtMs <= this.windowMs) {
      this.trigger('Esc pressed twice');
      this.lastEscAtMs = null;
      return true;
    }
    this.lastEscAtMs = nowMs;
    return false;
  }

  trigger(reason: string): void {
    if (!this.isStopped) {
      this.isStopped = true;
      this.stopReason = reason;
      for (const listener of this.listeners) {
        listener(reason);
      }
    }
  }

  reset(): void {
    this.isStopped = false;
    this.stopReason = null;
    this.lastEscAtMs = null;
  }

  subscribe(listener: KillSwitchListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
