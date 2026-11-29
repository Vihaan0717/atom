# CAP-06 — Evaluation Research & Benchmarks Ledger

**Access Date**: 2026-11-29  
**Note**: Sources below were consulted for methodology and design principles. They do not prove AEGIS itself works.

| # | Title / Source | Org / Authors | Type | Review Depth | Key Finding & AEGIS Decision |
|---|---|---|---|---|---|
| 1 | Demystifying evals for AI agents | Anthropic (2026-01-09) | Technical Article | Consulted | Separate tasks, trials, and graders; grade outcomes not brittle paths; separate capability vs regression evals. |
| 2 | Evaluate agent workflows | OpenAI Docs | Official Docs | Consulted | Trace grading for model/tool/guardrail/handoff workflows; keep AEGIS provider-neutral. |
| 3 | Inspect | UK AISI / Meridian Labs | Framework Docs | Consulted | Composable datasets, solvers, scorers, limits, and early stopping; reference only. |
| 4 | From benchmarks to deployment (`10.1007/s10462-026-11571-0`) | Akhunzada et al. (2026) | Peer-reviewed Survey | Abstract/Metadata | Benchmark scores do not guarantee production readiness. |
| 5 | Judging LLM-as-a-Judge (`arXiv:2306.05685`) | Zheng et al. (2023) | Preprint/Paper | Abstract/Metadata | Position, verbosity, and self-preference bias motivate deterministic-first grading and order swapping. |
| 6 | WebArena (`arXiv:2307.13854`) | Zhou et al. (2023) | Paper | Abstract/Metadata | State-based evaluation of web tasks over click sequences. |
