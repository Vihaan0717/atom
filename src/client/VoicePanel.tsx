import React, { useEffect, useRef, useState } from 'react';
import { BrowserMicController, type MicState } from './voiceMicController';

export interface VoicePanelProps {
  onTranscriptSubmit?: (text: string) => void;
}

export const VoicePanel: React.FC<VoicePanelProps> = ({ onTranscriptSubmit }) => {
  const controllerRef = useRef<BrowserMicController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = new BrowserMicController();
  }

  const [micState, setMicState] = useState<MicState>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fallbackText, setFallbackText] = useState('');

  useEffect(() => {
    // Cleanup tracks on unmount; never auto-start capture on mount
    return () => {
      controllerRef.current?.cancelCapture();
      controllerRef.current?.stopPlayback();
    };
  }, []);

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
    setMicState(controllerRef.current!.getState());
  };

  const handleFallbackSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fallbackText.trim()) return;
    onTranscriptSubmit?.(fallbackText.trim());
    setFallbackText('');
  };

  return (
    <section aria-label="Jarvis Voice Controls" className="voice-panel">
      <div role="status" aria-live="polite" data-testid="mic-status">
        Microphone: <strong>{micState}</strong>
      </div>

      {errorMessage && (
        <div role="alert" data-testid="mic-error">
          {errorMessage}
        </div>
      )}

      <div className="voice-controls">
        <button
          type="button"
          onClick={handleStart}
          disabled={micState === 'listening'}
          aria-pressed={micState === 'listening'}
        >
          Push to Talk
        </button>
        <button type="button" onClick={handleStop} disabled={micState !== 'listening'}>
          Stop
        </button>
        <button type="button" onClick={handleCancel}>
          Cancel
        </button>
      </div>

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
