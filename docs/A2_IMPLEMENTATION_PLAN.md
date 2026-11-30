# AEGIS Adaptive Core A2 — Implementation Plan
## Local Model Gateway, Hardware-Aware Routing & Escalation

**Checkpoint**: Following b0a16a5 (A1), with parent b9bba7b (CAP-07.1)  
**Host Context**: AMD Ryzen 7 4800H (8C/16T), 16GB RAM (~6.3GB free), AMD Radeon Graphics, Windows 11  
**Ollama Status**: Uninstalled / Not Running (`BLOCKED_CONFIGURATION` for live execution; 100% deterministic & sidecar contract verified)  
**Budget**: ₹0 Baseline, Zero-Paid API by default

---

### 1. Architectural Strategy & Phased Execution

Milestone A2 advances AEGIS 3.0 from single-adapter inference to an auditable, hardware-aware, multi-tier intelligence routing architecture:
1. **Tier 0 — Deterministic**: Validators, linters, searches, calculators, non-LLM tools, FTS5 knowledge search. Zero model cost, zero token latency.
2. **Tier 1 — Small Local Model (SLM)**: Fast classification, summarization, query expansion, routine low-risk work.
3. **Tier 2 — Stronger Local Model**: High-difficulty coding, multi-step planning, tool-calling when RAM/VRAM permits. (Optional at runtime; if absent, records `tier_unavailable` and falls back or escalates).
4. **Tier 3 — Approved External Cloud / Antigravity**: Explicitly authorized cloud provider or structured human-operated Antigravity handoff package. Disabled by default.
5. **Tier 4 — Human Owner**: Unambiguous human gate for financial, destructive, privileged, legal or out-of-bounds tasks.

---

### 2. Core Implementation Phases

#### Phase 1: Local Model Gateway Abstraction (`src/core/localModelGateway.ts`)
- Provider-neutral contract (`LocalModelGateway`, `LocalModelProviderAdapter`).
- `OllamaLocalModelAdapter` implementing:
  - Documented Ollama HTTP chat API (`/api/chat` with `stream: false`).
  - Standardized tool definitions and function call extraction.
  - JSON Schema structured outputs.
  - Timeout management via `AbortController` and typed cancel errors.
  - Latency, token count, and model load telemetry.
- Interface seam for `LlamaCppLocalModelAdapter` without premature implementation.

#### Phase 2: Secure Node.js Local Sidecar (`src/sidecar/localModelSidecar.ts`)
- Standalone Node.js HTTP server binding strictly to `127.0.0.1`.
- Authentication via session-generated Bearer token.
- Allowed routes:
  - `GET /health`: Checks sidecar and upstream Ollama status.
  - `GET /models`: Lists locally installed models and profiles.
  - `GET /capabilities`: Reports hardware resource profile and tier readiness.
  - `POST /chat`: Validates schema, rate limits (single generation concurrency), routes to Ollama, normalizes output.
  - `POST /cancel`: Aborts active generation.
  - `GET /metrics`: Generation latency, token counters, error frequencies.
- Security enforcement:
  - Rejects non-loopback bindings.
  - Rejects missing or invalid Bearer tokens.
  - Validates request body size (< 512KB).
  - Never proxies arbitrary URLs, shell commands, or model downloads.
  - Prevents CORS permissiveness.

#### Phase 3: Hardware-Aware Model Inventory & Capability Registry (`src/core/modelCapabilityRegistry.ts`)
- Typed profiles: `ModelProfile`, `HostResourceProfile`, `ModelAvailability`.
- Reads installed models only; never automatically pulls or deletes models.
- Hardware-aware candidate recommendations:
  - Recommends lightweight SLMs (e.g. Qwen2.5-Coder:1.5B/3B, Qwen2.5:3B/7B) tailored to 16GB RAM constraints.
  - Declares 30B+ models incompatible or hazardous for the current host memory headroom.

#### Phase 4: Adaptive Multi-Tier Model Router (`src/core/modelRouter.ts`)
- Full 5-tier evaluation logic: Tier 0 $\to$ Tier 1 $\to$ Tier 2 $\to$ Tier 3 $\to$ Tier 4.
- Checks task complexity, risk classification, tool requirements, previous failure counts, and provider availability.
- When Tier 2 is needed but unavailable, explicitly marks `tier_unavailable` and falls back or escalates to Tier 3 (if allowed) or Tier 4.
- Generates structured, auditable `RoutingDecision`.

#### Phase 5: Evidence-Based Escalation Manager (`src/core/escalationManager.ts`)
- Emits structured, compact handoff packages containing objective, acceptance criteria, error traces, citations, and forbidden actions.
- Formats Antigravity handoff reports without assuming an autonomous external API.

#### Phase 6: Verification & Testing Suite (`tests/adaptiveCoreA2.test.ts`)
- Unit tests for registry, routing tiers, fallback paths, and handoff packages.
- Sidecar security tests: loopback binding, auth rejection, concurrency limits.
- End-to-end integration with `AgentRuntimeCoordinator` and `SecurityGateway`.
- Verification report documenting all findings, test results, and live model status (`BLOCKED_CONFIGURATION`).
