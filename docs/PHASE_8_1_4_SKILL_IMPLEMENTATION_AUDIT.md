# AEGIS 3.0 — Phase 8.1.4 Skill Implementation Audit

- **Separated Lifecycle**: `importSkill()` -> `approveSkill()` -> `installSkill()` -> `activateSkill()` -> `invokeForObjective()`.
- **Invocation Auditing**: `SkillInvocationRecord` tracks `invocationId`, `skillId`, `contentHash`, `callingAgent`, `executionMode` (`INSTRUCTION_ONLY`), and timestamps.
- **Script Execution**: Disabled inside Cloudflare Workers.
