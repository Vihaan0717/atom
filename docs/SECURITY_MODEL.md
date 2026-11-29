# AEGIS 3.0 — Security & Authority Model

## Core Principle
Security is enforced by **independent application code** (the Security & Permission Gateway), never by LLM prompt instructions.

## Authority Boundaries
- **JARVIS (Agent 01)**: Elevated application-level orchestration privileges. Can read approved user context, prioritise workflows, and delegate to Commander. **Cannot** bypass the Security Gateway, elevate its own permissions, read raw secrets, or initiate financial transactions.
- **Commander (Agent 02)**: Can decompose tasks and dispatch structured messages to specialist agents.
- **Specialist Agents (03–09)**: Scoped domain and tool access only.
- **Auditor (Agent 06)**: Independent verification and security reporting.

## Safeguards (Phase 1+)
1. **Permission Registry & Gateway**: Every sensitive action (`agent_id`, `permission`, `resource`) is validated against explicit policy rules before execution.
2. **Audit Logging**: All allowed and denied permission checks are recorded in `audit_logs` (D1).
3. **No Secrets in Code/Logs/Bundles**: Environment variables and server-side bindings only.
4. **Prompt-Injection Resistance**: Untrusted documents, media, or web pages cannot execute agent instructions or modify policies.
5. **Financial Isolation**: Financial records are logically separated from general agent memory; no banking passwords, PINs, or payment execution.
