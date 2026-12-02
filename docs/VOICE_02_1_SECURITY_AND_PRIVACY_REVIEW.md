# AEGIS VOICE-02.1 — Security & Privacy Review

1. **Single-Use Consent Binding (`ConsentTokenManager`)**:
   - Every outbound call token is bound to exact `recipientPhone` and `scriptedMessage`, expires in 120s, and is invalidated immediately upon consumption (replay denied).
2. **Untrusted Voice/Transcript Data**:
   - Transcripts and caller replies cannot bypass `SecurityGateway` (`telephony:outbound_pstn` remains an immutable denial for autonomous agents).
3. **DPDP 2025 Compliance**:
   - `recordingEnabled` defaults to `false` (`0` in D1 `voice_calls`). No raw audio is persisted.
