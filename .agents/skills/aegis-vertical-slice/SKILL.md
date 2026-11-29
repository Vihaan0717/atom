---
name: aegis-vertical-slice
description: Procedure for implementing a complete, tested vertical slice in AEGIS 3.0 while respecting ₹0 budget and security invariants.
---

# AEGIS Vertical Slice Procedure

1. **Check Constraints**: Verify the feature respects the ₹0 budget, cloud-first execution, and 9-agent boundary.
2. **Design & Types**: Define TypeScript interfaces and D1 schema changes if needed.
3. **Security First**: Register any new permissions in the Permission Registry and enforce them via the Security Gateway.
4. **Implement**: Write modular TypeScript code with no hard-coded secrets.
5. **Test**: Write Vitest unit/integration tests covering happy paths, permission denials, and quota exhaustion.
6. **Document**: Update `TASKS.md` and `CHANGELOG.md`.
