# AEGIS 3.0 — P0.2 Universal Agent Dispatch Architecture

- **Explicit Dispatch**: `POST /api/jarvis/command` accepts optional `targetAgents?: AgentId[]`.
- **Validation**: Every `agentId` is validated against `getAllAgents()` / `getAgentById()`; unknown agents return `400`.
- **Commander Precedence**: `CommanderService.decomposeAndAssign(task, targetAgents)` prioritizes explicit `targetAgents` over keyword matching and always appends `auditor` for independent verification.
- **Automation Execution**: `POST /api/automation/jobs/:id/run` executes `AutomationService.runJobIdempotent()`.
