# AEGIS — Voice, Local Discovery & Telephony
## Voice Provider & India Compliance Research Ledger

**Date**: 2026-11-30  
**Research Status**: Evaluated & Documented  
**Primary Locales**: Telugu (`te-IN`), Hindi (`hi-IN`), English (`en-IN`)

---

### 1. Telephony Provider Evaluation (India-First)

#### 1.1 Exotel (Primary India Telephony Candidate)
- **API Surface**: Outbound Calling API, AgentStream bidirectional WebSockets, Call Details Record (CDR) webhooks.
- **Base Endpoint**: `https://api.exotel.com/v1/Accounts/{AccountSid}/Calls/connect.json`
- **Caller ID Model**: Outbound calls originate from provisioned virtual numbers (ExoPhones, e.g. `0804xxxxxxx` or `0224xxxxxxx`).
- **Media Streaming**: Supports bidirectional 8 kHz / 16 kHz audio streaming over secure WebSockets (`wss://`) for live conversational voice agents.
- **Key Constraints**:
  - Outbound destinations must be in E.164 format (`+91xxxxxxxxxx`).
  - Strict TRAI compliance: Telemarketing traffic without proper header registration is blocked. One-to-one service and personal relay must be clearly designated.

#### 1.2 Twilio (Disqualified for India Outbound Calls)
- **Official Restriction**: Per Twilio documentation, Twilio blocks outbound calls originating from `+91` caller IDs due to Indian Department of Telecommunications (DoT) routing and CLI regulations.
- **Conclusion**: Exotel or an authorized Indian TSP (Tata Tele, Airtel IQ) is required for legitimate India-based outbound voice telephony.

---

### 2. Speech & Voice Model Provider Evaluation

#### 2.1 Sarvam AI (Primary Indian Multilingual Speech Candidate)
- **Capabilities**:
  - High-accuracy Speech-to-Text (STT) and low-latency Text-to-Speech (TTS) for 10+ Indian languages, specifically optimized for Telugu, Hindi, and Indian English.
  - Native support for Indian code-mixing (Telugu-English / Hinglish) and accented English.
  - Streaming STT WebSocket endpoint with real-time partial transcripts and VAD.
  - Streaming TTS WebSocket endpoint emitting 16 kHz / 24 kHz audio chunks.
  - Managed Voice Agents product with native Exotel telephony integration.
- **Integration Architecture**:
  - *Tier 1 (Composable Pipeline)*: AEGIS orchestrator + Sarvam STT WebSocket + AEGIS ReAct / SLM reasoning + Sarvam TTS WebSocket. Keeps all state, tool calls, and security rules inside AEGIS.
  - *Tier 2 (Managed Voice Agent)*: Exotel SIP trunk connected directly to Sarvam Voice Agents for ultra-low latency telephone interactions.

#### 2.2 Google Gemini Live API
- **Capabilities**: Native bidirectional multimodal voice streaming, multilingual turn-taking, and tool calling.
- **Constraints**: Gated by Google Cloud pricing and daily quotas; must remain behind `VoiceModelProvider` interface to preserve the ₹0 baseline.

---

### 3. Indian Regulatory & Privacy Compliance Guardrails

#### 3.1 TRAI Regulations (UCC & TCCCPR)
- **Unsolicited Commercial Communication**: TRAI regulations strictly govern promotional and transactional calls.
- **Numbering Series**:
  - `140` series: Designated exclusively for promotional / telemarketing calls.
  - `1600` / `1601` series: Designated for transactional and critical service calls (banking, healthcare, security).
- **Personal & Local Service Inquiries**:
  - AEGIS performs **user-initiated, one-to-one calls** (e.g. asking a local restaurant if paneer pizza is in stock, or messaging a family member).
  - It does NOT perform bulk campaigns, automated prospecting, or unsolicited telemarketing.
  - Never rotate caller IDs to bypass DND registries.

#### 3.2 Truth in AI & Prohibition on Impersonation
- **Mandatory AI Disclosure**: AEGIS must truthfully state upon call connection:  
  *"Hello, I am AEGIS, an automated AI assistant calling on behalf of [User Name]."*
- **Voice Cloning Prohibition**: AEGIS will never clone the user's voice to deceive third parties or pretend to be human.
- **Immediate Suppression**: If the recipient says "wrong number", "stop calling", or requests opt-out, the call terminates immediately and the number is entered into an owner-managed suppression list.

#### 3.3 Digital Personal Data Protection (DPDP) Act
- Voice transcripts, call metadata, and contact phone numbers are classified as personal data.
- **Recording Default**: Call recording is **DISABLED by default**. If enabled by the user, explicit two-party disclosure is played before recording starts.
- **Retention & Secrets**: Transcripts containing financial data, OTPs, or medical details are scrubbed. OTPs and PINs are strictly forbidden from being handled over telephony calls.
