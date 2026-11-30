# AEGIS Adaptive Core A2 — Multi-Tier Routing Policy

### 1. Architectural Routing Hierarchy

AEGIS 3.0 evaluates incoming agent tasks through an inspectable, deterministic, 5-tier selection hierarchy designed to maximize zero-cost local execution:

```
Task Ingestion
  │
  ├─► [Policy Check: Destructive / Financial / Privilege Elevation?]
  │      └─► YES: Route immediately to Tier 4 (Human Owner Approval Gate)
  │
  ├─► [Tier 0: Solvable deterministically via code, linters, tools, FTS5?]
  │      └─► YES: Execute Tier 0 Deterministic (Zero Cost, Zero Tokens)
  │
  ├─► [Complexity Check: High complexity, deep coding, repeat failures?]
  │      ├─► YES: Evaluate Tier 2 (Strong Local Model)
  │      │     ├─► Tier 2 Installed & Fits RAM? ──► Execute Tier 2
  │      │     └─► Tier 2 Missing / Unhealthy? ──► Record `tier_unavailable`
  │      │           ├─► Cloud Tier Authorized? ──► Escalate to Tier 3
  │      │           └─► Cloud Disabled? ─────────► Escalate to Tier 4 (Human Handoff)
  │      │
  │      └─► NO: Evaluate Tier 1 (Small Local Model: 1.5B - 3B)
  │            ├─► Tier 1 Installed & Healthy? ──► Execute Tier 1
  │            └─► Tier 1 Missing? ──────────────► Fallback to Tier 0 / Tier 4
```

---

### 2. Explicit Tier Invariants

1. **Tier 0 (Deterministic)**: Never calls an LLM when deterministic algorithms, AST transformers, or database queries can satisfy the task.
2. **Tier 1 (SLM)**: Bounded to models requiring $\le 3\text{ GB}$ RAM. Ideal for JSON formatting, task triage, entity extraction, and intent classification.
3. **Tier 2 (Stronger Local)**: Optional at runtime. If absent or if host memory is constrained, the router **never silently mislabels Tier 1 as Tier 2**. It explicitly marks `tier_unavailable` in the audit trace.
4. **Tier 3 (Approved External Cloud / Antigravity)**: Disabled by default. Only accessible if `isCloudAllowed: true` is explicitly configured. External model calls consume zero funds without owner authorization.
5. **Tier 4 (Human Owner)**: Non-delegable human gate. Mandatory for financial transactions, destructive file deletions, policy modifications, and irreversible real-world actions.
