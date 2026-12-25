# ATOM — Milestone 01 Baseline Audit

**Date:** 2026-12-25  
**Repository:** `https://github.com/Vihaan0717/atom.git`  
**Branch:** `master`  
**HEAD:** `79505b3b15b0cb9d32f4aaa575b44bfee2a6f970`  
**Uncommitted Pre-Existing Files:** `docs/VOICE_02_2_POST_COMMIT_ACCEPTANCE_AUDIT.md`

---

## 1. Environment Verification (Phase Zero)

| Component | Observed Value |
| :--- | :--- |
| **OS** | Windows workstation (non-VM) |
| **Node.js** | `v26.13.0` |
| **npm** | `11.20.0` |
| **Ollama** | `0.40.22` |
| **Local Model** | `qwen3:1.7b` (`8f68893c685c`, `1.4 GB`) |
| **Cloudflare Config** | `wrangler.toml` present (D1/Workers bindings) |

---

## 2. Architecture & Runtime Findings

1. **Memory Implementations**:
   - `src/core/memoryFirstRecall.ts` — **In-memory `Map` only** (`DISCONNECTED_FROM_RUNTIME`); does not survive process restarts and is not wired into `AgentRuntimeCoordinator` or `LocalActionRunner`.
   - `src/core/knowledgeMemoryEngine.ts` + `src/core/cap07Repositories.ts` — D1-backed FTS5 knowledge & memory (`IMPLEMENTED_UNIT_TESTED_ONLY` in local unit tests; requires D1 binding).
   - `src/core/memoryService.ts` — Task/memory service (`IMPLEMENTED_UNIT_TESTED_ONLY`).
2. **Runtime & Routing**:
   - `src/core/agentRuntimeCoordinator.ts` — Orchestrates task execution, `ModelRouter`, `ReactToolEngine`, and `LearningProposalEngine`, but `MemoryFirstRecall` is not yet wired in front of model inference.
   - `src/core/localActionRunner.ts` + `src/cli/aegisLocalCli.ts` — Direct `127.0.0.1:11434` (`qwen3:1.7b`, `think: false`) workstation runner; currently has no persistent memory-first recall.
3. **Agent Registry Discrepancy**:
   - `AGENTS.md` mandates **9 permanent logical agents** (`jarvis`, `commander`, `research`, `developer`, `analyst`, `auditor`, `automation`, `memory`, `document`).
   - `src/core/agentRegistry.ts` (line 90) contains a **10th entry**: `id: 'business_development'`.
   - **Recommendation**: Deprecate or migrate `business_development` into a governed skill/workflow stage under `analyst`/`commander` in a dedicated cleanup milestone; do not silently delete it in Milestone 01.

---

## 3. Capability Classification

| Capability | Classification |
| :--- | :--- |
| `MemoryFirstRecall` (in-memory `Map`) | `DISCONNECTED_FROM_RUNTIME` |
| `evaluateSafeArithmetic` | `IMPLEMENTED_AND_INDEPENDENTLY_VERIFIED` |
| `KnowledgeMemoryEngine` / `cap07Repositories.ts` | `IMPLEMENTED_UNIT_TESTED_ONLY` |
| `LocalActionRunner` + `aegisLocalCli.ts` | `PARTIALLY_IMPLEMENTED` (no persistent memory-first gate) |
| `FastDecider` / `ObservationChangeGate` / `StreamCommandGuard` / `ExecutionKillSwitch` | `IMPLEMENTED_UNIT_TESTED_ONLY` |
| `liveVoice03_3E2E.test.ts` (baseline `npm test` run) | `PARTIALLY_IMPLEMENTED` (failed: `RETRYING` vs `COMPLETED`) |
