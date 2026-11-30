# AEGIS — Adaptive Core & Creative Web Intelligence
## Gap Matrix & Component Reuse Strategy

### 1. Gap Classification

Every capability in the system is evaluated across 6 categories:
1. **Implemented and runtime-wired**: Deployed and reachable via Worker routes or ReAct tools.
2. **Implemented but not runtime-wired**: Code exists but lacks route dispatch or engine invocation.
3. **Available only as test/mock**: Simulated in tests, requiring real adapter implementation.
4. **Architecturally designed but deferred**: Conceptual specifications without full implementation.
5. **Blocked by environment/provider**: Requires explicit external credentials or hardware provisioning.
6. **Genuinely missing**: Not yet designed or implemented.

---

### 2. Subsystem Matrix

| Subsystem / Capability | Current Repository Status | Gap Classification | Action for Adaptive Core |
|---|---|---|---|
| **ReAct Tool Execution** (`ReactToolEngine`) | Implemented with bounds, idempotency, tool approvals, memory injection | **Implemented and runtime-wired** | **Reuse & Extend**: Serve as the core execution primitive for `AgentRuntimeCoordinator`. |
| **Tool Parameter Validation** (`toolRegistry.ts`) | Strict JSON-schema parameter validation | **Implemented and runtime-wired** | **Reuse**: Keep strict validation; ensure Tier 1 SLM outputs conform. |
| **Security Gateway** (`securityGateway.ts`) | Code-level permission checks for 9 agent roles | **Implemented and runtime-wired** | **Reuse**: Retain as absolute security invariant. Cannot be bypassed by skills or models. |
| **Browser Sidecar** (`playwright-bridge.mjs`) | Real Playwright Chromium HTTP bridge on loopback. Endpoints `/open`, `/snapshot`, `/screenshot`, `/close` | **Implemented and runtime-wired** | **Extend**: Add console error capture, network failure tracking, and accessibility tree export to `/snapshot`. |
| **Browser Tool Integration** (`LocalPlaywrightBridgeAdapter`) | Invoked from ReAct tools: `browser.open`, `browser.snapshot`, `browser.screenshot`, `browser.close` | **Implemented and runtime-wired** | **Reuse & Extend**: Expand observation record to fuse semantic, visual, and runtime telemetry. |
| **D1 Knowledge & Memory** (`cap07Repositories.ts`) | FTS5 lexical BM25 search, chunking, versioning, deletion cascades, memory supersession | **Implemented and runtime-wired** | **Reuse**: Integrate directly into `ContextAssembler`. |
| **Hybrid RRF Fusion** (`knowledgeMemoryEngine.ts`) | RRF rank fusion (\(k=60\)), degraded lexical fallback | **Implemented and runtime-wired** | **Reuse**: Core algorithm for multi-source candidate merging. |
| **Dense Vector Retrieval** (`NullVectorSearchStore`) | `NullEmbeddingProvider` & `NullVectorSearchStore` throw `BLOCKED_CONFIGURATION` | **Blocked by environment/provider** | **Keep Honest**: Maintain as blocked until owner provisions Cloudflare Vectorize binding. |
| **Local Model Sidecar Adapter** | Mock & Scripted adapters exist; no authenticated loopback HTTP local SLM sidecar | **Genuinely missing** | **Build (Increment A2)**: Node loopback sidecar client connecting to local llama.cpp / Ollama / vLLM. |
| **Multi-Tier Model Router** | Basic provider selection (`gemini` or `mock`); no multi-tier capability escalation | **Genuinely missing** | **Build (Increment A2)**: ModelRouter with deterministic Tier 0, local SLM Tier 1, cloud Tier 3, and human Tier 4. |
| **Structured Escalation Package** | None; failures abort or pause without structured handoff artifacts | **Genuinely missing** | **Build (Increment A2)**: `EscalationManager` creating compact handoff packages for Antigravity or owner. |
| **Task State Machine Coordinator** | ReAct loop has turns and statuses; missing global task state machine | **Implemented but not runtime-wired** | **Wrap & Adapt (Increment A1)**: `AgentRuntimeCoordinator` wrapping `ReactToolEngine` and `SwarmOrchestrator`. |
| **Experience-to-Learning Pipeline** | Evaluation proposals exist (`/api/evals/proposals`); learning pipeline not automated | **Implemented but not runtime-wired** | **Build (Increment A3)**: Automated episode trace extraction -> candidate lesson -> CAP-06 regression test proposal. |
| **Self-Healing Bounded Ladder** | Ad hoc retries in ReAct; no formal diagnostic -> isolated fix -> verify -> rollback ladder | **Genuinely missing** | **Build (Increment A6)**: Bounded repair ladder with sandbox execution and regression checks. |
| **Creative Web Skills Library** | Basic `design-motion-engineering` exists; modular React, CSS, Bento, Three.js packages absent | **Architecturally designed but deferred** | **Build (Increment A5)**: Curated, versioned, hash-verified skill catalog under `.agents/skills/`. |
