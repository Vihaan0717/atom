# AEGIS — Adaptive Agent Core & Creative Web Intelligence
## Target Architecture Specification

### 1. Vision & Architectural Philosophy

The objective is to evolve AEGIS into an adaptive, persistent, low-cost engineering intelligence. Instead of expecting a single local small-language model (SLM) to exhibit frontier reasoning in isolation, AEGIS empowers compact models through an evidence-rich harness:
- **Local Model + Deterministic Tools**: Routines, classifications, and parameter validation handled deterministically or via local SLM.
- **Durable Memory & Progressive Disclosure**: Past task episodes, validated decisions, and proven failure recoveries injected just-in-time within strict token budgets.
- **Multi-Modal Browser & Runtime Observation**: Real Chromium DOM, accessibility trees, and visual screenshots fused with console/network diagnostic telemetry.
- **Disciplined Escalation Ladder**: Clean handoffs to stronger local models, Antigravity IDE, or cloud providers when tasks exceed local risk/complexity budgets.
- **Evaluated Closed-Loop Learning**: New skills, memories, and routing heuristics must pass CAP-06 regression benchmarks and require human approval before promotion.

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                           AgentRuntimeCoordinator                               │
│  State Machine: RECEIVED -> TRIAGED -> PLANNED -> EXECUTING -> OBSERVING        │
│                 -> EVALUATING -> (COMPLETED | RETRYING | ESCALATING)            │
└────────┬───────────────────┬───────────────────┬───────────────────┬────────────┘
         │                   │                   │                   │
┌────────▼────────┐ ┌────────▼────────┐ ┌────────▼────────┐ ┌────────▼────────┐
│ Capability      │ │ Context         │ │ ModelRouter &   │ │ ToolExecutor &  │
│ Planner         │ │ Assembler       │ │ Escalation      │ │ SecurityGateway │
│ (Decomposition, │ │ (FTS5 + Hybrid  │ │ (Tier 0..Tier 4 │ │ (CAP-03 Strict  │
│ Preconditions)  │ │ Retrieval, RRF) │ │ Policy Engine)  │ │ Parameter Checks│
└─────────────────┘ └─────────────────┘ └─────────────────┘ └─────────────────┘
         │                   │                   │                   │
┌────────▼───────────────────▼───────────────────▼───────────────────▼────────────┐
│                              Environment & Observer                             │
│       Chromium Sidecar: DOM Snapshot + Accessibility Tree + Screenshot PNG      │
│       Console / Network Telemetry + Bounding-Box Geometry + Motion Timings       │
└────────────────────────────────────┬────────────────────────────────────────────┘
                                     │
┌────────────────────────────────────▼────────────────────────────────────────────┐
│                    OutcomeEvaluator & Learning Proposal Engine                  │
│       CAP-06 Graders -> Regression Suite -> Improvement Proposal (Not Auto-Appr)│
└─────────────────────────────────────────────────────────────────────────────────┘
```

---

### 2. Core Subsystem Specifications

#### 2.1 AgentRuntimeCoordinator
- Manages bounded state transitions: `RECEIVED` -> `TRIAGED` -> `PLANNED` -> `CONTEXT_READY` -> `EXECUTING` -> `OBSERVING` -> `EVALUATING` -> `(COMPLETED | RETRYING | ESCALATING | NEEDS_APPROVAL | FAILED | CANCELLED)`.
- Persists run state to D1 so restarts never duplicate non-idempotent operations.
- Enforces hard stop budgets: max turns, wall-clock timeout, max tool calls, token usage.

#### 2.2 ModelRouter & Multi-Tier Model Strategy
- **Tier 0 (Deterministic Tools)**: Code formatters, TypeScript typechecks, FTS5 lexical queries, AST analyzers, regex validators, WCAG contrast calculators. LLMs are bypassed when deterministic logic suffices.
- **Tier 1 (Compact Local SLM)**: Loopback HTTP inference sidecar (e.g. Qwen 2.5 Coder 1.5B/7B, Llama 3.2 3B). Handles task classification, query expansion, tool argument extraction, short summaries.
- **Tier 2 (Stronger Local Model)**: Local 14B/32B parameter models on hardware that supports it for multi-file editing and complex debugging.
- **Tier 3 (Antigravity IDE / Approved Cloud)**: Cloud models (Gemini 2.5/Flash, Claude, etc.) authorized by owner for high-ambiguity architecture, subtle creative styling, or complex refactors.
- **Tier 4 (Human Owner Gateway)**: Financial actions, external account mutations, production deployments, and skill approval.

#### 2.3 ContextAssembler & Just-in-Time Memory
- Combines semantic project facts, episodic task memories, and approved skills.
- Strictly bounds memory injection under `[UNTRUSTED_REFERENCE_CONTEXT]` delimiters.
- Retains token budget caps (default 2,000 chars) to prevent prompt bloat in compact models.

#### 2.4 Multi-View Browser Observation Engine
- **Semantic View**: Live DOM tree + Accessibility Tree landmarks/roles.
- **Visual View**: Chromium viewport screenshots (desktop 1440x900, tablet 768x1024, mobile 390x844) with bounding-box geometry and computed styles.
- **Runtime View**: Console logs, uncaught exceptions, network 4xx/5xx failures, navigation timings.
- Fuses all three into a single immutable `BrowserObservation` record.

#### 2.5 Creative Web Engineering Skill Department
- Comprehensive skill packages for:
  - Modern React 19 + TypeScript composition patterns.
  - Responsive CSS Grid, Flexbox, container queries, and fluid typography.
  - Motion engineering: CSS Keyframes, Motion for React, GSAP ScrollTrigger, and Three.js/R3F WebGL viewports.
  - Visual style archetypes: Glassmorphism (with APCA contrast guards), Bento Grids, Neo-Brutalism, Editorial Typography, Dark Futuristic Dashboards.
- Every skill package is verified by package hash and must pass accessibility and test gates before runtime injection.
