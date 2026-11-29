# AEGIS 3.0 — GREENSPROUT-001 Stage 1.2 Runtime Verification

- **Target**: `http://127.0.0.1:8787` (Local Wrangler Worker + Local D1 `aegis-db`)
- **Model Provider**: `MOCK` (`Gemini:MOCK` in `/api/providers/status`)
- **Task ID**: `task-f0ee1bee-703b-4b41-8158-c14a19e6f2c4`
- **Workflow ID**: `wf-3b5fbb33-726e-409a-876b-ba69b26d5b8f`

| Agent | Run / Execution ID | Status | Classification |
|---|---|---|---|
| `01:jarvis` | `POST /api/jarvis/command` (`201`) | `completed` | `PASS` (orchestration) / `MOCK` (model) |
| `02:commander` | `CommanderService.decomposeAndAssign` | `completed` | `PASS` |
| `03:research` | `run-87e090c1-62f2-444d-8473-5b6990ac643d` | `completed` | `MOCK` |
| `04:developer` | `run-6f4f14a2-6c5d-4571-b2a1-314668868be5` | `completed` | `MOCK` |
| `05:analyst` | `run-aa0f6ba6-340a-4c94-ae61-17e5a902ba2e` | `completed` | `MOCK` |
| `06:auditor` | `run-c3c26042-db3d-44b5-8ad0-cded4748660c` | `completed` | `PASS` |
| `07:automation` | `run-c3e2321e-716b-4b22-84a7-f85d3e76dfc4` + `job-daily-health` (`executed: true`) | `completed` | `PASS` (fixture) / `MOCK` (model) |
| `08:memory` | `run-2a56418a-fd19-4359-bdfa-10c1dde453a3` | `completed` | `MOCK` |
| `09:document` | `run-6f7c6ad1-d84f-4207-b17c-e2c7707e0636` | `completed` | `MOCK` |
| `10:business_development` | `run-5c0ebaa4-9924-49fd-bbac-ce5468b345d1` | `completed` | `MOCK` |
