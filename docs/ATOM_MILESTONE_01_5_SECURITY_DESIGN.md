# ATOM — Milestone 01.5 Security Design
## Production Key Management, Owner Authentication & Complete Memory Integrity

**Date:** 2026-12-25  
**Starting Commit:** `46cb0fc1ef32f8203fbfe4cd33fb05e417db12a6`

---

## 1. OS-Backed Key Lifecycle (`src/node/localKeyProvider.ts`)
- **Storage**: `%LOCALAPPDATA%\Atom\memory.key.dpapi` (Windows DPAPI `CurrentUser` scope via `ConvertFrom-SecureString` / `ConvertTo-SecureString`).
- **Generation**: 256-bit random key (`randomBytes(32).toString('hex')`) generated once on first-time setup (`createIfMissing = true`).
- **Fail-Closed**: If an existing key file is empty, corrupted, or inaccessible (`createIfMissing = false` or decryption failure), `LocalKeyProvider` throws immediately instead of silently regenerating a new key.
- **Rotation**: `rotateKey()` generates and persists a new DPAPI-protected 256-bit key.

## 2. Authority & Owner Principal (`src/core/memoryFirstRecall.ts`)
- Removed `getSigningKey()` from `MemoryApprovalAuthority` so raw signing keys are never exposed.
- `OwnerPrincipal` (`cloudflare_access | os_local_owner`) + `authorizeOwnerPrincipal()` requires `authenticated: true` and `'memory:approve'` permission.

## 3. Canonical Full-Record HMAC-SHA256
- `computeRecordMac()` / `computeSyncRecordMac()` serialize **all** security-relevant fields (`id`, `originalQuery`, `normalizedKey`, `answer`, `domain`, `verificationStatus`, `confidence`, `source`, `evidenceRefs`, `approvedBy`, `createdAt`, `updatedAt`, `version`, `contentHash`, `supersededBy`, `history`), excluding only `recordMac`.
- `LocalFileMemoryRepository` requires `signingKey` in its constructor (no unauthenticated fallback) and verifies `recordMac` on every load and upsert.
