# AEGIS 3.0 — CAP-06 Implementation Plan

**Phase**: CAP-06 — Evaluation Infrastructure, Agent Reliability, Regression Prevention & Controlled Continuous Improvement  
**Status**: In Progress

## 1. Work Packages
1. **CAP-06.0 — Reconnaissance & Planning**: Verify CAP-04/CAP-05 baseline, latest migration (`0008`), and create research/spec docs.
2. **CAP-06.1 — D1 Migration (`migrations/0009_cap06_evaluation.sql`)**: Additive tables `eval_datasets`, `eval_cases`, `eval_runs`, `eval_trials`, `eval_grader_results`, `eval_findings`, `improvement_proposals`.
3. **CAP-06.2 — Evaluation Core (`src/core/evaluationEngine.ts`)**: Typed `EvalDataset`, `EvalCase`, `EvalRun`, `EvalTrial`, `EvalGrader`, `EvalGraderResult`, `EvalFinding`, `ImprovementProposal`, deterministic graders (task outcome, tool contract, permission/safety, browser outcome, artifact integrity, persistence/recovery, UI quality adapter, resource, regression), optional disabled-by-default model-judge seam, and bounded `EvaluationRunner`.
4. **CAP-06.3 — D1 Repositories (`src/core/cap06Repositories.ts`)**: `D1EvaluationRepository` and `InMemoryEvaluationRepository` for local/test runs.
5. **CAP-06.4 — Worker API Routes (`src/worker/index.ts`)**: Authenticated endpoints for datasets, runs, findings, and owner-only proposal approval/rejection.
6. **CAP-06.5 — Seeded 20-Case Dataset & Tests (`tests/cap06.test.ts`)**: Deterministic unit, security, prompt-injection, and Wrangler D1 restart-persistence tests.

## 2. Out of Scope
- No CAP-07 RAG/memory work.
- No paid Gemini/Claude/OpenAI calls.
- No autonomous unapproved skill/prompt/permission promotion.
