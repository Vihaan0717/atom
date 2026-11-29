# AEGIS 3.0 — Phase 9.1.3 Provider Live Test Report

| Provider | Endpoint | HTTP Status | Latency | Final Status |
|---|---|---|---|---|
| **Crossref** | `https://api.crossref.org/works?query=multi-agent+memory&rows=3` | `200` | `8538ms` | `LIVE_AND_VERIFIED` |
| **arXiv** | `https://export.arxiv.org/api/query?search_query=all:multi-agent+memory&start=0&max_results=3` | `200` | `1033ms` | `LIVE_AND_VERIFIED` |
| **OpenAlex** | `https://api.openalex.org/works?search=multi-agent+memory&per-page=3` | `429` | `621ms` | `RATE_LIMITED` (anonymous pool) |
