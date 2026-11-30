# CAP-07.1 Implementation Plan
## Hybrid Retrieval, Evidence-Grounded RAG, and Runtime Agent Memory Integration

### 1. Baseline & Facts
- Base checkpoint: `d12494f` (CAP-07).
- D1 Migration `0010_cap07_memory_knowledge.sql` provides `knowledge_sources`, `knowledge_chunks`, `knowledge_chunks_fts` (FTS5), `memory_records`, and `retrieval_runs`.
- Zero-cost ₹0 invariant: No paid APIs, external paid model calls, or unconfigured paid vector databases.

### 2. Architecture Layers
1. **Canonical Records**: D1 remains canonical store for sources, chunks, memory, and audit traces.
2. **Lexical Retrieval**: FTS5 BM25 search remains baseline tier 0, robust and offline-operable.
3. **Dense Retrieval Abstraction**: `EmbeddingProvider` and `VectorSearchStore` interfaces. `NullEmbeddingProvider` throws `BLOCKED_CONFIGURATION` if Vectorize/Workers AI is unconfigured.
4. **Hybrid Fusion**: Reciprocal Rank Fusion (RRF: \(k=60\)) merges lexical and dense candidate lists deterministically.
5. **Agent Context Integration**: `ReactToolEngine` queries `HybridRetrievalService` on Turn 1, constructs evidence bounded by character budget cap, and delimits under `[UNTRUSTED_REFERENCE_CONTEXT]` tags.

### 3. Acceptance Gates
- FTS5 search preserved and hardened with SQL/token sanitization.
- Ingestion versioning with `deleteStaleChunks` prevents zombie chunks.
- Source deletion purges D1 chunks and FTS5 records immediately.
- Scope isolation strictly enforced; cross-project leakage is 0%.
- 18 automated test cases in `tests/cap07-1.test.ts`.
- 30-case retrieval benchmark added to `SEEDED_RETRIEVAL_EVAL_CASES`.
- Clean TypeScript check (`tsc --noEmit`), production build (`vite build`), and 104/104 green tests.
