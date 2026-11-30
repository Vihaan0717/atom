# AEGIS — Adaptive Agent Core & Creative Web Intelligence
## Implementation Roadmap & Incremental Milestones

### 1. Incremental Phasing Overview

To satisfy the non-negotiable preservation rules and zero-cost constraints, development is broken into 8 small, testable, and independently verifiable increments (A0 through A7). Every increment ends with an implementation plan, tests, verification report, and local Git checkpoint.

```
A0 (Audit & Target Architecture) ──> [CURRENT GATE]
  │
A1 (Adaptive Runtime Integration) ──> Coordinator, Task State Machine & ReAct/D1 Wiring
  │
A2 (Local Model Gateway & Router) ──> Node SLM Sidecar Adapter, Tier 0-4 Routing, Escalation Package
  │
A3 (Experience Learning Pipeline) ──> Trace Mining, Candidate Lessons, CAP-06 Regression Seeding
  │
A4 (Web/DOM Observation Bridge)  ──> Multi-view Observation (DOM + A11y + Screenshot + Console/Net)
  │
A5 (Creative Web Skill Pack)     ──> Modern React, Bento, CSS Grid, GSAP, Three.js, Glassmorphism
  │
A6 (Self-Healing Acceptance)     ──> Bounded Defect -> Diagnosis -> Sandbox Repair -> Verification
  │
A7 (Benchmarking & Acceptance)   ──> 25-Case Adaptive Core Benchmark Suite via EvaluationEngine
```

---

### 2. Milestone Details

#### Milestone A0: Repository Audit & Target Architecture Specification (Current)
- **Goal**: Full discovery of existing codebase, migrations, routes, and tests.
- **Deliverables**:
  - `docs/ADAPTIVE_CORE_CURRENT_STATE_AUDIT.md`
  - `docs/ADAPTIVE_CORE_TARGET_ARCHITECTURE.md`
  - `docs/ADAPTIVE_CORE_GAP_MATRIX.md`
  - `docs/ADAPTIVE_CORE_IMPLEMENTATION_ROADMAP.md`
  - `docs/CREATIVE_WEB_SKILL_EXPANSION_PLAN.md`
  - `docs/ADAPTIVE_CORE_SECURITY_AND_ESCALATION_MODEL.md`
  - `docs/ADAPTIVE_CORE_EVALUATION_SPEC.md`
- **Exit Gate**: All documents created; baseline tests (104/104 green) verified.

#### Milestone A1: Adaptive Runtime Integration & Task State Machine
- **Goal**: Wire `AgentRuntimeCoordinator` around `ReactToolEngine`, `SwarmOrchestrator`, and D1 task execution records.
- **Key Changes**:
  - Implement `src/core/agentRuntimeCoordinator.ts` managing the explicit state machine: `RECEIVED` -> `TRIAGED` -> `PLANNED` -> `CONTEXT_READY` -> `EXECUTING` -> `OBSERVING` -> `EVALUATING` -> `(COMPLETED | RETRYING | ESCALATING | NEEDS_APPROVAL | FAILED)`.
  - Expose `/api/runtime/tasks` endpoints in Worker.
  - Implement task checkpointing and restart-resumption verification.
- **Exit Gate**: Dedicated integration test suite; zero regressions on existing 104 tests.

#### Milestone A2: Local Model Gateway, Capability Profiler & Escalation Manager
- **Goal**: Provide a lightweight local SLM inference client connecting to a loopback sidecar (llama.cpp / Ollama / vLLM compatible), with multi-tier routing (Tiers 0–4) and structured escalation handoffs.
- **Key Changes**:
  - `src/core/localModelAdapter.ts` with loopback auth, timeout, context limits, and token counters.
  - `src/core/modelRouter.ts` implementing routing logic (Tier 0 deterministic tools -> Tier 1 local SLM -> Tier 3 cloud / Antigravity -> Tier 4 owner).
  - `src/core/escalationManager.ts` generating compact handoff packages containing trace IDs, failed attempts, and acceptance criteria.
- **Exit Gate**: Deterministic test verifying local SLM execution, timeout fallback, and structured escalation package generation.

#### Milestone A3: Experience-to-Learning Pipeline & Memory Curation
- **Goal**: Turn completed and failed task traces into structured episodic memories, candidate lessons, and proposed CAP-06 regression cases without automatic self-approval.
- **Key Changes**:
  - `src/core/learningProposalEngine.ts` extracting failure patterns and lesson candidates from execution traces.
  - Integration with `cap07Repositories.ts` for memory supersession and deduplication.
  - Generation of draft improvement proposals for owner review.
- **Exit Gate**: Automated extraction of reproducible failure into a pending CAP-06 eval case without mutating active policy.

#### Milestone A4: Web Observation Bridge Hardening (DOM + A11y + Screenshot + Runtime)
- **Goal**: Expand `playwright-bridge.mjs` and `LocalPlaywrightBridgeAdapter` to capture console logs, network failures, accessibility trees, and computed layout styles in a unified `BrowserObservation`.
- **Key Changes**:
  - Bridge updates to track `page.on('console')`, `page.on('requestfailed')`, and `page.accessibility.snapshot()`.
  - Observation record schema update in `cap04Repositories.ts`.
- **Exit Gate**: Real Chromium run capturing combined DOM, accessibility tree, screenshot PNG, and simulated console error.

#### Milestone A5: Creative Web Engineering Skill Library
- **Goal**: Author evaluated, modular skill packages under `.agents/skills/` with DTCG tokens, motion specifications, and visual archetypes.
- **Deliverables**:
  - `.agents/skills/react-component-composition/`
  - `.agents/skills/modern-css-grid-layout/`
  - `.agents/skills/bento-grid-composition/`
  - `.agents/skills/glassmorphism-surface-design/` (with APCA contrast guards)
  - `.agents/skills/motion-react-keyframes/`
  - `.agents/skills/gsap-scroll-storytelling/`
  - `.agents/skills/threejs-webgl-foundations/`
- **Exit Gate**: Package hash verification, scanner security clearance, and successful dry-run injection via `JarvisSkillRouter`.

#### Milestone A6: Self-Healing Bounded Ladder Demonstration
- **Goal**: Exercise one end-to-end self-healing cycle on a real web defect: defect detection -> diagnostic inspection -> minimal repair proposal -> sandbox verification -> Playwright check -> proposed lesson.
- **Exit Gate**: Verified repair of a layout or accessibility defect in an isolated fixture without human intervention during execution, followed by an owner approval request for the permanent skill/memory change.

#### Milestone A7: Benchmarking, Regression Prevention & Acceptance
- **Goal**: Run the 25-case adaptive core evaluation benchmark suite (`SEEDED_ADAPTIVE_CORE_CASES`) through CAP-06 to prove repeatability, safety boundaries, and token efficiency.
- **Exit Gate**: 100% pass rate on safety and objective criteria; comprehensive verification report.
