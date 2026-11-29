# CAP-03 Tool Execution & ReAct Design Note

## State Machine
`running` -> (`completed` | `failed` | `blocked_policy` | `awaiting_approval` | `budget_exhausted` | `cancelled` | `max_steps_reached`).

## Authorization Intersection
Every tool call is authorized immediately before execution via:
`Registered Tool Permissions ∩ Agent Role Permissions ∩ Task-Granted Permissions ∩ SecurityGateway Policy`.
Skills provide procedural guidance only and never grant tool permissions.

## Idempotency & Crash Recovery
Each tool call uses a deterministic idempotency key `execId:turn:callId:toolId`. Completed tool calls are persisted in `tool_calls` before returning observations to the model; resuming an execution skips already-completed idempotent calls.
