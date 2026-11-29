# AEGIS 3.0 — CAP-03 Implementation Plan (Bounded ReAct Tool Execution Engine)

**Date**: 2026-11-29  
**Baseline Commit**: `7190fdcaf34014ba6c4bd6c050190cbc5179e6b9` (local-only)

## 1. Existing Contracts Audited
- **AIAdapter (`src/core/aiAdapter.ts`)**: `parseGeminiResponse` extracts `text` and `functionCall` parts; `GeminiModelAdapter.generate()` currently throws `MODEL_TOOL_CALL_UNSUPPORTED` when `functionCalls.length > 0 && !text.trim()`.
- **ToolRegistry (`src/core/toolRegistry.ts`)**: Defines `CORE_TOOLS` metadata (`tool.d1_tasks`, `tool.security_gateway`, `tool.quota_guard`, `tool.mock_llm`), without executable schemas or handlers.
- **SecurityGateway (`src/core/securityGateway.ts`)**: Enforces `AGENT_PERMISSIONS` + `IMMUTABLE_DENIED_PERMISSIONS` in TypeScript code.
- **DAG & Persistence**: `WorkflowDagEngine` (`src/core/workflowDagEngine.ts`) validates acyclic graphs; `repositories.ts` and `cap02Repositories.ts` provide D1 prepared-statement + `batch()` persistence.

## 2. Design Decision: Bounded ReAct Executor vs Cloudflare Workflows
- **Decision**: Implement `ReactToolEngine` as a bounded, deterministic, D1-persisted state machine inside AEGIS's existing orchestration layer rather than migrating to Cloudflare Workflows.
- **Rationale**: A synchronous/short-lived model-tool-observation turn (<= 4 turns, <= 20s) needs immediate D1 state persistence, low latency, and deterministic local unit testing without cloud-vendor lock-in.

## 3. Files to Create / Modify
- `migrations/0007_cap03_tool_execution.sql`: Additive tables `tool_executions`, `tool_calls`, `tool_approvals` + indexes.
- `src/core/cap03Repositories.ts`: `D1ToolExecutionRepository` & `InMemoryToolExecutionRepository`.
- `src/core/aiAdapter.ts`: `NormalizedToolCall`, `NormalizedModelTurn`, `normalizeModelTurn()`, and `AIResponse.toolTurn`.
- `src/core/toolRegistry.ts`: Strict schema validation, risk classes (`read_only`, `workspace_write`, `local_execution`, `external_access`, `sensitive_or_destructive`), and safe first tool executors.
- `src/core/reactToolEngine.ts`: Bounded ReAct loop (`completed`, `failed`, `blocked_policy`, `awaiting_approval`, `budget_exhausted`, `cancelled`, `max_steps_reached`), loop detection, idempotency, retries, and `UNTRUSTED_TOOL_OBSERVATION` delimiting.
- `src/worker/index.ts`: Execution, status, cancel, and owner-approval routes.
- `tests/cap03.test.ts`: Comprehensive unit, security, idempotency, and D1 persistence tests.
