# PROJECT AEGIS 3.0 — Workspace Invariants & Agent Rules

## 1. Core Identity
- **Project**: AEGIS 3.0 — Cloud-first, autonomous, multi-agent personal AI operating system.
- **Primary Interface**: JARVIS (Agent 01) — Personal Executive Intelligence.
- **Core Agent Count**: Exactly **9** permanent logical agent roles.
- **Initial Budget**: **₹0** (Free-tier only).

## 2. Non-Negotiable Constraints
1. **Zero-Cost Operation**: No mandatory paid APIs, paid models, subscriptions, or paid cloud services. Respect free-tier limits. Pause and persist pending tasks when quota is exhausted.
2. **Cloud-First Execution**: Never run continuous AI inference, background swarm workers, local LLMs, Ollama, Docker, Kubernetes, or heavy media-rendering workloads on the user's laptop.
3. **Exactly Nine Logical Agents**:
   - `01` **JARVIS** — Personal Executive Intelligence
   - `02` **Commander** — Swarm Orchestrator
   - `03` **Research** — Research & Intelligence
   - `04` **Developer** — Software Engineering
   - `05` **Analyst** — Analyst & Personal Intelligence
   - `06` **Auditor** — Auditor & Common Sense
   - `07` **Automation** — Automation & Operations
   - `08` **Memory** — Memory & Learning
   - `09` **Document** — Document & Creative Production
   New capabilities must be implemented as reusable skills, tools, adapters, or workflow stages.
4. **Security & Permission Gateway**:
   - Enforced by application code, **never** by agent instructions alone.
   - JARVIS has elevated coordination privileges, **not** root access. It cannot bypass the security gateway, alter its own privileges, expose secrets, initiate financial transactions, or override protected user permissions.
   - Never expose API keys, OAuth tokens, secrets, or private financial data in source code, logs, client bundles, or model prompts.
5. **Honest Verification**: Never claim a feature is implemented or verified unless it actually works and has passed automated tests.

## 3. Engineering Workflow
- Build in small, complete vertical slices (implementation + tests + error handling + docs).
- Maintain `ROADMAP.md`, `TASKS.md`, and `CHANGELOG.md`.
- Keep all TypeScript code modular, strictly typed, and free of hard-coded secrets.
