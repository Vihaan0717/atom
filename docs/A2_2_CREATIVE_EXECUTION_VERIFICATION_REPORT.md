# AEGIS Adaptive Core A2.2 — Resource-Efficient Creative Execution Verification Report

**Date**: 2026-12-01  
**Git Base**: `92dceea` (`master`)  
**Status**: **PASS**  
**Active Local Model**: `qwen3:1.7b` (`2.0B`, `Q4_K_M`) on Ollama `0.40.19` (`http://127.0.0.1:11434`)  

---

### 1. Bottleneck Diagnosis & Architectural Solution

- **Root Cause of 90s Timeout**: Asking `qwen3:1.7b` to generate an entire 200+ line HTML/CSS/JS website in one shot (with `thinking` enabled by default) exceeded the 90,000 ms inference budget at ~18–19 tokens/sec on CPU/integrated AMD Radeon graphics.
- **Solution Implemented**:
  1. **Adaptive Thinking Profile (`src/core/localModelGateway.ts`)**: Added `think?: boolean` to `LocalGatewayRequest` and `tokensPerSecond` telemetry to `LocalGatewayResponse`.
  2. **Slot-Based Creative Site Generator (`src/core/creativeSiteGenerator.ts`)**: Separated **Tier 1** (`qwen3:1.7b` generating compact `CreativeSiteSpec` JSON) from **Tier 0** (`renderCreativeSiteHtml` deterministically assembling WCAG 2.2 AA HTML5/CSS3 with CSS custom properties, glassmorphism/bento cards, `:focus-visible`, XSS escaping, and `prefers-reduced-motion: reduce`).
  3. **CI Separation**: Deterministic tests live in `tests/adaptiveCoreA2_2.test.ts` (3/3 passing in 3ms); live Ollama benchmarks live in `tests/liveWebsiteSkill.test.ts` (opt-in).

---

### 2. Measured Comparison Matrix (`qwen3:1.7b`)

| Mode | Completion | Latency | Total Tokens | Speed | Quality Gates |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **A. One-Shot Full HTML/CSS/JS** | **FAIL (Timeout)** | 90,019 ms | 0 | n/a | Failed |
| **B. Slot-Based (`think: true`)** | **PASS** | 35,433 ms | 735 | 19.53 tok/s | Valid JSON |
| **C. Slot-Based (`think: false`)** | **PASS** | **15,669 ms** | **297** | 18.44 tok/s | **All PASS** |

---

### 3. Verification Summary

- **Deterministic A2.2 Tests**: `tests/adaptiveCoreA2_2.test.ts` — **3/3 passed**.
- **Live Opt-In Benchmark**: `tests/liveWebsiteSkill.test.ts` — **2/2 passed** (`think: false` 15.6s, `think: true` 35.4s).
- **TypeScript Check**: Clean (`npx tsc --noEmit` exited `0`).
- **Production Build**: Clean (`npm run build` exited `0`, 1580 modules bundled).
