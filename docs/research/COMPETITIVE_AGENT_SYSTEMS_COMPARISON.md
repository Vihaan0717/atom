# Competitive Agent Systems Comparison (CAP-01)

**Access Date**: 2026-11-29  
**Methodology**: Distinguishes underlying foundation model capabilities from harness engineering (`model + context assembly + skills + tools + state + sandbox + evaluation + permissions`). Source types explicitly marked.

## 1. Feature Matrix

| Layer | Claude Code (Anthropic) | Google Antigravity | Lovable | Cursor Agent | AEGIS 3.0 Current State |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Status / Source Class** | Official Docs (`code.claude.com/docs/en/*`) | Official Docs (`antigravity.google/docs/*`) | Official Docs (`docs.lovable.dev/*`) | Official Docs (`cursor.com/docs/agent/*`) | Direct Code Inspection (`src/`) |
| **Instructions & Skills** | Root `CLAUDE.md` + nested rules + on-demand `SKILL.md` (Progressive Disclosure) | `.agents/skills/<name>/SKILL.md` progressive disclosure + built-in/plugin skills | Persistent Workspace/Project instructions (Knowledge) | `.cursor` rules, skills, hooks | `.agents/skills/` exists, but `SwarmOrchestrator` does not auto-inject D1 skills yet |
| **Plan vs Build Mode** | Interactive plan/execution split + subagents | `update_steps` checklist + `self`/`research` subagents | Dedicated Chat, Plan, and Build modes | Plan / Agent modes + Git worktrees | `CommanderService` DAG + `SwarmOrchestrator` single-shot execution |
| **Tool & Execution Loop** | Multi-turn ReAct tool calls (read/grep/edit/bash) + deterministic lifecycle hooks | Shell, file edit/read slices, subagents, workflow Python runner | Managed sandbox code-gen + read-only investigation subagents | Multi-file edit, terminal, worktrees, selective log reading | Single-shot `ai.generate()`; `functionCall` throws `MODEL_TOOL_CALL_UNSUPPORTED` |
| **Live Browser & Visual QA** | Playwright MCP / CLI or computer-use (requires setup) | Built-in Chrome DevTools `browser` subagent (screenshots, DOM, console, network) | Built-in browser testing (screenshots, console, network, viewports) | Built-in browser tool + log storage outside main chat | `MockBrowserAutomationAdapter` only; host Chrome `DevToolsActivePort` missing |
| **Token & Cost Controls** | Progressive disclosure, targeted grep/reads, hooks, subagent summary compaction | Isolated subagent contexts, line-range reads, quota/model selection | Read-only investigation subagents, managed state | File-backed tool logs, targeted context retrieval | Static `QuotaGuard(50_000)` per Worker isolate; no prompt/KV prefix caching layout yet |

## 2. Model vs. Harness Insight (Including Community Evidence)
- **Community Evidence (`r/ClaudeCode/comments/1xiflaw/`)**: Experienced designers get better websites not from magic prompts, but from encoding concrete hierarchy, spacing, typography, and UX trade-offs into reusable design instructions rather than accepting generic defaults. *(Note: Community experience; thread cost claims are unverified).*
- **Engineering Architecture Conclusion**: `[Documented by official sources]` Strong harnesses isolate high-volume exploration into subagents or external files, enforce deterministic checks (linters/tests/security hooks) in code outside the LLM, and verify UIs against live browser evidence + DOM assertions rather than screenshots alone.

## 3. High-Value Capabilities to Adapt into AEGIS
1. **Closed Verify-Fix Loop (`execute -> observe DOM/screenshots -> critique -> patch -> retest`)** using Antigravity `browser` when available and Playwright fallback outside Antigravity.
2. **Progressive Skill Injection into `SwarmOrchestrator`** (load skill headers cheaply, inject full `SKILL.md` only when matched, bound by `approveSkillAsync` SHA-256 hash).
3. **Bounded Tool-Use Adapter** allowing `04 Developer` and `07 Automation` to invoke scoped tools via `SecurityGateway` instead of single-shot text generation.
4. **D1 Persistence for All Control/Memory/Learning Tables** so serverless Worker restarts never wipe skill approvals, failure memory, or quota counters.
