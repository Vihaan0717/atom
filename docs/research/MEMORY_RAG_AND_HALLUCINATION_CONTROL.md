# Memory, RAG & Hallucination Control (CAP-07)

**Status**: Architecture & Verification Spec (`src/core/memoryService.ts`, `failureMemoryService.ts`, `collectiveKnowledgeService.ts`)

## 1. Four-Layer Memory Taxonomy (With Provenance & Isolation)
1. **Working Memory**: Active task/workflow state & tool scratchpads (`tasks`, `workflow_runs`).
2. **Episodic Memory**: Prior task outcomes, test logs, and root-cause failures (`agent_runs`, `FailureMemoryService`).
3. **Semantic Memory**: Verified research findings, source ledger, codebase maps (`MemoryService`, `CollectiveKnowledgeService`).
4. **Procedural Memory**: Owner-approved `SKILL.md` workflows & checklists (`JarvisSkillRouter`).

**Security Invariant**: `finance` domain memory remains strictly isolated to `05 Analyst` (`src/core/memoryService.ts:65-70`), and retrieved external documents are always treated as untrusted data (never auto-promoted to system policy).

## 2. Retrieval Evolution Path (D1 SQLite First)
- **Current State**: `MemoryService.query()` searches an in-memory array using `.toLowerCase().includes(q)`.
- **Next Zero-Cost Step**: Persist `MemoryService` & `FailureMemoryService` into Cloudflare D1 using SQLite **`FTS5` (BM25 lexical search)** for exact IDs, errors, and filenames, paired with metadata filtering (`domain`, `agentId`, `date`).
- **Optional Stage 2 Hybrid Search**: Add **Reciprocal Rank Fusion (`RRF`, `k = 60`)** combining D1 `FTS5` + Cloudflare Vectorize free-tier embeddings if semantic recall benchmarks prove insufficient with lexical + metadata filters alone.

## 3. Multi-Stage Anti-Hallucination & "Controlled Improvement" Controls
- **No Fake IQ Claims**: Writing memories or editing skills improves *procedural accuracy, retrieval precision, and error prevention*, NOT base model weight intelligence (unless a separate offline LoRA/QLoRA/DPO ML project is evaluated with held-out data).
- **Corrective RAG (`CRAG`) + `CoVe`**: Score retrieval confidence (`CORRECT` / `AMBIGUOUS` / `INCORRECT`), plan independent verification checks (`03 Research`, `06 Auditor`), separate confirmed facts from assumptions, and abstain when evidence is absent.
- **Reflexion + Voyager Gate**: Only `06 Auditor` (`verifyCauseAndApprovePrevention`) promotes failure preventions, and only owner approval activates skill evolutions (`SkillEvolutionService`).
