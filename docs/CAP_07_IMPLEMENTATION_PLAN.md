# AEGIS 3.0 — CAP-07 Implementation Plan

**Phase**: CAP-07 — Persistent Agent Memory, Knowledge Ingestion, Hybrid RAG & Evidence Grounding  
**Status**: In Progress

## 1. Work Packages
1. **CAP-07.0 — Reconnaissance & Planning**: Inspect existing `memoryService.ts`, `failureMemoryService.ts`, `evaluationEngine.ts`, and `0009` migrations.
2. **CAP-07.1 — D1 Migration (`migrations/0010_cap07_memory_knowledge.sql`)**: `knowledge_sources`, `knowledge_chunks`, `knowledge_chunks_fts` (FTS5), `memory_records`, `retrieval_runs`.
3. **CAP-07.2 — Ingestion & FTS5 (`src/core/knowledgeMemoryEngine.ts`, `src/core/cap07Repositories.ts`)**: SHA-256 deduplication, structural chunking, secret redaction, FTS5 lexical search, `EmbeddingProvider`/`VectorIndex` interfaces (Tier 0 lexical baseline; Tier 1/2 dense/hybrid modular & deferred when no paid/local embedding server is configured).
4. **CAP-07.3 — Evidence Grounding & Memory Lifecycle**: Citation validation, abstention, untrusted evidence boundary, scope isolation, supersession, and deletion cleanup.
5. **CAP-07.4 — Worker APIs & ReAct Tools**: `/api/knowledge/*`, `/api/memory/*`, and `knowledge.search` / `memory.search` tools in `toolRegistry.ts`.
6. **CAP-07.5 — 30-Case CAP-07 Eval Suite & Wrangler D1 Restart Verification**: `tests/cap07.test.ts`, `npx tsc --noEmit`, `npm run build`, `npm test`, and local Wrangler D1 + FTS5 + restart test.
