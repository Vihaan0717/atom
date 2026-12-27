/**
 * AEGIS VOICE-02.2 — Browser Push-to-Talk Microphone & Playback Controller
 * - Explicit user-initiated push-to-talk (never auto-starts on load)
 * - Cleans up MediaStream tracks on stop/cancel
 * - Prevents stale sessions via sessionSeq
 * - Supports real playback stop on barge-in
 */

export type MicState = 'idle' | 'requesting_permission' | 'listening' | 'denied' | 'unavailable' | 'error';

export interface MediaDevicesLike {
  getUserMedia(constraints: MediaStreamConstraints): Promise<{
    getTracks(): Array<{ stop(): void }>;
  }>;
}

export interface PlaybackHandle {
  stop(): void;
}

export class BrowserMicController {
  private state: MicState = 'idle';
  private activeStream: { getTracks(): Array<{ stop(): void }> } | null = null;
  private activePlayback: PlaybackHandle | null = null;
  private sessionSeq = 0;

  constructor(private readonly mediaDevices?: MediaDevicesLike) {}

  public getState(): MicState {
    return this.state;
  }

  public getSessionSeq(): number {
    return this.sessionSeq;
  }

  public async startCapture(): Promise<{ ok: boolean; sessionSeq: number; error?: string }> {
    this.stopPlayback();
    this.stopCapture();

    const seq = ++this.sessionSeq;
    const devices = this.mediaDevices ?? (typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined);
    if (!devices) {
      this.state = 'unavailable';
      return { ok: false, sessionSeq: seq, error: 'Microphone API unavailable.' };
    }

    this.state = 'requesting_permission';
    try {
      const stream = await devices.getUserMedia({ audio: true });
      if (seq !== this.sessionSeq) {
        // Stale session: immediately release tracks
        stream.getTracks().forEach((t) => t.stop());
        return { ok: false, sessionSeq: seq, error: 'Stale microphone session cancelled.' };
      }
      this.activeStream = stream;
      this.state = 'listening';
      return { ok: true, sessionSeq: seq };
    } catch (err) {
      const name = (err as Error)?.name || '';
      this.state = name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' ? 'unavailable' : 'error';
      return { ok: false, sessionSeq: seq, error: (err as Error).message };
    }
  }

  public stopCapture(): void {
    if (this.activeStream) {
      this.activeStream.getTracks().forEach((t) => t.stop());
      this.activeStream = null;
    }
    if (this.state === 'listening' || this.state === 'requesting_permission') {
      this.state = 'idle';
    }
  }

  public cancelCapture(): void {
    this.sessionSeq++;
    this.stopCapture();
  }

  public registerPlayback(handle: PlaybackHandle): void {
    this.stopPlayback();
    this.activePlayback = handle;
  }

  public unregisterPlayback(handle: PlaybackHandle): void {
    if (this.activePlayback === handle) {
      this.activePlayback = null;
    }
  }

  public hasActivePlayback(): boolean {
    return this.activePlayback !== null;
  }

  public stopPlayback(): boolean {
    if (this.activePlayback) {
      this.activePlayback.stop();
      this.activePlayback = null;
      return true;
    }
    return false;
  }
}
