# AEGIS 3.0 — System Architecture

## Overview
AEGIS 3.0 is a TypeScript-first, cloud-native multi-agent personal AI operating system designed to run within a ₹0 budget on Cloudflare's free tier (Workers, D1, R2, Workers AI) with a React + Vite + TypeScript dashboard.

## Architectural Layers

```
┌─────────────────────────────────────────────────────────────┐
│                  React + Vite Dashboard                     │
│  (JARVIS Command Center, Agent Monitor, Tasks, Security)    │
└───────────────────────────┬─────────────────────────────────┘
                            │ HTTPS / JSON API
┌───────────────────────────▼─────────────────────────────────┐
│             Independent Security & Permission Gateway       │
│  (Enforced in application code; validates every tool/action)│
└───────────────────────────┬─────────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────────┐
│                    AEGIS Core Runtime                       │
│  • Agent Registry (9 fixed roles)                           │
│  • Skill & Tool Registries                                  │
│  • Task & Workflow Persistence (D1)                         │
│  • Provider-Neutral AI Adapter (Mock / Gemini / Workers AI) │
│  • Usage & Quota Guard                                      │
└─────────────────────────────────────────────────────────────┘
```

## Key Design Decisions
1. **Single Shared Inference Gateway**: All 9 logical agents share one provider-neutral AI adapter rather than running 9 separate model servers.
2. **Cloudflare Workers + D1**: Selected for zero-cost serverless execution, built-in SQLite (D1), and Cron Triggers without managing an always-on server.
3. **Mock-First Development**: A deterministic `MockModelAdapter` enables full offline/CI testing with zero API token consumption.
4. **Strict Separation of Concerns**:
   - **JARVIS** is the user's personal interface and executive assistant.
   - **Commander** is the swarm's operational orchestrator.
   - **Auditor** is the independent safety and correctness authority.
   - **Security Gateway** is application-level code that no agent can bypass.
