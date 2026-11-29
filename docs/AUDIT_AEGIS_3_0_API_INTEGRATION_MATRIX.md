# AEGIS 3.0 — API Integration Matrix

| UI / Caller | Endpoint | Backend Service | Storage |
|---|---|---|---|
| Health | `GET /api/health` | `agentRegistry`, `QuotaGuard` | In-memory |
| JARVIS | `POST /api/jarvis/command` | `SwarmOrchestrator`, `CommanderService` | `D1*Repository` / `InMemory*` |
| Tasks | `GET /api/tasks`, `/messages`, `/runs`, `/cancel`, `/retry` | `AgentCommunicationBus`, `TaskRepository` | `D1*Repository` / `InMemory*` |
| Swarm & SSE | `GET /api/swarm/status`, `/workers`, `/events`, `/events/stream` | `WorkerRuntimeService`, `SwarmEventBus` | In-memory |
| Growth & Skills | `/api/growth/*`, `/api/skills/*` | `GrowthService`, `GrowthResearchService`, `JarvisSkillRouter` | In-memory |
| Intelligence & Research | `/api/intelligence/*`, `/api/research/proposals` | `AgentIdentityRegistry`, `FailureMemoryService`, `AutonomousResearchService` | In-memory |
