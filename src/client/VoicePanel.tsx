import React, { useEffect, useRef, useState } from 'react';
import { BrowserMicController, type MicState } from './voiceMicController';
import {
  MockSpeechProvider,
  VoiceSessionManager,
  type TextToSpeechProvider,
} from '../core/voiceSessionManager';
import type { AgentVoiceProfile } from '../core/agentVoiceProfiles';
import type { SupportedVoiceLanguage } from '../core/voiceIntentRouter';
import type { AgentId } from '../core/types';

export type VoiceConversationState =
  | 'idle'
  | 'requesting_microphone'
  | 'listening'
  | 'processing_audio'
  | 'transcribing'
  | 'transcript_ready'
  | 'reasoning'
  | 'synthesizing'
  | 'speaking'
  | 'interrupted'
  | 'completed'
  | 'failed'
  | 'cancelled';

export class BackendTtsProvider implements TextToSpeechProvider {
  readonly providerId = 'backend_sarvam_tts_proxy';

  constructor(private readonly endpoint = '/api/voice/tts') {}

  async synthesize(text: string, language: SupportedVoiceLanguage, signal?: AbortSignal) {
    return this.synthesizeWithProfile(text, language, undefined, signal);
  }

  async synthesizeWithProfile(
    text: string,
    language: SupportedVoiceLanguage,
    voiceProfile?: AgentVoiceProfile,
    signal?: AbortSignal
  ) {
    if (signal?.aborted) {
      return { audioBytes: 0, durationMs: 0, cancelled: true };
    }
    try {
      const res = await fetch(this.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          language,
          agentId: voiceProfile?.agentId,
        }),
        signal,
      });
      if (!res.ok) {
        throw new Error(`TTS backend error: HTTP ${res.status}`);
      }
      const audioData = new Uint8Array(await res.arrayBuffer());
      if (signal?.aborted) {
        return { audioBytes: 0, durationMs: 0, cancelled: true };
      }
      return {
        audioBytes: audioData.byteLength,
        durationMs: Math.max(200, text.length * 40),
        cancelled: false,
        speakerHint: voiceProfile?.speakersByLanguage[language],
        audioData,
      };
    } catch (err) {
      if (signal?.aborted || (err as Error).name === 'AbortError') {
        return { audioBytes: 0, durationMs: 0, cancelled: true };
      }
      throw err;
    }
  }
}

export async function playAudioBytes(
  audioData: Uint8Array,
  controller?: BrowserMicController
): Promise<void> {
  if (audioData.byteLength === 0 || typeof Audio === 'undefined' || typeof URL === 'undefined') {
    return;
  }
  const blobUrl = URL.createObjectURL(new Blob([new Uint8Array(audioData)], { type: 'audio/wav' }));
  const audio = new Audio(blobUrl);
  let cleaned = false;
  let handle: { stop: () => void };
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    controller?.unregisterPlayback(handle);
    URL.revokeObjectURL(blobUrl);
  };
  handle = {
    stop: () => {
      audio.pause();
      audio.currentTime = 0;
      cleanup();
    },
  };
  controller?.registerPlayback(handle);
  audio.onended = cleanup;
  audio.onerror = cleanup;
  try {
    await audio.play();
  } catch (err) {
    cleanup();
    throw err;
  }
}

export interface VoicePanelProps {
  onTranscriptSubmit?: (text: string) => void;
  agentId?: AgentId;
  ttsProvider?: TextToSpeechProvider;
}

export const VoicePanel: React.FC<VoicePanelProps> = ({
  onTranscriptSubmit,
  agentId = 'jarvis',
  ttsProvider,
}) => {
  const controllerRef = useRef<BrowserMicController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = new BrowserMicController();
  }

  const sessionRef = useRef<VoiceSessionManager | null>(null);
  if (!sessionRef.current) {
    const stt = new MockSpeechProvider();
    const tts = ttsProvider ?? new BackendTtsProvider();
    sessionRef.current = new VoiceSessionManager(stt, tts);
  }

  const [micState, setMicState] = useState<MicState>('idle');
  const [processing, setProcessing] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [responseText, setResponseText] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fallbackText, setFallbackText] = useState('');

  const synthesisGenerationRef = useRef(0);
  const synthesisAbortRef = useRef<AbortController | null>(null);

  const invalidatePendingSynthesis = () => {
    synthesisGenerationRef.current += 1;
    synthesisAbortRef.current?.abort();
    synthesisAbortRef.current = null;
  };

  useEffect(() => {
    return () => {
      invalidatePendingSynthesis();
      controllerRef.current?.cancelCapture();
      controllerRef.current?.stopPlayback();
    };
  }, []);

  const processUtterance = async (text: string) => {
    const generation = ++synthesisGenerationRef.current;
    synthesisAbortRef.current?.abort();
    const abortController = new AbortController();
    synthesisAbortRef.current = abortController;

    setProcessing(true);
    setErrorMessage(null);
    setTranscript(text);
    try {
      const turn = await sessionRef.current!.handleUserTurn(text);
      if (generation !== synthesisGenerationRef.current || abortController.signal.aborted) {
        return;
      }
      const reply = `Routed intent: ${turn.route.intent} (${turn.activeLanguage})`;
      setResponseText(reply);
      const ttsResult = await sessionRef.current!.speakResponse(
        reply,
        turn.activeLanguage,
        agentId,
        abortController.signal
      );
      if (ttsResult.cancelled || generation !== synthesisGenerationRef.current || abortController.signal.aborted) {
        return;
      }
      if (ttsResult.audioData && ttsResult.audioData.byteLength > 0) {
        await playAudioBytes(ttsResult.audioData, controllerRef.current ?? undefined).catch(() => undefined);
      }
      onTranscriptSubmit?.(text);
    } catch (err) {
      if (generation === synthesisGenerationRef.current && !abortController.signal.aborted) {
        setErrorMessage((err as Error).message || 'Speech synthesis failed.');
      }
    } finally {
      if (synthesisAbortRef.current === abortController) {
        synthesisAbortRef.current = null;
      }
      setProcessing(false);
    }
  };

  const handleStart = async () => {
    invalidatePendingSynthesis();
    setErrorMessage(null);
    const res = await controllerRef.current!.startCapture();
    setMicState(controllerRef.current!.getState());
    if (!res.ok && res.error) {
      setErrorMessage(res.error);
    }
  };

  const handleStop = () => {
    controllerRef.current!.stopCapture();
    setMicState(controllerRef.current!.getState());
  };

  const handleCancel = () => {
    invalidatePendingSynthesis();
    controllerRef.current!.cancelCapture();
    controllerRef.current!.stopPlayback();
    setMicState(controllerRef.current!.getState());
    setProcessing(false);
  };

  const handleFallbackSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fallbackText.trim()) return;
    const text = fallbackText.trim();
    setFallbackText('');
    await processUtterance(text);
  };

  return (
    <section aria-label="Jarvis Voice Controls" className="voice-panel">
      <div role="status" aria-live="polite" data-testid="mic-status">
        Microphone: <strong>{micState}</strong> {processing ? '(Processing...)' : ''}
      </div>

      {errorMessage && (
        <div role="alert" data-testid="mic-error">
          {errorMessage}
        </div>
      )}

      <div className="voice-controls">
        <button type="button" onClick={handleStart} disabled={micState === 'listening'} aria-pressed={micState === 'listening'}>
          Push to Talk
        </button>
        <button type="button" onClick={handleStop} disabled={micState !== 'listening'}>
          Stop
        </button>
        <button type="button" onClick={handleCancel}>
          Cancel
        </button>
      </div>

      {transcript && <p data-testid="voice-transcript">You: {transcript}</p>}
      {responseText && <p data-testid="voice-response">Jarvis: {responseText}</p>}

      <form onSubmit={handleFallbackSubmit}>
        <label htmlFor="voice-text-fallback">Text fallback</label>
        <input
          id="voice-text-fallback"
          type="text"
          value={fallbackText}
          onChange={(e) => setFallbackText(e.target.value)}
          placeholder="Type a request if microphone is unavailable..."
        />
        <button type="submit">Send</button>
      </form>
    </section>
  );
};
