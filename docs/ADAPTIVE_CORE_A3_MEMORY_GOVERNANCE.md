# AEGIS Adaptive Core A3 — Memory Governance & Curation

### 1. Governed Memory vs. Uncontrolled Modification

The Adaptive Core strictly distinguishes between:
- **Episodic Experience**: Immutable historical records of tasks, turn counts, tool observations, and outcomes.
- **Candidate Lessons**: Hypotheses extracted from task execution that require evidence and verification.
- **Active Procedural Memory**: High-confidence, verified fixes promoted to CAP-07 knowledge storage for future retrieval.
- **Skills**: Fully executable procedures governed by CAP-02 AST scanning, content-hash binding, and human owner sign-off.

```
Candidate Lesson Proposal
          │
          ▼
   [Evidence Check]
   - Validates error trace and verified fix
   - Redacts keys, Bearer tokens, phone numbers
          │
          ▼
   [Deduplication & Contradiction]
   - Content hash & deduplication key match
   - Opposing fixes recorded in learning_contradictions
          │
          ▼
   [Lifecycle Promotion]
   - VERIFIED ──► APPROVAL_PENDING ──► ACTIVE
          │
          ▼
   [CAP-07 Knowledge Memory]
   - Stored under category 'procedural' with confidenceLabel 'corroborated'
```

---

### 2. Scope Isolation & Security Boundaries

1. **Tenant / Scope Enforcement**:
   - Every experience and proposal carries an explicit `scope` (e.g. `global`, `project:atom`, `agent:developer`).
   - Private project lessons cannot be retrieved or leaked into queries from unrelated projects.
2. **Untrusted Data Invariant**:
   - All retrieved memory records are treated as untrusted data.
   - Text stored in memories cannot elevate agent privileges, bypass `SecurityGateway`, or authorize prohibited tool operations.
3. **Redaction Policy**:
   - `RedactionFilter` scrubs Google API keys, OpenAI keys, GitHub PATs, Bearer tokens, passwords, and Indian mobile numbers (`+91...`) before any persistence.
