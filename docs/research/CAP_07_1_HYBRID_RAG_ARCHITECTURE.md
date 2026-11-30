# CAP-07.1 Hybrid RAG Architecture & Research Ledger

## 1. Provider-Independent 4-Layer Architecture
```
┌────────────────────────────────────────────────────────┐
│                   Agent Execution                      │
│       ReactToolEngine / SwarmOrchestrator              │
│       Injected Context: [UNTRUSTED_REFERENCE_CONTEXT]  │
└───────────────────────────▲────────────────────────────┘
                            │ (Bounded token/char budget)
┌───────────────────────────┴────────────────────────────┐
│               HybridRetrievalService                   │
│         Reciprocal Rank Fusion (RRF k=60)              │
│         Explicit Mode: lexical | dense | hybrid        │
└─────────────┬────────────────────────────┬─────────────┘
              │ (FTS5 BM25)                │ (Vectors)
┌─────────────▼─────────────┐┌─────────────▼─────────────┐
│    Lexical Provider       ││     Dense / Vector Store   │
│     Cloudflare D1 FTS5    ││   NullProvider (Blocked)   │
│   (Always available, ₹0)  ││   (Optional Vectorize)    │
└───────────────────────────┘└───────────────────────────┘
```

## 2. Ingestion & Versioning Lifecycle
- Deduplication: SHA-256 hash match on identical scope returns existing source idempotently (`deduplicated: true`).
- New version ingestion increments source version, writes new chunks, and purges stale chunks from older versions (`deleteStaleChunks`).
- Complete source deletion marks source `status = 'deleted'`, purges chunks from `knowledge_chunks` and deletes entries from `knowledge_chunks_fts`.

## 3. Security & Prompt Injection Defenses
- All retrieved evidence is wrapped in `[UNTRUSTED_REFERENCE_CONTEXT]` and individual `[UNTRUSTED_EVIDENCE]` blocks.
- Retrieved documents are treated as untrusted data; they cannot alter agent instructions or grant permissions.
- Secret tokens (e.g., `Bearer`, `AIzaSy`) are redacted prior to persistence and chunking.
