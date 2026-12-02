# AEGIS VOICE-02 — Jarvis Voice & Local Discovery Integration Plan

**Date**: 2026-12-02  
**Git Base**: `8e800b6` (`master`)  
**Mode**: Integration & implementation on top of VOICE-01 (no duplicate agents or DB tables)  

---

### 1. Existing VOICE-01 Audit & Reuse Map

| Component | Existing File | Role in VOICE-02 |
| :--- | :--- | :--- |
| **Multilingual Intent Router** | `src/core/voiceIntentRouter.ts` | Classifies `te-IN`, `hi-IN`, `en-IN` utterances into 12 intents |
| **Places Discovery** | `src/core/placesDiscovery.ts` | Nearby search, Haversine distance, honest delivery PIN check |
| **D1 Voice Repositories** | `src/core/voiceRepositories.ts` + `0011_voice_places_telephony.sql` | Persists `voice_sessions`, `voice_contact_aliases`, `voice_calls`, `place_search_runs` |
| **Security Gateway** | `src/core/securityGateway.ts` | Enforces immutable denial on autonomous `telephony:outbound_pstn` |

---

### 2. New VOICE-02 Modules

1. **`src/core/voiceSessionManager.ts`**:
   - `SpeechToTextProvider` & `TextToSpeechProvider` interfaces + `MockSpeechProvider`.
   - `VoiceSessionManager` with `te-IN` / `hi-IN` / `en-IN` language switching, turn-taking, and `interruptSpeaking()` barge-in.
2. **`src/core/telephonyProvider.ts`**:
   - `TelephonyProvider` interface + `MockTelephonyProvider` (Exotel-compatible seam).
   - `TelephonyConsentGate`: requires explicit owner `consentToken` before any outbound dial.
   - `PersonalContactCallWorkflow` & `RestaurantEnquiryWorkflow` with mandatory AI identity disclosure and honest outcome reporting.
