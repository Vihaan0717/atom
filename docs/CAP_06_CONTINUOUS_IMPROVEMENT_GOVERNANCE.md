# CAP-06 — Continuous Improvement Governance

## 1. Controlled Flywheel
1. **Observe & Classify**: Capture sanitized failure/regression into `eval_findings`.
2. **Propose**: Create `ImprovementProposal` with baseline hash, hypothesis, and expected metric.
3. **Evaluate**: Run targeted + regression suite against candidate.
4. **Owner Approval**: Protected skills, prompts, permissions, and routing changes require explicit owner approval (`POST /api/evals/proposals/:id/review`) and retain rollback references.
