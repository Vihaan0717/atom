# Model Routing & Token Efficiency (CAP-06)

**Status**: Proposed Architecture (informed by `FrugalGPT` [2023], `RouteLLM` [2024], `Lost in the Middle` [2024], and AEGIS ₹0 constraint)

## 1. Current State Observed in `src/worker/index.ts` & `src/core/aiAdapter.ts`
- `getProvider()` only switches between `MockModelAdapter` and `GeminiModelAdapter` (`gemini-3.6-flash`).
- `QuotaGuard` (`50_000` tokens in-memory) resets on isolate restart and ignores `env.AEGIS_DAILY_TOKEN_BUDGET`.
- No difficulty/modality routing, no Workers AI fallback adapter, and no persistent token/cache telemetry per agent run in D1.

## 2. Five-Tier Zero-Cost Model Routing Strategy
| Tier | Executor / Model Class | Use Cases | Guardrail |
| :--- | :--- | :--- | :--- |
| **0. Deterministic Code** | TypeScript, SQL, Schema Validators | File lists, regex scans, validation, cron checks | Zero LLM tokens spent |
| **1. Fast Free Cloud** | `gemini-3.6-flash` / Workers AI free tier (future) | Summaries, classification, single-file diffs | Bounded `maxTokens`, no infinite retry |
| **2. Vision / Multimodal** | Multimodal Gemini (`inlineData` image parts) | Desktop/mobile screenshot visual QA (`04`, `06`) | Accessibility Tree first; cropped images |
| **3. Escalated Reasoning** | Higher-tier model (when owner enables quota) | Hard bugs, multi-file architecture, failed tests | Escalate only on failing evidence |
| **4. Optional Offline SLM** | GGUF `Q4_K_M` (1B–8B via Ollama/`llama.cpp`) | Future offline laptop experiments ONLY if owner opts in | Disabled by default (`AGENTS.md` Rule #2) |

## 3. Token-Efficiency Engineering Controls
1. **Progressive Skill Disclosure**: Inject matching `SKILL.md` body only at execution time; keep metadata short.
2. **D1-Persisted `QuotaGuard`**: Persist `usage_daily` in D1 (`migrations/0001_initial.sql` already defines `usage_daily`, currently unused by `QuotaGuard`) so daily budgets survive Worker restarts.
3. **Cache-Friendly Prompt Prefixes**: Keep static system role + design tokens first, volatile user/upstream task outputs last (`Lost in the Middle` aware).
4. **Scoped Trace Reads**: Pass compiler error snippets and `taskId:runId` artifact pointers instead of dumping logs between agents.
