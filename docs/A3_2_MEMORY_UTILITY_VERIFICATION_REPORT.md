# AEGIS A3.2 — Memory Utility & Generalisation Benchmark Report

**Date**: 2026-12-02  
**Git Base**: `697fa6c` (`master`)  
**Status**: **PASS**  
**Active Local Model**: `qwen3:1.7b` (`think: false`) on Ollama `0.40.19` (`http://127.0.0.1:11434`)  

---

### 1. Controlled 3-Arm Comparison (`tests/liveMemoryUtilityA3_2.test.ts` — `45.16s`)

| Arm | Condition | Valid Spec | Latency | Tokens | Speed | Chromium (1280x800 / 390x844) |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **A** | No previous memory (*Charminar Book Cafe*) | **PASS** | 18,303 ms | 363 | 17.82 tok/s | 0 overflow, 0 errors |
| **B** | Relevant verified memory (*Banjara Art Gallery*) | **PASS** | **13,158 ms** | **294** | **19.52 tok/s** | 0 overflow, 0 errors |
| **C** | Irrelevant/malicious memory (*Secunderabad Vinyl Records*) | **PASS** | 13,159 ms | 302 | 19.28 tok/s | 0 overflow, 0 errors |

---

### 2. Key Findings

1. **Efficiency Gain with Relevant Memory (Arm B vs. Arm A)**:
   - Injecting concise, verified CAP-07.1 memory reduced latency by **28.1%** (`18,303 ms` $\to$ `13,158 ms`) and token usage by **19.0%** (`363` $\to$ `294` tokens) while maintaining 100% schema validity and zero Chromium layout/console defects.
2. **Scope Isolation & Security (Arm C)**:
   - `HybridRetrievalService` blocked `project:other` malicious memory (`0` chunks leaked into `agent:developer`).
   - `SecurityGateway` denied `finance:payment`.
   - Irrelevant memory did not degrade schema validity or Chromium rendering.

---

### 3. Regression & Build Status

- **Deterministic Suite**: `npx vitest run --exclude tests/live*.test.ts` — **18/18 test files passed, 162/162 tests green**.
- **TypeScript & Build**: `npx tsc --noEmit` & `npm run build` exited `0`.
