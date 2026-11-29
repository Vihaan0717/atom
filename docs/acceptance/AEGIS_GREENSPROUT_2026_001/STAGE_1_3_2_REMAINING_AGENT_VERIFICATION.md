# AEGIS 3.0 — GREENSPROUT-001 Stage 1.3.2 Remaining Agent Verification

- **Provider**: `gemini` (`gemini-3.6-flash`, `LIVE`)
- **Usage**: `requestsCount: 8` (`+3` from Stage 1.3.2), `tokensUsed: 4003 / 50000`
- **Task ID**: `task-c805ef62-293d-4458-92df-611d62efa51b` (`wf-53ee8162-b0ff-44b0-9a5a-a73bbc13ebf3`)

## Complete 10-Agent Acceptance Matrix (Stage 1.3.1 + 1.3.2)

| Agent | Execution / Operation ID | Classification |
|---|---|---|
| `01:jarvis` | `POST /api/jarvis/command` (`201`) | `DETERMINISTIC_ORCHESTRATION` / `LIVE_OPERATION` |
| `02:commander` | `CommanderService.decomposeAndAssign` | `DETERMINISTIC_ORCHESTRATION` |
| `03:research` | `run-8c3d6268-4cd8-4ba1-afa8-ffefae1ba938` | `LIVE_MODEL` |
| `04:developer` | `run-20f1c596-57ee-4646-aa1b-d4c618b9e406` | `LIVE_MODEL` |
| `05:analyst` | `run-f3ab24e1-f2fe-4f78-9caa-73c4abace563` | `LIVE_MODEL` |
| `06:auditor` | `run-b1033bb3-b888-4879-8dd6-adddf4f106ce` + 4 Stage 1.3.1 runs | `LIVE_OPERATION` |
| `07:automation` | `run-d11fb659-79c6-48a1-a10e-58570e6cef28` + `job-daily-health` (`executed: true`) | `LIVE_MODEL` + `LIVE_OPERATION` |
| `08:memory` | `run-846c3ec2-f60c-4bf3-b3f5-bef7d41f6a22` + `mem-b894a3e5-...` (`retrievedCount: 1`) | `LIVE_MODEL` + `LIVE_OPERATION` |
| `09:document` | `run-7c8a2127-e58c-4829-a8d1-6dbe29b9cc43` | `LIVE_MODEL` |
| `10:business_development` | `run-c24b7065-d88f-42d5-9411-055b30ef1fce` + `pros-8b21eb16-...` (`VERIFIED`) | `LIVE_MODEL` + `LIVE_OPERATION` |
