# AEGIS Adaptive Core A2.1 — Live Local Inference Acceptance Report

**Date**: 2026-11-30  
**Repository**: AEGIS 3.0 (Cloudflare Worker, D1 SQLite, ReAct Engine, Vite)  
**Evaluated Git Base**: `ddfe9fd` (A3 experience-to-learning checkpoint, built on `b309263` [A2] and `b0a16a5` [A1])  
**Overall Acceptance Status**: **`BLOCKED_OWNER_ACTION_REQUIRED`**  

---

### 1. Executive Summary & Findings

In accordance with strict operating invariants:
- **Zero-Cost Baseline**: Zero paid cloud calls, Gemini calls, or external model API calls were initiated.
- **No Autonomous Modification**: No software installations or model weight downloads were initiated without explicit owner consent.
- **Hardware & Daemon Audit**: Ollama executable is **not installed** in PATH, no Ollama process is active, and TCP port 11434 fails connection.
- **Architecture Readiness**:
  - `ModelRouter` is now directly wired into `AgentRuntimeCoordinator`'s triage and planning stages, recording structured routing decisions in task lifecycle records.
  - `TransportClassifier` and `ProviderCircuitBreaker` (`src/core/networkCircuitBreaker.ts`) are implemented and verified, preventing endless retry loops on transport failures.
  - Sidecar process (`src/sidecar/localModelSidecar.ts`) verified: strictly loopback-bound (`127.0.0.1`), authenticated via Bearer token, single-generation concurrency lock, with non-throwing graceful fallback when Ollama is offline.
  - All 154 unit and integration tests across 16 test suites pass cleanly (`npm test`).

Because Ollama is not present on the host, live inference cannot proceed autonomously and stops cleanly at **`BLOCKED_OWNER_ACTION_REQUIRED`**.

---

### 2. Measured Host Profile (Re-Audited)

- **Operating System**: Microsoft Windows 11 Home Single Language (64-bit)
- **CPU**: AMD Ryzen 7 4800H with Radeon Graphics (8 Cores, 16 Logical Processors)
- **Physical Memory**: 16,168,544 KB visible (~15.4 GB), **5,892,572 KB free physical (~5.6 GB)**
- **Virtual Memory / Commit**: 19,445,344 KB total, 6,242,184 KB free
- **GPU / Acceleration**: AMD Radeon(TM) Graphics (Integrated UMA, 512 MB dedicated VRAM reported by driver 31.0.12014.6)
  - *Note*: As dedicated VRAM is 512 MB (UMA shared), local inference will run via CPU/DirectML/Vulkan offloading into system RAM.
- **Disk Free Space (C:)**: 395,739,291,648 bytes (~368 GB free)
- **Node.js**: v26.13.0 | **npm**: 11.20.0
- **Ollama Status**:
  - `ollama` command: Not found in PATH.
  - Active Ollama process: None.
  - `http://127.0.0.1:11434`: Connection refused (`TcpTestSucceeded: False`).

---

### 3. Owner Action Checklist (To Activate Live Local Inference)

To activate live local inference in AEGIS, please perform the following one-time owner setup:

1. **Install Ollama for Windows**:
   - Official installer: [https://ollama.com/download/windows](https://ollama.com/download/windows)
   - Documentation: [https://docs.ollama.com/windows](https://docs.ollama.com/windows)
2. **Launch Ollama**:
   - Verify it is running in the background and listening on `http://127.0.0.1:11434`.
3. **Approve & Pull a Model Candidate**:
   - Choose one of the verified low-memory candidates below that fit the 5.6 GB free RAM budget.

---

### 4. Candidate Model Sizing & Resource Estimation Matrix

| Model Identifier | Primary Focus | Quantization | Download Size | Runtime RAM Estimate (4K Context) | Host Feasibility (5.6 GB Free RAM) | Recommendation |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`qwen2.5-coder:1.5b`** | Coding / Tool Use / Fast Extraction | Q4_K_M | ~980 MB | ~1.6 GB | **Optimal (Fits easily)** | **Recommended Candidate #1** |
| **`qwen2.5:3b`** | General / Multilingual (te/hi/en) | Q4_K_M | ~1.9 GB | ~2.7 GB | **High (Fits comfortably)** | **Recommended Candidate #2** |
| **`qwen2.5-coder:7b`** | Deep Reasoning / Multi-step Code | Q4_K_M | ~4.7 GB | ~5.8 GB | **Borderline (Near memory limit)** | Not recommended while browsers/IDEs open |
| **`llama-3.1:8b`** | General Reasoning | Q4_K_M | ~4.9 GB | ~6.2 GB | **Incompatible (Exceeds free RAM)** | Will trigger heavy paging / freeze |

*Proposed installation command (owner-run only)*:
```bash
ollama run qwen2.5-coder:1.5b
```

---

### 5. Verified Architecture Connections & Verification Results

1. **ModelRouter $\to$ AgentRuntimeCoordinator**:
   - During `submitTask`, the coordinator calls `ModelRouter.route()`.
   - The task record stores `routingDecision` with selected tier (`tier_0_deterministic` for lint/format, `tier_4_owner_human` for destructive/financial actions).
2. **Sidecar Security**:
   - Tested loopback binding on `127.0.0.1`.
   - Rejects unauthenticated requests with HTTP 401.
   - Rejects non-loopback bindings.
   - Gracefully reports `upstreamOllama: 'unreachable'` without crashing when Ollama is offline.
3. **Transport Resilience**:
   - Bounded retries (max 2) with backoff on DNS/TCP failures.
   - Non-idempotent operations fail immediately without retry.
   - Circuit breaker trips to `OPEN` on repeated transport failures, avoiding infinite retry loops.

---

### 6. Automated Test Evidence

```
 Test Files  16 passed (16)
      Tests  154 passed (154)
   Start at  21:18:58
   Duration  2.59s

 ✓ tests/cap05.test.ts (5 tests)
 ✓ tests/cap07.test.ts (3 tests)
 ✓ tests/geminiResponseParser.test.ts (20 tests)
 ✓ tests/adaptiveCoreA2.test.ts (11 tests)
 ✓ tests/auditorHandoff.test.ts (2 tests)
 ✓ tests/skillCandidates.test.ts (1 test)
 ✓ tests/cap07-1.test.ts (18 tests)
 ✓ tests/cap06.test.ts (4 tests)
 ✓ tests/adaptiveCoreA3.test.ts (10 tests)
 ✓ tests/voicePlacesDiscovery.test.ts (17 tests)
 ✓ tests/cap04.test.ts (4 tests)
 ✓ tests/adaptiveCoreA1.test.ts (5 tests)
 ✓ tests/cap03.test.ts (5 tests)
 ✓ tests/cap02.test.ts (4 tests)
 ✓ tests/aegis.test.ts (38 tests)
 ✓ tests/adaptiveCoreA2_1.test.ts (7 tests)
```

TypeScript compilation (`npx tsc --noEmit`) and production bundle build (`vite build`) both pass with zero errors.
