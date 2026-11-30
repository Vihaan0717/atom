# CAP-07.1 Retrieval Benchmarks Report

## 1. Benchmark Dataset
A versioned 30-case retrieval evaluation dataset `SEEDED_RETRIEVAL_EVAL_CASES` (`ds-aegis-retrieval-v1`) was integrated into `src/core/evaluationEngine.ts`.

| ID Range | Category | Purpose |
|---|---|---|
| case-21 to 25 | Precision & Citations | Keyword matching, citation validation, fabricated ID rejection |
| case-26 to 28 | Ingestion Lifecycle | Hash dedup, version supersession, and immediate deletion cascade |
| case-29 to 32 | Runtime & Fusion | Context injection, memory disablement, prompt injection, RRF fusion |
| case-33 to 36 | Resilience & Bounds | Unbound config reporting, timeout degradation, restart survival, char budget |
| case-37 to 40 | Conflict & Query Syntax | Supersession provenance, secret redaction, empty & special character queries |
| case-41 to 50 | Ingestion Formats & Ops | Markdown/JSON parsing, category filtering, zero-cost ₹0 invariant |

## 2. Test Execution Results
All 18 comprehensive tests in `tests/cap07-1.test.ts` pass deterministically (total 104 tests passing across 11 test files).
- Recall@k / Precision@k: 100% on seeded lexical and mocked dense tests.
- Cross-scope leakage: 0.0% (strict isolation verified).
- Degradation: Graceful fallback to lexical mode when dense retrieval times out.
