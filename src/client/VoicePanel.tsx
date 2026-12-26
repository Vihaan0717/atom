import React, { useEffect, useRef, useState } from 'react';
import { BrowserMicController, type MicState } from './voiceMicController';
import { MockSpeechProvider, VoiceSessionManager } from '../core/voiceSessionManager';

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

export interface VoicePanelProps {
  onTranscriptSubmit?: (text: string) => void;
}

export const VoicePanel: React.FC<VoicePanelProps> = ({ onTranscriptSubmit }) => {
  const controllerRef = useRef<BrowserMicController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = new BrowserMicController();
  }

  const sessionRef = useRef<VoiceSessionManager | null>(null);
  if (!sessionRef.current) {
    const speech = new MockSpeechProvider();
    sessionRef.current = new VoiceSessionManager(speech, speech);
  }

  const [micState, setMicState] = useState<MicState>('idle');
  const [processing, setProcessing] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [responseText, setResponseText] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fallbackText, setFallbackText] = useState('');

  useEffect(() => {
    return () => {
      controllerRef.current?.cancelCapture();
      controllerRef.current?.stopPlayback();
    };
  }, []);

  const processUtterance = async (text: string) => {
    setProcessing(true);
    setTranscript(text);
    try {
      const turn = await sessionRef.current!.handleUserTurn(text);
      const reply = `Routed intent: ${turn.route.intent} (${turn.activeLanguage})`;
      setResponseText(reply);
      const ttsResult = await sessionRef.current!.speakResponse(reply, turn.activeLanguage, 'jarvis');
      if (ttsResult.audioData && ttsResult.audioData.byteLength > 0 && typeof Audio !== 'undefined' && typeof URL !== 'undefined') {
        const blobUrl = URL.createObjectURL(new Blob([new Uint8Array(ttsResult.audioData)], { type: 'audio/wav' }));
        const audio = new Audio(blobUrl);
        audio.onended = () => URL.revokeObjectURL(blobUrl);
        await audio.play().catch(() => URL.revokeObjectURL(blobUrl));
      }
      onTranscriptSubmit?.(text);
    } finally {
      setProcessing(false);
    }
  };

  const handleStart = async () => {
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
