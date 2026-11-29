# AEGIS 3.0 — Live Endpoint Matrix (`127.0.0.1:8790`)

| Endpoint | Method | Status | Observed Result |
| :--- | :--- | :--- | :--- |
| `/api/health` | `GET` | **PASS** | `200`, `status: "operational"`, `persistence: "d1"` |
| `/api/tasks` (unauth) | `GET` | **PASS** | `401` rejected |
| `/api/jarvis/command` (empty) | `POST` | **PASS** | `400` rejected |
| `/api/skills/import` -> `/approve` -> `/revoke` | `POST` | **PASS** | `201` -> `200` (SHA-256 `cc4be1cd...`) -> `200` |
| `/api/jarvis/command` (with approved skill) | `POST` | **PASS** | `201`, `task.status: "completed"`, `injectedSkills: ["live-audit-skill"]` |
| `/api/executions/react` | `POST` | **PASS** | `201`, `execution.status: "completed"` |
| `/api/browser/health` | `GET` | **PASS** | `200`, `provider: "mock"`, `available: true` |
| `/api/usage` | `GET` | **PASS** | `200`, `requestsCount: 3`, `tokensUsed: 316` |
