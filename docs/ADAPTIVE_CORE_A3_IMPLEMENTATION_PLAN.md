# AEGIS Adaptive Core A3 — Experience-to-Learning Pipeline & Memory Curation
## Implementation Plan

### 1. Preflight Audit Summary & Baseline Verification

1. **Git Status & Ancestry**:
   - Current commit HEAD: `b309263` (Adaptive Core A2: Hardware-Aware Local Model Gateway, Sidecar & Multi-Tier Router).
   - Direct ancestry verified: `b0a16a5` (A1 Task Coordinator), `b9bba7b` (CAP-07.1 Hybrid Retrieval), `d12494f` (CAP-07 Knowledge/Memory), `1f725da` (CAP-06 Eval), and earlier checkpoints.
   - Working tree clean.

2. **Hardware & Model Environment State**:
   - AMD Ryzen 7 4800H (8C/16T), 16GB RAM (~6.3GB free), Windows 11.
   - Ollama / live local daemon: Not installed or running (`BLOCKED_CONFIGURATION`).
   - A3 operates in local-first, zero-paid-API mode using deterministic adapters, with live local models marked conditionally blocked as required by invariant.

3. **Connection Check: Coordinator to ModelRouter / Local Adapter**:
   - In A1, `AgentRuntimeCoordinator` directly dispatches tasks into `ReactToolEngine`, which in turn uses the configured `AIProviderAdapter` (`MockModelAdapter`, `ScriptedModelAdapter`, or `GeminiModelAdapter`).
   - In A2, `ModelRouter` and `LocalModelGateway` were developed with unit and sidecar test suites, but runtime dispatch inside `AgentRuntimeCoordinator` was not yet wired to dynamically route through `ModelRouter`.
   - **A3 Action**: Connect `ModelRouter` into `AgentRuntimeCoordinator` and hook the completed/failed execution events into the governed `LearningProposalEngine`.

4. **Retained Systems & Invariants**:
   - Reuses CAP-07 `KnowledgeMemoryRepository` and CAP-06 `EvaluationRepository`.
   - Reuses CAP-02 `SkillPersistenceRepository` for hash-bound skill promotion gates.
   - Reuses `SecurityGateway` for immutable permission checks (`security:modify_policy`, `finance:payment`, etc.).
   - Zero-Cost Operation: Absolutely zero paid Gemini or external API calls.

---

### 2. Architecture & Stage Pipeline

```
Task Execution Trace (AgentRuntimeCoordinator)
       │
       ▼
[Stage 1: Evidence & Outcome Normalization]
       │
       ▼
[Stage 2: Secret, Token & PII Redaction Filter]
       │
       ▼
[Stage 3: Pattern Extraction & Cause/Symptom Discrimination]
       │
       ▼
[Stage 4: Candidate Lesson & Proposal Generation]
       │
       ▼
[Stage 5: Canonicalization, Deduplication & Contradiction Detection]
       │
       ▼
[Stage 6: Draft Memory, Regression Case, or Skill Proposal Creation]
       │
       ▼
[Stage 7: CAP-06 Evaluation & Verification Gate]
       │
       ▼
[Stage 8: Owner Review & Governed Promotion (CAP-07 Memory / CAP-02 Skills)]
       │
       ▼
[Stage 9: Scope-Isolated Retrieval into Future Tasks]
```

---

### 3. Database Schema (Migration 0012: `0012_adaptive_core_a3_learning.sql`)

Tables:
1. `learning_experience_events`: Captures immutable, redacted post-task execution outcomes.
2. `learning_proposals`: Governs candidate lessons through formal lifecycle states.
3. `learning_contradictions`: Tracks supersession and contradictions between old and new lessons.
4. `learning_eval_cases`: Draft regression benchmarks proposed from verified failure patterns.

---

### 4. Promotion Lifecycle State Machine

```
DRAFT ──► REDACTED ──► EVIDENCE_CHECKED ──► REPRODUCTION_PENDING ──► VERIFIED ──► EVALUATION_PENDING ──► APPROVAL_PENDING ──► APPROVED ──► ACTIVE
  │                                                                                                             │
  └───────────────────────────────► REJECTED / SUPERSEDED / EXPIRED / CONTRADICTED ◄────────────────────────────┘
```

- **Ordinary Episodic Records**: Automatically written if redacted and scoped.
- **Candidate Lessons**: Generated automatically but marked unverified until evidence checks pass.
- **Skill Proposals**: Inactive by default; require CAP-02 scan, content-hash binding, and human owner sign-off.
- **Evaluation Cases**: Added as drafts; require approval before entering active test regression suites.

---

### 5. Test & Acceptance Strategy

1. Redaction of API keys, Bearer tokens, phone numbers, and secrets.
2. Deterministic lesson generation from verified failure/fix sequences.
3. Transient errors (timeouts, 429s) flagged as environment observations, not universal fixes.
4. Idempotent storage (duplicate events produce zero duplicate records).
5. Cross-project isolation: Project A cannot retrieve Project B's scoped lesson.
6. Malicious prompt injection in retrieved memory cannot override `SecurityGateway`.
7. Worker restart persistence and clean recovery.
8. Measurable improvement verified via CAP-06 evaluation suite without regressions.
