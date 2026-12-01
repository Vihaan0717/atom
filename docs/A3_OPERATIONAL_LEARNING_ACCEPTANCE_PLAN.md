# AEGIS A3 — Operational Learning Acceptance Plan

**Date**: 2026-12-02  
**Git Base**: `2cd396b` (`master`)  
**Mode**: Operational integration & acceptance gate (no duplicate learning engine, no new DB tables)  

---

### 1. Existing Service Mapping & Connection Status

| Lifecycle Stage | Existing AEGIS Component | File Path | Status |
| :--- | :--- | :--- | :--- |
| **Task & Creative Execution** | `AgentRuntimeCoordinator` + `CreativeSiteGenerator` | `src/core/agentRuntimeCoordinator.ts`, `src/core/creativeSiteGenerator.ts` | **Implemented** |
| **Local Inference & Thinking** | `OllamaLocalModelAdapter` (`qwen3:1.7b`, `think: false`) | `src/core/localModelGateway.ts` | **Implemented** |
| **Experience Capture & Redaction** | `LearningProposalEngine` + `RedactionFilter` | `src/core/learningProposalEngine.ts` | **Implemented** |
| **Durable Persistence** | `D1LearningRepository` + Migration `0012` | `src/core/learningRepositories.ts`, `migrations/0012_adaptive_core_a3_learning.sql` | **Implemented** |
| **Memory Promotion & Retrieval** | `HybridRetrievalService` + `D1KnowledgeMemoryRepository` | `src/core/knowledgeMemoryEngine.ts`, `src/core/cap07Repositories.ts` | **Implemented** |
| **Evaluation & Graders** | `EvaluationEngine` (CAP-06) | `src/core/evaluationEngine.ts` | **Implemented** |
| **Skill & Security Governance** | `SecurityGateway` + CAP-02 approval gates | `src/core/securityGateway.ts`, `src/core/cap02Repositories.ts` | **Implemented** |

---

### 2. Acceptance Test Strategy (`tests/a3OperationalAcceptance.test.ts`)

1. **Phase 1 (Experience Capture)**: Capture sanitized experience from A2.2 creative-site task with secrets/PII redacted.
2. **Phase 2 (Candidate Lessons)**: Propose `tool_usage_lesson` / `failure_pattern` without auto-promoting to universal skill.
3. **Phase 3 (Baseline vs. Candidate Replay)**: Compare baseline vs. lesson-assisted execution on a second landing page, measuring valid spec rate, latency, and tokens.
4. **Phase 4 (Governance & Isolation)**: Verify deduplication, contradiction/supersession, cross-scope isolation, untrusted memory handling, and CAP-02 skill approval gates.
5. **Phase 5 (Bounded Recovery)**: Detect invalid `CreativeSiteSpec`, retrieve verified lesson, apply bounded fix, re-validate, and record outcome.
6. **Phase 6 (D1 Restart Persistence)**: Execute against SQLite/D1, re-instantiate `D1LearningRepository` on the same DB, and verify all records, hashes, and unapproved states survive.
