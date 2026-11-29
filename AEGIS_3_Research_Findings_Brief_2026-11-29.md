# AEGIS 3.0 — Research Findings & Architecture Recommendations

**Research cut-off:** 29 November 2026  
**Companion prompt:** `AEGIS_3_Master_Research_and_Capability_Expansion_Prompt.md`

## Executive finding

AEGIS should evolve from a collection of role-labelled LLM agents into an **evidence-driven agent engineering platform**. Its advantage should come from the combination of deliberate product/design judgement, focused specialist skills, repository-aware context, live environment observation, deterministic tools, measured model routing, and independent verification.

The central loop should be:

`understand -> plan -> implement -> run -> observe -> evaluate -> fix -> retest -> report`

A model response is not evidence that a change works. The system should preserve actual test output, browser observations, screenshots, console/network records, source citations, diffs, and execution traces.

---

## 1. What the Reddit discussion actually teaches

The supplied Reddit thread asks why people are producing visually impressive websites with Claude Opus 5.5 while others receive generic “AI slop.” The strongest response comes from a web designer describing 11 years of design experience: AI accelerates the realisation of ideas, but it does not replace taste or the ability to decide what should be designed. A follow-up recommends encoding a designer's personal design philosophy in a reusable skill and making explicit trade-offs about attention, hierarchy, whitespace, cognitive load, and confidence.

Useful ideas to encode in AEGIS:

- The user/designer remains the source of product intent, taste, and priorities.
- The model should turn a clear visual direction into production work, not invent an entire brand identity from a vague request.
- A reusable design skill should contain decision criteria and quality gates—not just a list of aesthetic adjectives.
- The interface should reduce cognitive load, make status visible, prioritize the user's main action, and handle uncertainty gracefully.
- A generic skill is a starting point; AEGIS should support project-specific design profiles and reference boards.

This is community experience, not controlled experimental evidence. The thread's specific “50% token returns” claim is not independently verified and should not be treated as a benchmark.

Source: https://www.reddit.com/r/ClaudeCode/comments/1xiflaw/i_just_dont_understand_how_are_people_making_such/

## 2. Claude Code: why the workflow can feel more accurate

The model is only one component. Claude Code combines a capable Claude model with a code-oriented agent harness and project-level context.

Anthropic's current documentation describes multiple steering mechanisms with different context and authority behavior:

- Root `CLAUDE.md`: project-wide conventions and instructions loaded for a session. Useful, but every always-loaded line has a context cost.
- Nested rules: more local guidance that is relevant only when working in that part of a codebase.
- Skills: reusable workflows that can be loaded when relevant instead of placing every procedure in the always-on prompt.
- Subagents: task-specific agents with their own context, prompts, tools, and permissions. They can inspect high-volume material and return a compact summary to the main conversation.
- Hooks: deterministic commands fired at lifecycle/tool events. They can enforce formatting, policy, audit, and checks without relying on the model to remember to do them.
- MCP and tool interfaces: structured external capabilities that allow the model to inspect and act on software, data, and systems.

This division is a major token-efficiency and reliability pattern. A project should not keep its entire engineering handbook, every skill, every log, and every source document in the main context at once.

Anthropic also explicitly warns against excessive subagent use. Parallel agents help when work is independent or produces high-volume context; direct execution is better for simple sequential work or a small change. More agents do not automatically mean more intelligence.

Sources:
- https://claude.com/resources/articles/steering-claude-code-skills-hooks-rules-subagents-and-more
- https://code.claude.com/docs/en/skills
- https://code.claude.com/docs/en/sub-agents
- https://code.claude.com/docs/en/hooks-guide
- https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices

## 3. Comparison: Claude Code, Antigravity, Lovable, Cursor

| System | Strong pattern | Visual verification | What AEGIS should learn |
|---|---|---|---|
| Claude Code | Repository-centric coding harness; project instructions, on-demand skills, isolated subagents, deterministic hooks, model and tool selection | Can use browser/computer-use or browser automation integrations; do not assume every setup includes a browser by default | Separate policy, skill, worker, and hook responsibilities. Keep the main context lean. |
| Google Antigravity | Agent-native IDE/App/CLI with reusable skills and custom subagents; parallel orchestration options | Official docs describe browser interaction, screenshots, console errors, failed network requests, and visual verification. Exact availability depends on surface, version, and account. | Reuse its browser agent when available. Add a provider-neutral browser adapter for other environments. |
| Lovable | Managed full-stack app builder; Chat, Plan, and Build modes; persistent project instructions; focused read-only subagents | Browser testing can click, fill forms, navigate, capture screenshots, inspect console and network data, and test screen sizes | Separate planning from code changes; retain project knowledge; make verification part of the build workflow. |
| Cursor | IDE-native coding agent; multi-file edits, terminal, browser, rules, skills, hooks, subagents, and worktrees | Browser tools can inspect screenshots, console logs, and network traffic; logs can be stored and selectively read to reduce context pollution | Keep logs out of the main conversation unless relevant; support IDE and browser feedback as first-class tool adapters. |

Sources:
- Antigravity browser: https://antigravity.google/docs/browser
- Antigravity skills: https://antigravity.google/docs/skills/
- Antigravity subagents: https://antigravity.google/docs/subagents/
- Lovable browser testing: https://docs.lovable.dev/features/browser-testing
- Lovable Plan mode: https://docs.lovable.dev/features/plan-mode
- Lovable Build mode: https://docs.lovable.dev/features/agent-mode
- Lovable instructions: https://docs.lovable.dev/features/knowledge
- Cursor browser: https://cursor.com/docs/agent/tools/browser

### Important distinction

These products are not simply different chatbots. Their output depends on the combined system:

`model + context assembly + instructions/skills + tools + state management + execution environment + evaluation + permissions`

A strong model with poor context, vague instructions, no feedback loop, and no real tests can still produce weak work. A strong harness can improve consistency and efficiency, but it cannot turn a weak model into an infallible one.

---

## 4. Can AEGIS see its own work and improve it?

**Yes. This is feasible with current tooling.** Google Antigravity, Lovable, and Cursor all document browser-facing verification capabilities. Playwright provides deterministic screenshot comparisons through `toHaveScreenshot()` and can save visual baselines for later regression checks.

The first implementation should not build a browser from scratch. It should:

1. Detect whether the current Antigravity browser agent is available and permitted.
2. Use it to open the real development URL, interact with the application, capture screenshots, and inspect console/network results.
3. Implement a separate Playwright/CDP adapter for portability outside Antigravity.
4. Save screenshots, traces, test output, and diagnostics as task artifacts.
5. Feed only the relevant screenshots/log ranges into an independent evaluator.
6. Turn findings into specific, testable defects.
7. Apply the smallest fix and rerun affected checks.

Use visual review alongside DOM/accessibility-tree inspection and functional assertions. A screenshot cannot prove that a button works, that keyboard navigation is correct, or that the backend persisted the intended data.

Playwright reference: https://playwright.dev/docs/test-snapshots

### What might currently stop AEGIS

Without inspecting the repository, these are candidate blockers, not confirmed defects:

- no browser-control adapter or available browser permission;
- no stable development-server lifecycle and health check;
- no isolated browser profile/test account;
- no task acceptance criteria or expected screenshot baselines;
- no image/screenshot input path for a vision-capable evaluator;
- no structured console/network capture;
- no independent evaluator and bounded repair loop;
- no artifact store for evidence;
- no tool permission model for browser and terminal operations;
- no cost/time/retry limits.

The first Antigravity task must confirm which blockers actually exist.

---

## 5. Website and UI/UX skill ecosystem to seed

A useful first-pass inventory should cover these repositories and official guides:

- Anthropic skills: https://github.com/anthropics/skills
  - `frontend-design` for deliberate aesthetic direction and production UI craft.
  - `web-artifacts-builder` for the specialized artifact-generation workflow; do not confuse it with a general frontend design philosophy.
  - Other creative/design, technical, enterprise, and document examples.
- Agent Skills standard and Antigravity skill guide:
  - https://agentskills.io/
  - https://antigravity.google/docs/skills/
- Vercel Agent Skills: https://vercel.com/docs/agent-resources/skills
  - `web-design-guidelines`;
  - `building-components`;
  - `vercel-react-best-practices`;
  - `vercel-composition-patterns`;
  - `next-dev-loop`;
  - `agent-browser`;
  - AI SDK and AI-elements skills where AEGIS builds AI-native UIs.
- Superpowers: https://github.com/obra/superpowers
  - brainstorming, writing plans, TDD, systematic debugging, verification-before-completion, requesting/receiving code review, worktrees, and subagent-driven development.
- Lovable prompting/design and browser-testing guidance:
  - https://docs.lovable.dev/prompting/prompting-one
  - https://docs.lovable.dev/features/browser-testing

Skills should be selected and reviewed, not bulk-installed. Check source, licence, last update, supported agent format, scripts, dependencies, required tools, and prompt-injection risk. Avoid duplicate or contradictory skills.

### Required website skill groups

1. Product brief and design direction.
2. Visual hierarchy, layout, grid, spacing, and whitespace.
3. Typography and font system.
4. Color system, semantic tokens, and contrast.
5. Component architecture and reusable design systems.
6. Responsive and mobile-first design.
7. Motion and micro-interactions.
8. Forms and complete interaction states.
9. Accessibility and WCAG 2.2.
10. SEO, metadata, and content structure.
11. Performance, image optimization, and Core Web Vitals.
12. Browser testing, screenshot review, and visual regression.
13. Security and privacy in frontend/backend flows.

Use W3C WCAG 2.2 and Nielsen Norman Group's usability heuristics as quality references; use platform design systems as guidance, not as a generic template.

- WCAG 2.2: https://www.w3.org/TR/WCAG22/
- NN/g heuristics: https://www.nngroup.com/articles/ten-usability-heuristics/
- Apple design principles: https://developer.apple.com/design/human-interface-guidelines/design-principles

---

## 6. Why tokens and compute are wasted—and how to reduce it

Typical waste patterns:

- putting every project instruction, skill, document, and log into every model context;
- asking expensive models to do deterministic work such as counting files, formatting, parsing, or simple validation;
- spawning subagents for sequential or tiny tasks;
- repeating the same repository exploration after every context reset;
- returning complete raw logs instead of targeted errors and file references;
- repeatedly testing unrelated components after a local change;
- using a large model where a cheaper or local model passes an actual benchmark;
- running retry loops without diagnosing the failure class;
- passing screenshot histories instead of only the current relevant images;
- continuing to improve after acceptance criteria are already satisfied.

Recommended controls:

- Progressive disclosure for skills and reference material.
- Short, stable root instructions; nested/local rules for local conventions.
- Persistent task ledgers and compact context handoffs.
- A codebase map and indexed documentation, with targeted retrieval.
- File-backed logs and traces with selective reads.
- Model routing by task difficulty, uncertainty, modality, privacy, and consequence.
- Prompt/result caching where supported and correct invalidation for changing data.
- Bounded subagent concurrency, retries, tool calls, and budgets.
- Deterministic tools for repetitive operations.
- Measure total cost per accepted task, including rework—not tokens alone.

Evidence/research:
- Anthropic agent workflow patterns: https://www.anthropic.com/research/building-effective-agents
- FrugalGPT: https://arxiv.org/abs/2305.05176
- RouteLLM: https://arxiv.org/abs/2406.18665
- Lost in the Middle: https://arxiv.org/abs/2307.03172
- Claude agent prompting guidance: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices

---

## 7. Hallucinations: what can realistically be achieved

No current agent architecture can promise zero hallucinations. AEGIS should instead reduce the probability and impact of unsupported claims.

Use different protections at different stages:

- **Research:** source provenance, source dates, primary-source preference, multi-source corroboration, and uncertainty labels.
- **Retrieval:** relevance evaluation, hybrid retrieval, metadata filtering, reranking, freshness checks, and source-span preservation.
- **Generation:** constrain output schemas; distinguish facts, assumptions, and unknowns; require citations for factual claims; abstain when evidence is insufficient.
- **Tool use:** validate tool arguments and responses; treat retrieved pages and tool output as untrusted data; enforce permissions outside the LLM.
- **Coding:** run actual tests, lint, build, static analysis, integration tests, and browser checks; inspect diffs and postconditions.
- **Review:** use independent evaluators, but never treat model consensus as proof.
- **Memory:** store provenance and confidence; do not promote untrusted retrieved content into permanent instructions.

Relevant work includes ReAct, Reflexion, Self-RAG, Corrective RAG, RAGAS, ARES, and recent surveys of hallucination in LLM agents. These approaches address different parts of the problem and are not interchangeable.

- ReAct: https://arxiv.org/abs/2210.03629
- Reflexion: https://arxiv.org/abs/2303.11366
- Self-RAG: https://arxiv.org/abs/2310.11511
- Corrective RAG: https://arxiv.org/abs/2401.15884
- RAGAS: https://arxiv.org/abs/2309.15217
- ARES: https://arxiv.org/abs/2311.09476
- Agent hallucination survey: https://arxiv.org/abs/2509.18970
- 2026 lifecycle hallucination survey: https://arxiv.org/abs/2608.26168
- OWASP LLM risks: https://owasp.org/www-project-top-10-for-large-language-model-applications/

---

## 8. “Agent IQ” and continuous improvement: the necessary correction

An agent cannot increase the base model's innate intelligence simply by reflecting, writing memories, or editing its own skill. Those methods change the surrounding system, not the model weights.

AEGIS can demonstrably improve:

- procedural skill quality;
- retrieval accuracy and knowledge freshness;
- tool reliability and tool selection;
- task planning and orchestration;
- model routing;
- tests and evaluation coverage;
- memory usefulness;
- sandbox and runtime reliability.

These improvements should be measured by task success, defect escape rate, hallucination/unsupported-claim rate, regression rate, latency, token/cost per accepted task, and user acceptance.

If actual model-weight improvement is later justified, evaluate fine-tuning/LoRA/distillation as a separate ML project with an authorized dataset, held-out tests, contamination checks, hardware estimate, model licence review, privacy controls, and rollback. Do not confuse this with skill learning.

---

## 9. Recommended AEGIS architecture

Organize the platform into five cooperating planes:

### Control plane

Task intake, requirement decomposition, task graph, orchestration, routing, retries, state management, permissions, and budget enforcement.

### Knowledge plane

Project instructions, skills, architecture records, episodic/semantic/procedural memory, paper/source ledger, and permission-aware retrieval.

### Execution plane

Code editor, terminal, APIs, database, browser/computer tools, media tools, model adapters, test runners, containers, and isolated worktrees.

### Evidence plane

Diffs, test output, browser screenshots, DOM/accessibility snapshots, console/network logs, traces, citations, and verification records.

### Learning plane

Failure analysis, human feedback, skill candidates, golden test cases, regression tests, benchmark runs, promotion/rollback, and model-routing improvements.

Use a small, focused agent roster; roles can be invoked on demand:

- Orchestrator / task planner;
- Requirements analyst;
- Technical researcher/source auditor;
- System architect;
- UI/UX design lead;
- Frontend builder;
- Backend/data engineer;
- AI/RAG/ML specialist;
- Browser interaction tester;
- Visual QA evaluator;
- Test engineer;
- Security/privacy reviewer;
- Performance/accessibility reviewer;
- Release/operations engineer.

Avoid making every agent a permanently active persona. Route tasks to only those required.

---

## 10. Research seeds and reproducible evaluation

| Research topic | Starting study | Relevance to AEGIS |
|---|---|---|
| Reasoning + tool use | ReAct (2022), https://arxiv.org/abs/2210.03629 | Interleave planning and actions with observations. |
| Tool APIs | Toolformer (2023), https://arxiv.org/abs/2302.04761 | Learn when and how to invoke external tools. |
| Experience feedback | Reflexion (2023), https://arxiv.org/abs/2303.11366 | Store episodic feedback without claiming model weights were updated. |
| Software agents | SWE-agent (2024), https://arxiv.org/abs/2405.15793 | Agent-computer interface and codebase interaction. |
| Coding benchmark | SWE-bench Verified, https://www.swebench.com/verified.html | Real repository tasks with human-validated issue subset. |
| Web agents | WebArena (ICLR 2024), https://proceedings.iclr.cc/paper_files/paper/2024/hash/4410c0711e9154a7a2d26f9b3816d1ef-Abstract-Conference.html | Realistic browser-task evaluation. |
| Desktop agents | OSWorld (2024), https://arxiv.org/abs/2404.07972 | Real desktop environments and multimodal interaction. |
| Multi-agent system design | https://link.springer.com/article/10.1007/s44336-024-00009-2 | Workflow, infrastructure, memory, and coordination. |
| Context length | Lost in the Middle (2024), https://arxiv.org/abs/2307.03172 | Long context does not guarantee reliable use of all context. |
| RAG quality | RAGAS (2023/2025), https://arxiv.org/abs/2309.15217 | Retrieval and generation quality evaluation. |
| RAG judging | ARES (2023), https://arxiv.org/abs/2311.09476 | Context relevance, faithfulness, answer relevance. |
| Retrieval correction | Corrective RAG (2024), https://arxiv.org/abs/2401.15884 | Detect poor retrieval and refine evidence. |
| Model routing | RouteLLM (2024), https://arxiv.org/abs/2406.18665 | Trade off model quality and inference cost. |
| LLM cost reduction | FrugalGPT (2023), https://arxiv.org/abs/2305.05176 | Cascades and approximations for lower cost. |
| Hallucinations | Agent hallucination survey (2025), https://arxiv.org/abs/2509.18970 | Failure modes throughout agent workflows. |
| Hallucination lifecycle | 2026 survey, https://arxiv.org/abs/2608.26168 | Data-, training-, and inference-stage mitigations. |
| Agentic evaluation | 2026 review, https://doi.org/10.1007/s10462-026-11571-0 | Why benchmark task completion must be expanded to cost, safety, maintainability, and deployment fitness. |

The benchmark literature is a starting point, not a guarantee of real-world reliability. Add an AEGIS-specific golden suite with screenshots, browser flows, real codebase tasks, RAG citations, prompt-injection cases, and failure-recovery cases.

---

## 11. Best order of implementation

1. **Audit and evidence contracts:** Know what AEGIS has and what it can prove.
2. **Skills/agent registry:** Curated, focused, versioned skills and workers.
3. **Browser observer:** Use Antigravity browser when available; Playwright adapter for portability.
4. **Frontend quality loop:** Design brief, tokens/components, screenshots, accessibility, responsive checks, visual QA.
5. **Model router and budgets:** Small/cheap where sufficient, stronger models for genuinely hard tasks, local models where hardware and benchmarks permit.
6. **Memory/RAG with provenance:** Search the right information and cite it; don't stuff all context into prompts.
7. **Sandbox/security:** Isolate code, browser profiles, data, secrets, and permissions.
8. **Evaluation and controlled learning:** Promote only skill/model/router changes that pass regression and cost tests.
9. **End-to-end reliability:** Recovery, observability, audit trails, and documented rollback.

Keep this capability roadmap separate from AEGIS's existing phase numbering. Preserve the already-defined Phase 5 media scope and continue deferring social platform integrations/publishing to a later phase.

---

## 12. Final recommendation

The highest-value capability is not “more agents.” It is the **closed-loop observer + evaluator + correction pipeline**, supported by focused skills, well-chosen models, and durable evidence.

Build that first, after confirming the actual repository gaps. It will improve websites, backend code, media processing, data extraction, and general engineering tasks because all of them benefit from the same discipline: define success, execute, observe, compare, correct, and prove.
