/**
 * StreamCommandGuard — Idempotent, ordered streaming delta guard.
 *
 * Inspired by Freefall's `brain/stream_guard.py`:
 * When a model stream reconnects, retries, or delivers chunks out of order,
 * `StreamCommandGuard` ensures each streamed command/text delta is emitted
 * at most once, in order, and halts (`diverged`) if a retry contradicts
 * text that was already emitted.
 */

export interface StreamDelta {
  text: string;
  offset: number;
  attempt: number;
}

const MAX_PENDING_CHUNKS = 256;

export class StreamCommandGuard {
  private emittedText = '';
  private currentAttempt = 0;
  private got = '';
  private pending = new Map<number, string>();

  public repeats = 0;
  public reordered = 0;
  public restarts = 0;
  public diverged: string | null = null;

  get text(): string {
    return this.emittedText;
  }

  get missing(): number {
    return this.pending.size;
  }

  /**
   * Feed either a plain string delta (passed through directly) or a positioned `StreamDelta`.
   * Returns only the newly contiguous text to emit.
   */
  feed(chunk: string | StreamDelta): string {
    if (this.diverged !== null) {
      return '';
    }

    if (typeof chunk === 'string') {
      this.got += chunk;
      return this.emit();
    }

    if (chunk.attempt < this.currentAttempt) {
      this.repeats++;
      return '';
    }

    if (chunk.attempt > this.currentAttempt) {
      if (this.currentAttempt > 0) {
        this.restarts++;
      }
      this.currentAttempt = chunk.attempt;
      this.got = '';
      this.pending.clear();
    }

    const offset = chunk.offset;
    const text = chunk.text;

    if (offset < 0) {
      return this.stop('Chunk arrived with a negative offset.');
    }

    const end = offset + text.length;
    const have = this.got.length;

    if (end <= have) {
      if (this.got.slice(offset, end) !== text) {
        return this.stop('The same part of the reply arrived with different text.');
      }
      this.repeats++;
      return '';
    }

    if (offset > have) {
      const existing = this.pending.get(offset);
      if (existing !== undefined) {
        if (existing !== text) {
          return this.stop('The same part of the reply arrived with different text.');
        }
        this.repeats++;
        return '';
      }
      if (this.pending.size >= MAX_PENDING_CHUNKS) {
        return this.stop('Too many chunks arrived out of order.');
      }
      this.pending.set(offset, text);
      this.reordered++;
      return '';
    }

    // offset <= have < end: overlaps or extends contiguous prefix
    const overlap = have - offset;
    if (overlap > 0 && this.got.slice(offset) !== text.slice(0, overlap)) {
      return this.stop('Overlapping chunk disagreed with previously received text.');
    }

    this.got += text.slice(overlap);
    this.drainPending();
    return this.emit();
  }

  private drainPending(): void {
    let progressed = true;
    while (progressed) {
      progressed = false;
      for (const [offset, text] of Array.from(this.pending.entries())) {
        const have = this.got.length;
        if (offset > have) continue;
        this.pending.delete(offset);
        const end = offset + text.length;
        if (end <= have) {
          if (this.got.slice(offset, end) !== text) {
            this.stop('Buffered chunk disagreed with contiguous text.');
            return;
          }
          continue;
        }
        const overlap = have - offset;
        if (overlap > 0 && this.got.slice(offset) !== text.slice(0, overlap)) {
          this.stop('Buffered overlapping chunk disagreed with contiguous text.');
          return;
        }
        this.got += text.slice(overlap);
        progressed = true;
      }
    }
  }

  private emit(): string {
    const compareLen = Math.min(this.got.length, this.emittedText.length);
    if (this.got.slice(0, compareLen) !== this.emittedText.slice(0, compareLen)) {
      return this.stop('New attempt diverged from already-emitted text.');
    }
    if (this.got.length <= this.emittedText.length) {
      return '';
    }
    const delta = this.got.slice(this.emittedText.length);
    this.emittedText = this.got;
    return delta;
  }

  private stop(reason: string): string {
    this.diverged = reason;
    return '';
  }
}
