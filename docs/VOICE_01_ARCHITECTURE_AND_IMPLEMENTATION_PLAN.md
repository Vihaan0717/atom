# AEGIS — Voice, Local Discovery & Telephony Agent
## Architecture and Implementation Plan (Phase VOICE-01)

### 1. Architectural Philosophy

VOICE-01 extends AEGIS 3.0 into a multilingual, voice-first personal executive assistant while maintaining its ₹0 zero-cost baseline and absolute security invariants:
- **India-First Multilingual Support**: Native handling of Telugu (`te-IN`), Hindi (`hi-IN`), Indian English (`en-IN`), and common code-switching patterns (e.g. Telugu-English, Hinglish).
- **Strict Intent Discrimination**: Clear separation between general questions, web research, local place discovery, business inquiry calls, and personal contact message relay.
- **Provider-Neutral Abstractions**: Clean interfaces for Speech-to-Text (`SpeechToTextProvider`), Text-to-Speech (`TextToSpeechProvider`), Places Discovery (`PlacesProvider`), and Telephony (`TelephonyProvider`).
- **Human-in-the-Loop Consent Gates**: Telephony dialing, order commitments, and financial payments cannot be initiated autonomously by agents or prompt instructions.

```
┌───────────────────────────────────────────────────────────────────────────┐
│                        User Voice / Audio Input                           │
│        (Microphone / Streaming Audio WebSocket / Text Fallback)           │
└─────────────────────────────────────┬─────────────────────────────────────┘
                                      │
┌─────────────────────────────────────▼─────────────────────────────────────┐
│                       Voice Session Manager                               │
│        - Voice Activity Detection (VAD)                                   │
│        - Streaming STT (te-IN, hi-IN, en-IN)                              │
│        - Barge-In Interruption Handling & Silence Timeout                 │
└─────────────────────────────────────┬─────────────────────────────────────┘
                                      │
┌─────────────────────────────────────▼─────────────────────────────────────┐
│                   Intent Router & Slot Extractor                          │
│   (GENERAL_QUERY | LOCAL_DISCOVERY | BUSINESS_CALL | PERSONAL_CALL | ...) │
└───────┬─────────────────────────────┼─────────────────────────────┬───────┘
        │                             │                             │
┌───────▼──────────────┐ ┌────────────▼──────────────┐ ┌────────────▼──────────────┐
│  General / RAG Flow  │ │   Places Discovery Flow   │ │   Call & Telephony Flow   │
│ (FTS5 Knowledge Base │ │ (Google Places / OSM API  │ │ (Consent Gate + Script    │
│  & ReactToolEngine)  │ │  + Delivery Pin Verifier) │ │  Verification + Exotel)   │
└──────────────────────┘ └───────────────────────────┘ └───────────────────────────┘
```

---

### 2. Multi-Stage Rollout Plan

To ensure safe and disciplined execution, the implementation is partitioned into 7 progressive stages:

#### Stage VOICE-00: Audit & Regulatory Clearance (Current)
- Complete current state audit, architecture specification, provider compliance research, and test matrix.
- Verify zero regressions on the 109 passing tests.

#### Stage VOICE-01: Intent Router & Local Places Discovery
- Build typed `IntentRouter` (`src/core/voiceIntentRouter.ts`) classifying requests into structured intents:
  - `GENERAL_QUESTION`, `WEB_RESEARCH`, `LOCAL_PLACE_DISCOVERY`, `LOCAL_PLACE_COMPARE`, `BUSINESS_CONTACT_REQUEST`, `PERSONAL_CONTACT_CALL`, `FOOD_DISCOVERY_OR_ORDER`, `HEALTHCARE_DISCOVERY`, `EMERGENCY_OR_URGENT_HELP`.
- Build provider-neutral `PlacesProvider` interface and adapters (`src/core/placesDiscovery.ts`):
  - In-memory mock adapter for deterministic unit/CI testing.
  - Google Places API adapter (Nearby Search, Text Search, Place Details) using field masks.
- Enforce location resolution hierarchy: explicitly stated location -> saved user address -> device GPS (with permission) -> prompt for PIN code / area.
- Add ReAct tools: `places.search_nearby`, `places.get_details`.

#### Stage VOICE-02: Multilingual Conversational Voice Pipeline
- Implement `VoiceSessionManager` (`src/core/voiceSessionManager.ts`) supporting:
  - Streaming audio input, incremental transcription, and streaming TTS.
  - Native barge-in: immediately halt TTS playback upon user speech detection.
  - Multi-language detection and dynamic switching across Telugu (`te-IN`), Hindi (`hi-IN`), and English (`en-IN`).
  - Text-based transcript logging for accessibility and visual audits.

#### Stage VOICE-03: Telephony Provider Integration & Sandbox Calling
- Implement `TelephonyProvider` interface with `ExotelTelephonyAdapter` (`src/core/telephonyProvider.ts`).
- Secure inbound webhook handler for call events: `dialing` -> `ringing` -> `answered` -> `completed` / `busy` / `failed`.
- Enforce that outbound calls can ONLY be dialed to owner-whitelisted test numbers under explicit cryptographic approval tokens.

#### Stage VOICE-04: Personal Contact Message Relay ("Call My Mother")
- Implement `PersonalContactCallService` (`src/core/personalContactService.ts`):
  - Contact alias resolution mapping ("mother" -> verified phone number).
  - Exact message drafting and mandatory read-back for user confirmation.
  - Explicit AI disclosure upon call connection: *"Hello, I am AEGIS, an AI assistant calling on behalf of [User]."*
  - Recipient verification before disclosing private messages.
  - Immediate polite hangup if recipient says wrong person or requests suppression.

#### Stage VOICE-05: Local Business Inquiry Calling
- Implement `BusinessCallService` (`src/core/businessCallService.ts`):
  - Multi-turn telephone inquiries: menu item availability, pricing/taxes, PIN code delivery coverage, and preparation time.
  - Fact extraction and structured read-back to the user with timestamps and confidence tags.

#### Stage VOICE-06: Ordering & Handoff Safeguards
- Prohibit autonomous payments, OTP relay, or credit card transmission.
- Final user approval gate presenting exact line items, tax, delivery fee, and address before any reservation or order commitment is finalized.

---

### 3. D1 Database Schema Evolution (Migration 0011)

To support persistent voice sessions, call audit records, and place discovery caches without duplicating existing data:
```sql
-- Migration 0011: Voice Sessions, Place Snapshots & Telephony Records

CREATE TABLE IF NOT EXISTS voice_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  language_preference TEXT NOT NULL DEFAULT 'en-IN',
  state TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS voice_contact_aliases (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  alias_label TEXT NOT NULL, -- e.g., 'mother', 'brother', 'office'
  contact_name TEXT NOT NULL,
  phone_e164 TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS voice_calls (
  id TEXT PRIMARY KEY,
  task_id TEXT,
  recipient_phone TEXT NOT NULL,
  recipient_type TEXT NOT NULL, -- 'personal' | 'business'
  purpose TEXT NOT NULL,
  approved_message TEXT,
  status TEXT NOT NULL DEFAULT 'awaiting_user_confirmation',
  call_sid TEXT,
  duration_sec INTEGER DEFAULT 0,
  outcome_summary TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS place_search_runs (
  id TEXT PRIMARY KEY,
  query TEXT NOT NULL,
  category TEXT NOT NULL,
  resolved_location TEXT NOT NULL,
  result_count INTEGER NOT NULL DEFAULT 0,
  results_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
```
