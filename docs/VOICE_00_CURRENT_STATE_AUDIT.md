# AEGIS — Voice, Local Discovery & Telephony Agent
## Current State Audit (Phase VOICE-00)

**Date**: 2026-11-30  
**Repository HEAD**: `b0a16a5311cc699d6a6bbf3e935cfd6d8b0792b4` (Milestone A1 checkpoint)  
**Baseline Health**: 12 test files passing, 109/109 tests green (`npm test`), clean TypeScript check (`tsc --noEmit`), clean production build (`vite build`).

---

### 1. Executive Summary

Workstream **VOICE-01** introduces conversational voice, local intent routing, place discovery, and user-authorized phone calling to AEGIS 3.0.

This audit assesses all existing modules and configurations in the repository to establish exact baseline facts before creating new services or migrations.

---

### 2. Capability Audit & Classification

| Capability / Area | Current Status in Codebase | Classification | Notes & Integration Strategy |
|---|---|---|---|
| **Audio Capture / VAD / STT** | No streaming audio processing or WebSocket audio pipelines in repo | **Not Implemented** | Browser client can capture mic audio via Web Audio API; server-side STT/VAD belongs in sidecar or managed voice provider. |
| **Multilingual Speech (te-IN, hi-IN, en-IN)** | No Telugu/Hindi/English STT/TTS adapters exist | **Not Implemented** | Provider candidate: Sarvam AI (streaming STT/TTS & voice agents) or Google Gemini Live. |
| **Intent Routing (Voice & Local)** | Generic text handling in `JarvisService` and ReAct objective input; no typed intent classification enum | **Partially Implemented** | Build typed `IntentRouter` distinguishing general query, local discovery, place compare, business inquiry, personal call, and emergencies. |
| **Places Discovery (Google / OSM)** | No Google Places API or OpenStreetMap adapter in `src/core/` | **Not Implemented** | Build provider-neutral `PlacesProvider` with field masks, distance calculations, and provenance labels. |
| **Contact Book & Relationship Aliases** | Basic customer/prospect CRM tables exist (`migrations/0005_phase8_growth.sql`); no personal contact book or relationship mapping ("mother", "brother") | **Partially Implemented** | Build `voice_contact_aliases` schema with explicit user-configured relationship labels and phone number confirmation. |
| **Telephony Integration (PSTN / VoIP)** | `IMMUTABLE_DENIED_PERMISSIONS` lists `telephony:outbound_pstn`. Simulated call route exists (`sales:simulate_call`), but no real PSTN provider integration | **Blocked / Not Implemented** | SecurityGateway strictly forbids arbitrary outbound calls. Outbound PSTN calling requires explicit owner approval gate (`AWAITING_APPROVAL`) and legitimate licensed provider (Exotel). |
| **Security & Consent Gateway** | `SecurityGateway` enforces code-level permissions; `IMMUTABLE_DENIED_PERMISSIONS` blocks `telephony:outbound_pstn` and `finance:payment` | **Implemented and Connected** | Personal and business calls MUST require explicit two-stage user confirmation and dedicated call approval tokens (`voice_call_approvals`). |
| **ReAct Tool Engine** | `ReactToolEngine` supports parameter validation, turn limits, tool approvals, and untrusted reference injection | **Implemented and Connected** | Will host new tools: `places.search_nearby`, `places.get_details`, `voice.prepare_call`, `voice.verify_delivery`. |
| **D1 Knowledge & Memory** | `D1KnowledgeMemoryRepository` with FTS5 lexical BM25 search, chunking, versioning, and supersession | **Implemented and Connected** | Stores place discovery runs, call summaries, and user location preferences with provenance. |
| **Evaluation Engine** | `EvaluationEngine` with 50 seeded evaluation cases | **Implemented and Connected** | Will add `ds-aegis-voice-v1` evaluation suite for intent routing, slot extraction, code-switching, and consent verification. |

---

### 3. Critical Security & Regulatory Invariants

1. **Immutable Denial of Telephony**: `securityGateway.ts` includes `'telephony:outbound_pstn'` in `IMMUTABLE_DENIED_PERMISSIONS`. No agent may dial a PSTN call without an explicit, cryptographically validated human owner approval record (`ToolApprovalRecord` / `VoiceCallApproval`).
2. **Indian Telephony Regulations (TRAI)**:
   - Outbound calling in India must use legitimate licensed provider numbering (e.g. Exotel virtual numbers / ExoPhones).
   - Commercial / telemarketing calls are restricted to 140/1600 series. Personal one-to-one message relay must not mimic telemarketing campaigns.
   - Caller ID spoofing is strictly prohibited by TRAI regulations and Indian law.
3. **Data Protection (DPDP 2025/2026)**:
   - Voice audio, transcripts, and contact relationships constitute personal data.
   - Recording is disabled by default. If enabled, explicit two-party disclosure is mandatory.
