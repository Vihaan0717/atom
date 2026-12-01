# AEGIS A3 — Experience-to-Skill Evidence Model

### 1. Evidence-Grounded Learning Principle
A lesson is never promoted solely because an LLM generated it. Every promoted lesson in AEGIS requires:
1. **Provenance**: Originating `taskId`, `executionId`, `experienceId`, and `evidenceRefs`.
2. **Redaction**: Zero secrets, API keys, Bearer tokens, or PII (`RedactionFilter.redact`).
3. **Reproducibility & Evaluation**: Verified fix or repeated successful pattern, graded by deterministic CAP-06 checks.
4. **Governed Promotion**:
   - `failure_pattern` / `tool_usage_lesson` $\to$ `VERIFIED` $\to$ `APPROVAL_PENDING` $\to$ `ACTIVE` (CAP-07 memory).
   - `skill_proposal` $\to$ Blocked from `ACTIVE` without CAP-02 `promotedTargetId` and owner approval.
   - `LearningEvalCaseRecord` $\to$ Quarantined as `draft` until reviewed.
