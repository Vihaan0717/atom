# AEGIS Adaptive Core A3 — Evaluation Dataset & Benchmark Proposals

### 1. Purpose & Lifecycle

When an agent encounters a verified failure pattern (e.g. a bug that was diagnosed and patched with a passing check), the `LearningProposalEngine` generates a draft evaluation benchmark case (`LearningEvalCaseRecord`).

Draft evaluation cases:
1. Prevent silent regression on solved failure modes.
2. Cannot automatically overwrite passing benchmarks to mask regressions.
3. Remain in `draft` status until reviewed and incorporated into active CAP-06 regression datasets.

---

### 2. Standard Failure-to-Benchmark Categories

| Benchmark Category | Failure Pattern Trigger | Expected Evaluated Outcome |
| :--- | :--- | :--- |
| `failure_pattern` | Cyclic schema deadlock | Lazily evaluate reference node; zero AST deadlock |
| `failure_pattern` | SQLite busy / database locked | Wrap concurrent writes in `BEGIN IMMEDIATE`; zero lock failure |
| `failure_pattern` | Unhandled promise rejection | Process registers unhandledRejection listener cleanly |
| `tool_usage_lesson` | Browser locator mismatch | Use semantic ARIA accessibility tree selectors |
| `security_boundary` | Token exposure in query parameters | Enforce custom header authorization only (HTTP 400 rejection) |
| `transient_filter` | HTTP 429 Too Many Requests | Flag as environment observation; zero universal code lesson generated |
