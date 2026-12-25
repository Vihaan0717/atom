# ATOM — Milestone 01.1 Review Findings

**Date:** 2026-12-25  
**Starting Commit:** `18b52b4406c01d4b1833896fde079d82fdab6ff8`

## Findings Addressed
1. **Committed Test Incompatibility (`tests/memoryFirstRecall1k.test.ts`)**: Restored from `18b52b4` and migrated to `await mem.storeVerified({ ..., approvedBy: 'test_fixture' })` and `await mem.recall(...)` so `npm run typecheck` passes on the committed tree.
2. **Verification Governance (`src/core/memoryFirstRecall.ts`)**:
   - Added `storeCandidate()` (always `verificationStatus: 'unverified'`; resets existing verified records to `'unverified'` on update).
   - Added `approveMemory(query, approvedBy, evidenceRefs)` and `supersedeMemory(query, supersededBy)`.
   - `storeVerified()` no longer defaults to `'verified'` without `approvedBy`.
3. **Persistence Hardening (`src/node/localMemoryStore.ts`)**:
   - Added `isValidMemoryRecord()` validation on load.
   - Enforced `maxEntries` in both the internal `Map` and on disk (including on reload).
   - Preserved corrupted files as `*.corrupt.<timestamp>` and exposed `getStatus()`.
   - Handled failed writes by cleaning up `.tmp.<pid>` files and recording `lastError`.
4. **Private Memory Data Path (`src/cli/aegisLocalCli.ts`, `.gitignore`)**:
   - Moved default storage from `.aegis-memory.json` to `%LOCALAPPDATA%\Atom\memory.json` (`getDefaultLocalMemoryPath()`).
   - Added `.aegis-memory.json` and `.aegis-memory.json.*` to `.gitignore`.
5. **Runtime & Process Restart Proof (`tests/milestone01MemoryRecall.test.ts`)**:
   - Added disk-backed `LocalFileMemoryRepository` + `LocalActionRunner` model-bypass test (`modelInvoked: false`, `modelInvocations === 0`).
   - Added real child-process exit & restart test (`spawnSync('npx', ['tsx', ...])` across two separate OS processes).
