# AEGIS 3.0 — AI Research, Claude Code / Lovable Analysis & Skill Evolution Blueprint

**Date**: 2026-11-29  
**Constraint Alignment**: Zero-cost (`₹0`), Cloud-First, Fixed 9 Logical Agents (no agent sprawl), Owner-Governed Skill Approval (`CLEAN_FOR_REVIEW` -> `APPROVED_BY_OWNER`)

---

## 1. Why Claude Code, Lovable & Modern Builders Outperform Blind Single-Shot Agents

From the `r/ClaudeCode` discussion (`1xiflaw`), Anthropic's `frontend-design` / `anthropics/skills`, `nextlevelbuilder/ui-ux-pro-max-skill`, and Lovable / Claude Code + Playwright benchmarks:

1. **Multi-Turn Tool Loop (ReAct + Verification) vs Single-Shot Generation**:
   - Claude Code executes a **Reason -> Act -> Observe -> Fix** loop: it searches symbols (`grep`), inspects scoped line ranges, edits files, runs `tsc` / `npm test`, and verifies before finishing.
   - **Can an agent see its own work via live screenshots?** **Yes.** Lovable uses an in-browser live preview (`WebContainer` / Vite preview sandbox), while Claude Code pairs with **Playwright (CLI / MCP)** + Vision-Language Model (**VLM**) multimodal inspection to check desktop/mobile renders, empty/error states, and layout regressions.
2. **Design Intent Upfront (Eliminating "AI Slop")**:
   - Official skills like `frontend-design` and `ui-ux-pro-max` force explicit design tokens (bespoke palettes, fluid editorial typography, grid asymmetry, motion rules) *before* coding — eliminating generic Inter-font + white-card defaults.
3. **Why They Save Resources & Tokens**:
   - **Progressive Disclosure (3-Stage Skill Loading)**: Level 1 loads only skill names/descriptions (~tiny metadata); Level 2 loads `SKILL.md` only when matched; Level 3 loads helper scripts/references only when executed (cutting unused upfront schema/prompt tokens dramatically).
   - **DOM/Accessibility Tree Before Pixels**: Playwright CLI queries semantic roles and text first, using targeted/cropped element screenshots only when layout geometry needs visual inspection.
   - **Batched Visual Patching & Prompt/KV Caching**: Keeping static system/design tokens as a stable prefix preserves KV prefill cache hits while dynamic task inputs sit at the tail.

---

## 2. What Is Stopping AEGIS 3.0 Right Now? (Grounded in `src/core/`)

Inspected directly in the AEGIS repository:

| Capability | Current AEGIS State (Observed) | Root Blocker |
| :--- | :--- | :--- |
| **Tool-Use / ReAct Loop** | `SwarmOrchestrator.execute()` calls `this.ai.generate()` once per specialist (`src/core/swarmOrchestrator.ts:100-103`). `GeminiModelAdapter` throws `MODEL_TOOL_CALL_UNSUPPORTED` on `functionCall`. | Missing multi-step `toolRegistry` execution loop inside `SwarmOrchestrator`. |
| **Live Browser & Screenshot Critique** | `src/core/browserAutomation.ts` only implements `MockBrowserAutomationAdapter` (`mode: 'mock'`). `GeminiModelAdapter` only sends text parts, not image `inlineData`. | No live Playwright/Browser Rendering adapter or multimodal VLM screenshot inspection in `GeminiModelAdapter`. |
| **Build & Test Sandbox** | `src/core/skillEvolutionService.ts:108` returns `SANDBOX_UNAVAILABLE`: Cloudflare Workers V8 isolates cannot run `vite build`, `vitest`, or Chromium directly. | Needs ephemeral remote runner (GitHub Actions CI, Cloudflare Containers/Sandboxes, or browser WASM `WebContainer`), not laptop VMs. |
| **Skill Discovery & D1 Persistence** | `src/core/skillRegistry.ts` only seeds 5 static `CORE_SKILLS`; `JarvisSkillRouter` runs in memory and isn't wired into `SwarmOrchestrator` per-agent prompts. | Need D1-backed skill registry + Progressive Disclosure injector bound to SHA-256 package hashes. |
| **Hybrid RAG & Failure Learning** | `MemoryService.query()` (`src/core/memoryService.ts:69-73`) uses `.toLowerCase().includes(q)` in memory. | Upgrade persistence to D1 SQLite `FTS5` (BM25) + Reciprocal Rank Fusion (`RRF`), `CRAG`, and `CoVe`. |

---

## 3. Research & CS Foundations Converted into AEGIS Architecture

| Domain | Key Frameworks / Papers | Practical Application to AEGIS |
| :--- | :--- | :--- |
| **Agentic Execution** | **ReAct** (Yao et al.), **Toolformer** (Schick et al.), **SWE-agent / ACI** (Yang et al.), **MetaGPT** (Hong et al.) | Give **04 Developer** and **07 Automation** structured ACI tools (grep, slice read, patch edit, compile/test verify) instead of 1-shot text generation. |
| **Visual UI Grounding** | **SeeAct**, **BrowserGym**, **OSWorld**, **OS-Atlas**, **ScreenSpot / ScreenSpot-Pro** | Give **04 Developer** & **06 Auditor** Accessibility-Tree + targeted screenshot inspection at desktop/mobile viewports. |
| **Anti-Hallucination & Critique** | **Chain-of-Verification / CoVe** (Dhuliawala et al.), **Corrective RAG / CRAG** (Yan et al.), **Self-RAG** (Asai et al.) | Enforce draft -> independent check questions -> provenance scoring (`CORRECT`/`AMBIGUOUS`/`INCORRECT`) across **03 Research**, **05 Analyst**, **06 Auditor**. |
| **DBMS, RAG & Memory** | **GraphRAG** (Microsoft), **Hybrid Search (BM25 `FTS5` + Dense Vectors + RRF)**, **Reflexion** (Shinn et al.), **Voyager** (Wang et al.) | Use D1 SQLite `FTS5` + RRF (`1 / (60 + rank)`) + `FailureMemoryService` + `CollectiveKnowledgeService` for verified IQ evolution. |
| **Token & Model Optimization** | **Anthropic Progressive Disclosure**, **Prompt/KV Caching**, **Speculative Decoding** (Leviathan et al.), **LoRA / QLoRA** (Hu et al., Dettmers et al.), **DPO** (Rafailov et al.), **GGUF SLMs (1B-8B)** | Use free cloud Gemini Flash with Progressive Disclosure + KV prefix stability; reserve SLMs/GGUF knowledge as optional edge/draft reference without running heavy local VMs/Ollama on laptop. |
| **Sandboxes vs VirtualBox** | **Firecracker microVMs** (E2B), **StackBlitz WebContainers** (WASM), **Cloudflare Workers + D1 + Containers** | Replace heavy local VirtualBox/Docker with cloud-first Workers control plane + browser WebContainer / ephemeral remote CI runners (`₹0`). |

---

## 4. Candidate Skills Authored (Governed, Not Auto-Activated)

All 5 packages scanned with `SkillSecurityScanner` (`CLEAN_FOR_REVIEW`, 0 findings) and bound to exact SHA-256 hashes (pending explicit owner approval & D1 registry activation):

| Candidate Skill | Target Permanent Agents | SHA-256 Hash | Status |
| :--- | :--- | :--- | :--- |
| `react-tool-verify` | 04 Developer, 07 Automation, 02 Commander | `946943C74D162E1C5DD665DA0EADBF1AA06BCBAF4AD7BD6C978B82B71F149CCB` | `CLEAN_FOR_REVIEW` (`pending_owner_approval`) |
| `visual-ui-critic` | 04 Developer, 06 Auditor | `53F6E80DB5CBF4CDEED0229875EE5A913A4541123488869BF14602D55D85D80E` | `CLEAN_FOR_REVIEW` (`pending_owner_approval`) |
| `cove-crag-verification` | 03 Research, 05 Analyst, 06 Auditor | `452AF72FBB5C052A6D947ACFE82A7B550BC74D83B0564316CAEDA40EDCC99D29` | `CLEAN_FOR_REVIEW` (`pending_owner_approval`) |
| `hybrid-memory-reflexion` | 08 Memory, 02 Commander, 01 JARVIS | `41773FE759C15797F115C7CE092CE3C9B2B17C701D04B4216148EC22414E198C` | `CLEAN_FOR_REVIEW` (`pending_owner_approval`) |
| `zero-cost-cloud-sandbox` | 02 Commander, 04 Developer, 07 Automation | `A7B7665BE27CC1B5E37746DBC73D913988C92CD8EEB1C7A7DAD7FC90D348D403` | `CLEAN_FOR_REVIEW` (`pending_owner_approval`) |

---

## 5. Recommended Next Implementation Vertical Slices (In Order)
1. **D1 Skill Registry Persistence + Progressive Disclosure Injector**: Persist `JarvisSkillRouter` skills in D1, approve via owner workflow, and inject Level 2 `SKILL.md` selectively into `SwarmOrchestrator` per agent role.
2. **Bounded ReAct Tool Loop in `SwarmOrchestrator`**: Wire `GeminiModelAdapter` `functionCall` responses through `SecurityGateway` + `ToolRegistry` (max 4-6 steps to respect free-tier tokens).
3. **Multimodal `GeminiModelAdapter` + Live Browser Verification Bridge**: Support `inlineData` image parts so **04 Developer** & **06 Auditor** can critique real screenshots when a Playwright/browser sandbox is attached.
4. **D1 `FTS5` Hybrid Search for `MemoryService` & `FailureMemoryService`**: Upgrade `.includes(q)` substring matching to `FTS5` BM25 + RRF ranking.
