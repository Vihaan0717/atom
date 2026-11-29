# CAP-07 — Memory & RAG Research Ledger

**Access Date**: 2026-11-29

| # | Title / Source | Org / Authors | Type | Review Depth | Key Finding & AEGIS Decision |
|---|---|---|---|---|---|
| 1 | Cloudflare D1 SQL & FTS5 | Cloudflare Docs | Official Docs | Consulted | FTS5 virtual tables supported in D1; keep canonical data in relational tables. |
| 2 | Contextual Retrieval | Anthropic (2024) | Technical Article | Consulted | Combine lexical BM25 + semantic retrieval with RRF; avoid mandatory LLM contextualization on every chunk. |
| 3 | Mem0 (`arXiv:2504.19413`) | Mem0 Authors (2025) | Preprint | Abstract/Metadata | Selective fact extraction & supersession over raw transcript dumping. |
| 4 | BGE-M3 (`arXiv:2402.03216`) | BAAI (2024) | Preprint | Abstract/Metadata | Dense/hybrid candidate; deferred in Tier 0 offline CPU-only baseline. |
