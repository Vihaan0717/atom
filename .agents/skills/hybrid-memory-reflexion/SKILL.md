---
name: hybrid-memory-reflexion
description: Hybrid BM25/Vector RRF retrieval over SQLite/D1, GraphRAG entity links, Reflexion failure memory, Voyager skill curation, and Progressive Disclosure token efficiency for Memory (Agent 08) and Commander (Agent 02).
---

# Hybrid DBMS/RAG, Progressive Disclosure & Reflexion Learning

## Target Agents
- **08 Memory**, **02 Commander**, **01 JARVIS**

## 1. Progressive Disclosure & Prompt/KV Caching
Grounded in **Anthropic Agent Skills** & **Prompt/KV Caching** research:
1. **Level 1 (Discovery)**: Keep only compact skill `name` + `description` in always-on context.
2. **Level 2 (Activation)**: Inject full `SKILL.md` only when semantic/keyword routing matches the task.
3. **Level 3 (Deep Reference)**: Load supplementary checklists/scripts only when executed.
4. **Cache-Friendly Prompt Ordering**: Place immutable instructions and design/security tokens first as a stable prefix, keeping volatile task inputs at the tail.

## 2. Hybrid DBMS + RAG Retrieval (SQLite / D1)
- Combine **sparse lexical matching (SQLite `FTS5` / BM25)** for exact IDs, symbols, and errors with **dense semantic vectors** where available.
- Merge rankings using **Reciprocal Rank Fusion (RRF)**: `score(d) = sum(1 / (k + rank_m(d)))` with smoothing constant `k = 60`.
- Apply **GraphRAG** entity-relationship links (agent -> task -> artifact -> failure -> verified prevention) for cross-project reasoning while enforcing strict namespace and finance-domain isolation.

## 3. Reflexion & Voyager Closed-Loop IQ Growth
1. Record concrete build/test/API failures in `FailureMemoryService` (`OBSERVED`).
2. Store concise verbal self-reflections (`CAUSE_PROPOSED`) and require **06 Auditor** review (`PREVENTION_APPROVED`).
3. Curate proven patterns into reusable versioned `SKILL.md` modules only via owner-approved skill governance.
