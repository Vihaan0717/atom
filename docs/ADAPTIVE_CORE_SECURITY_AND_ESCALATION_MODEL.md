# AEGIS — Adaptive Agent Core
## Security, Isolation & Multi-Tier Escalation Model

### 1. Invariant Security Boundaries

AEGIS enforces strict autonomy boundaries implemented in immutable application code rather than soft model instructions:

1. **SecurityGateway as Code**: Agent role permissions (e.g. `secrets:read_raw`, `security:modify_policy`, `deploy:production`) cannot be altered or granted by models, memories, or skills.
2. **Untrusted Data Isolation**: All retrieved documents, web page contents, DOM trees, and error logs are wrapped in strict delimiters (`[UNTRUSTED_REFERENCE_CONTEXT]`, `[UNTRUSTED_TOOL_OBSERVATION]`). They are treated strictly as data payloads and never executed as prompt instructions.
3. **Loopback & Sidecar Isolation**:
   - The local model inference sidecar and Playwright browser bridge bind strictly to `127.0.0.1`.
   - All requests require local cryptographic bearer tokens (`PLAYWRIGHT_BRIDGE_TOKEN`, `LOCAL_INFERENCE_TOKEN`).
   - Remote workers cannot access local loopback ports without an explicit, authenticated reverse proxy or owner configuration.
4. **Zero Financial / Production Authority**:
   - The agent cannot execute payments, purchase subscriptions, or alter production Cloudflare routing without human owner sign-off.
   - Skill proposals and learning improvements require explicit owner approval via `/api/skills/:id/approve`.

---

### 2. Multi-Tier Escalation Framework

Escalation is not triggered merely because a task requires multiple turns. It follows a disciplined decision tree based on task risk, model capability, failure count, and token budgets:

```
Task Received
      │
      ▼
Can deterministic tools solve it completely? (Format, Lint, Test, FTS5)
      ├─► YES: Execute Tier 0 (Deterministic Tools) [Cost: ₹0, Latency: <50ms]
      │
      └─► NO: Does it fit within Tier 1 capability? (Triage, query rewrite, single-tool ReAct)
            │
            ├─► YES: Execute Tier 1 (Compact Local SLM) [Cost: ₹0]
            │          │
            │          ├─► Success: Complete
            │          │
            │          └─► Failure (Malformed tool call / Timeout / 2x repeated error)
            │                 │
            │                 ▼
            └─► Route to EscalationManager
                  │
                  ▼
Is multi-file reasoning or complex creative styling required?
      │
      ├─► YES (Tier 2 / Tier 3):
      │     - Prepare Compact Escalation Handoff Package
      │     - Check Owner Escalation Policy & Budget
      │     - If Cloud Allowed: Invoke Approved Model (Gemini Flash / Antigravity IDE)
      │     - If Cloud Disabled: Pause and report BLOCKED_CONFIGURATION / REQUIRE_OWNER_ACTION
      │
      └─► Critical / Destructive Action Required? (Deploy, Skill Promotion, Secret Access)
            │
            ▼
            Escalate to Tier 4 (Human Owner Approval Required)
```

---

### 3. Compact Escalation Handoff Contract

When an escalation occurs, the `EscalationManager` constructs an immutable JSON package:

```typescript
export interface EscalationHandoffPackage {
  escalationId: string;
  sourceTier: 'tier_0' | 'tier_1' | 'tier_2';
  targetTier: 'tier_2' | 'tier_3' | 'tier_4';
  reason: 'capability_exceeded' | 'repeated_failure' | 'malformed_tool_call' | 'security_boundary' | 'resource_budget_exhausted';
  taskObjective: string;
  acceptanceCriteria: string[];
  checkpointDetails: {
    gitCommit: string;
    branch: string;
  };
  attemptedTrace: {
    turnCount: number;
    toolCallIds: string[];
    lastObservations: string[];
    errorSummary: string;
  };
  relevantFiles: string[];
  unresolvedQuestions: string[];
  forbiddenActions: string[];
  createdAt: string;
}
```

The recipient (Antigravity IDE or human owner) receives the exact minimal context needed to resolve the blockage without re-running exploratory discovery from scratch.
