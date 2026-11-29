---
name: react-tool-verify
description: ReAct interleaved reasoning, Agent-Computer Interface (ACI) targeted file/symbol reads, and mandatory compile/test verification loops for Developer (Agent 04) and Automation (Agent 07).
---

# ReAct Tool-Use & ACI Verification Standard

## Target Agents
- **04 Developer** (Primary), **07 Automation**, **02 Commander**

## 1. Agent-Computer Interface (ACI) & Token Economy
Grounded in **ReAct** (Yao et al.) and **SWE-agent / ACI** (Yang et al.):
1. **Locate before reading**: Use symbol/regex search before opening any file.
2. **Scoped reads**: Inspect targeted line windows (<= 150 lines) instead of ingesting entire files.
3. **Structured edit diffs**: Apply minimal targeted replacements rather than rewriting untouched modules.
4. **Progressive tool loading**: Load only schemas required for the active step.

## 2. Grounded Execution Loop (No Blind Claims)
Every code or configuration change must complete an observe -> act -> verify loop:
1. **Reason**: Identify exact files, symbols, and invariants.
2. **Act**: Apply code edits in an isolated branch or disposable workspace.
3. **Observe**: Execute `tsc --noEmit`, production build, and unit/regression tests.
4. **Reflect on failures**: If a check fails, capture the exact compiler/test error in failure memory, fix the root cause, and re-run before reporting completion.

## 3. Anti-Hallucination Checklist
- [ ] Every referenced file path and symbol exists in the current workspace.
- [ ] TypeScript check and build ran after the final edit.
- [ ] Failing or skipped tests are reported honestly, never masked.
