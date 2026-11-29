# AEGIS 3.0 — Phase 9.4 Integration Gap Analysis

- **Reused**: `computePackageManifestHash()` (`jarvisSkillRouter.ts`), `SkillSecurityScanner` (`skillSecurityScanner.ts`), `SecurityGateway`.
- **Phase 9.4 Addition**: `SkillEvolutionService` (`src/core/skillEvolutionService.ts`) with capability gap detection, immutable candidate snapshots, `SANDBOX_UNAVAILABLE` gate for executable scripts, instruction-only baseline-vs-candidate evaluation, Auditor review, Owner-only activation, and rollback.
