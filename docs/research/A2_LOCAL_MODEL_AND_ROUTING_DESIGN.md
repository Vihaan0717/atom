# AEGIS Adaptive Core A2 — Research & Design Document
## Local Model Gateway, Hardware-Aware Routing & Escalation Design

### 1. Mission and Context
The objective of A2 is to enable AEGIS to execute tasks using the least expensive, sufficiently capable intelligence tier, maximizing local zero-cost computation while preserving strict safety, privacy, and budget boundaries.

```
                      ┌────────────────────────────────────────┐
                      │              User Task                 │
                      └──────────────────┬─────────────────────┘
                                         │
                      ┌──────────────────▼─────────────────────┐
                      │         Adaptive Model Router          │
                      │  (Intent, Complexity, Budget, Risk)    │
                      └──────────────────┬─────────────────────┘
                                         │
        ┌──────────────┬─────────────────┼─────────────────┬──────────────┐
        │              │                 │                 │              │
 ┌──────▼──────┐┌──────▼──────┐   ┌──────▼──────┐   ┌──────▼──────┐┌──────▼──────┐
 │   Tier 0    ││   Tier 1    │   │   Tier 2    │   │   Tier 3    ││   Tier 4    │
 │Deterministic││ Small Local │   │Strong Local │   │Approved Ext.││ Human Owner │
 │ Code/Tools  ││ SLM (1-3B)  │   │ Model (7B+) │   │ Cloud/AGY   ││  Approval   │
 └─────────────┘└─────────────┘   └─────────────┘   └─────────────┘└─────────────┘
```

---

### 2. Local Sidecar Topology & Security Isolation

A Cloudflare Worker executing on edge nodes cannot reach `127.0.0.1` on the developer's laptop. When running locally via Wrangler or Node test runners, loopback access is supported only through an authenticated, bounded sidecar process.

```
┌─────────────────────────────────┐           ┌──────────────────────────────────┐
│        AEGIS Application        │           │     Local Model Sidecar          │
│   (Worker / Local Runtime)      │  Bearer   │      (Node.js Loopback)          │
│                                 ├──────────►│      http://127.0.0.1:11435      │
│  - AgentRuntimeCoordinator      │   Auth    │                                  │
│  - ModelRouter                  │           │  - Strict Auth Verification      │
│  - LocalModelGateway            │           │  - Request Schema Validation     │
└─────────────────────────────────┘           │  - Concurrency Lock (Max 1)      │
                                              │  - Token/Latency Telemetry       │
                                              └─────────────────┬────────────────┘
                                                                │
                                                                │ Loopback (No Auth)
                                                                ▼
                                              ┌──────────────────────────────────┐
                                              │          Ollama Engine           │
                                              │      http://127.0.0.1:11434      │
                                              │  (Non-Exposed Native Daemon)     │
                                              └──────────────────────────────────┘
```

#### Security Guardrails
1. **Strict Loopback Binding**: Sidecar listens strictly on `127.0.0.1` and port 11435. Rejects any attempt to bind to `0.0.0.0` or external network interfaces.
2. **Session Bearer Token**: Generated at runtime using `crypto.randomUUID()`. Required on all endpoints except `/health` (which reports status without leaking configuration).
3. **No Direct Frontend Exposure**: The sidecar does not expose CORS headers for external origins and is strictly intended for server-to-server loopback communication.
4. **No Arbitrary Commands**: Sidecar exposes only `/health`, `/models`, `/capabilities`, `/chat`, `/cancel`, and `/metrics`. Model pulls, file writes, and shell execution are rejected.

---

### 3. Model Inventory & Host Hardware Assessment

#### Actual Measured Host Profile:
- **Processor**: AMD Ryzen 7 4800H with Radeon Graphics (8 Cores, 16 Logical Processors)
- **Total Physical RAM**: 16,168,544 KB (~15.4 GB)
- **Free Physical RAM**: ~6,627,016 KB (~6.3 GB)
- **Graphics Controller**: AMD Radeon Graphics (Integrated VRAM)
- **Ollama Status**: Not installed or not in PATH (`BLOCKED_CONFIGURATION`).

#### Hardware-Aware Model Compatibility Guidelines:
1. **Tier 1 (SLM)**: Recommended models are Qwen2.5-Coder-1.5B or Qwen2.5-3B (Q4_K_M quantization). Memory footprint: ~1.2 GB to ~2.2 GB. This fits comfortably within the 6.3 GB free RAM budget.
2. **Tier 2 (Stronger Local)**: Qwen2.5-Coder-7B or Llama-3.1-8B (Q4_K_M). Memory footprint: ~4.8 GB to ~5.5 GB. Requires closing background applications to prevent paging.
3. **Incompatible Models**: Any 14B, 32B, or 70B models exceed available physical RAM and would cause extreme system degradation.

---

### 4. Routing Decision Engine Specification

The router produces a fully auditable `RoutingDecision`:
```typescript
export interface RoutingDecision {
  selectedTier: ModelTier;
  adapterName: string;
  modelId?: string;
  reason: string;
  requiresOwnerApproval: boolean;
  estimatedCost: string;
  fallbackPath?: ModelTier;
  candidateTiersEvaluated: Array<{
    tier: ModelTier;
    evaluated: boolean;
    available: boolean;
    rejectReason?: string;
  }>;
}
```

The router strictly adheres to deterministic prioritization:
- If a task is solvable via code/validators/tools $\to$ **Tier 0**.
- If a task involves payments, destructive actions, or privilege elevation $\to$ **Tier 4** (Human Gate).
- If Tier 1 suffices $\to$ verify SLM health $\to$ **Tier 1**.
- If task demands deep reasoning or coding $\to$ attempt **Tier 2**. If Tier 2 model is uninstalled/unreachable $\to$ log `tier_unavailable` $\to$ escalate to **Tier 3** (if cloud is enabled) or **Tier 4** (Human Handoff).
