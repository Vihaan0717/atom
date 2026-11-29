# AEGIS 3.0 — Phase 8.1.5 Invocation Report

- **Integrity Verification**: `invokeForObjectiveAsync()` recalculates SHA-256 of `instructions` and compares against `approvedContentHash` before loading into context. Tampered skills are blocked.
