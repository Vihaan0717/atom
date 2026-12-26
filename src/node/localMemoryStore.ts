/**
 * LocalFileMemoryRepository — Bounded, persistent local JSON store for Node.js/Windows
 * runtime. Kept separate from Cloudflare Worker bundles.
 */

import { createHmac, randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  authorizeOwnerPrincipal,
  computeSimpleHash,
  type MemoryRecallRepository,
  type OwnerPrincipal,
  type VerifiedMemoryRecord,
} from '../core/memoryFirstRecall';

export interface LocalMemoryStoreStatus {
  ok: boolean;
  path: string;
  count: number;
  maxEntries: number;
  lastError: string | null;
}

export function getDefaultLocalMemoryPath(): string {
  const base = process.env.LOCALAPPDATA || homedir();
  return join(base, 'Atom', 'memory.json');
}

function computeSyncRecordMac(signingKey: string, r: VerifiedMemoryRecord): string {
  const canonical = JSON.stringify({
    id: r.id,
    originalQuery: r.originalQuery,
    normalizedKey: r.normalizedKey,
    answer: r.answer,
    domain: r.domain,
    verificationStatus: r.verificationStatus,
    confidence: r.confidence,
    source: r.source,
    evidenceRefs: r.evidenceRefs,
    approvedBy: r.approvedBy ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    version: r.version,
    contentHash: r.contentHash,
    supersededBy: r.supersededBy ?? null,
    history: r.history ?? [],
  });
  return createHmac('sha256', signingKey).update(canonical).digest('hex');
}

function isValidMemoryRecord(rec: unknown, signingKey?: string): rec is VerifiedMemoryRecord {
  if (!rec || typeof rec !== 'object') return false;
  const r = rec as Record<string, unknown>;
  const baseValid =
    typeof r.id === 'string' &&
    typeof r.originalQuery === 'string' &&
    typeof r.normalizedKey === 'string' &&
    r.normalizedKey.length > 0 &&
    typeof r.answer === 'string' &&
    typeof r.domain === 'string' &&
    (r.verificationStatus === 'verified' ||
      r.verificationStatus === 'unverified' ||
      r.verificationStatus === 'superseded') &&
    typeof r.confidence === 'number' &&
    Number.isFinite(r.confidence) &&
    typeof r.source === 'string' &&
    Array.isArray(r.evidenceRefs) &&
    typeof r.createdAt === 'string' &&
    typeof r.updatedAt === 'string' &&
    typeof r.version === 'number' &&
    Number.isInteger(r.version) &&
    r.version >= 1 &&
    typeof r.contentHash === 'string';

  if (!baseValid) return false;
  if (r.contentHash !== computeSimpleHash(`${r.normalizedKey}:${r.answer}`)) return false;
  if (r.verificationStatus === 'verified') {
    if (typeof r.approvedBy !== 'string' || !r.approvedBy.trim()) return false;
    if (r.source === 'model_generated') return false;
  }
  if (signingKey) {
    const typed = r as unknown as VerifiedMemoryRecord;
    if (typeof typed.recordMac !== 'string' || typed.recordMac !== computeSyncRecordMac(signingKey, typed)) {
      return false;
    }
  }
  return true;
}

export class LocalFileMemoryRepository implements MemoryRecallRepository {
  private records = new Map<string, VerifiedMemoryRecord>();
  private lastError: string | null = null;

  constructor(
    private readonly filePath: string,
    private readonly maxEntries = 5000,
    private readonly signingKey: string,
    private readonly lockTimeoutMs = 500
  ) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1) {
      throw new RangeError('maxEntries must be a positive integer.');
    }
    if (!signingKey || signingKey.length < 8) {
      throw new Error('A valid signingKey is required for LocalFileMemoryRepository.');
    }
    this.loadFromDisk(false);
  }

  getStatus(): LocalMemoryStoreStatus {
    return {
      ok: this.lastError === null,
      path: this.filePath,
      count: this.records.size,
      maxEntries: this.maxEntries,
      lastError: this.lastError,
    };
  }

  private enforceCapacity(): void {
    while (this.records.size > this.maxEntries) {
      const oldestKey = this.records.keys().next().value;
      if (oldestKey === undefined) break;
      this.records.delete(oldestKey);
    }
  }

  private get quarantinePath(): string {
    return `${this.filePath}.quarantine.json`;
  }

  acknowledgeQuarantineAndReset(principal: OwnerPrincipal): boolean {
    if (!authorizeOwnerPrincipal(principal)) {
      return false;
    }
    return this.withFileLock(() => {
      if (existsSync(this.quarantinePath)) {
        try {
          const q = JSON.parse(readFileSync(this.quarantinePath, 'utf8')) as { backupPath?: string };
          if (q.backupPath && !existsSync(q.backupPath)) {
            if (existsSync(this.filePath)) {
              // Complete interrupted backup rename before clearing quarantine
              renameSync(this.filePath, q.backupPath);
            } else {
              this.lastError = 'Quarantine backup missing; refusing to clear quarantine.';
              return false;
            }
          }
        } catch {
          return false;
        }
        unlinkSync(this.quarantinePath);
      }
      this.records.clear();
      this.lastError = null;
      return true;
    });
  }

  private quarantineCorruptedDatabase(reason: string, alreadyLocked: boolean): void {
    const run = () => {
      if (existsSync(this.quarantinePath) || !existsSync(this.filePath)) return;
      // Re-read and revalidate under lock so a stale pre-lock read never quarantines a recovered DB
      try {
        const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as unknown;
        if (Array.isArray(parsed) && parsed.every((r) => isValidMemoryRecord(r, this.signingKey))) {
          return;
        }
      } catch {
        // Still corrupted; proceed with quarantine
      }
      const backupPath = `${this.filePath}.corrupt.${Date.now()}.${randomUUID().slice(0, 8)}`;
      const tmpQ = `${this.quarantinePath}.tmp.${process.pid}`;
      const fd = openSync(tmpQ, 'w');
      try {
        writeFileSync(
          fd,
          JSON.stringify({
            backupPath,
            reason,
            quarantinedAt: new Date().toISOString(),
          }),
          'utf8'
        );
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      renameSync(tmpQ, this.quarantinePath);
      if (existsSync(this.filePath)) {
        renameSync(this.filePath, backupPath);
      }
    };
    if (alreadyLocked) {
      run();
    } else {
      this.withFileLock(run);
    }
  }

  private loadFromDisk(allowFlushOnCap: boolean, alreadyLocked = false): boolean {
    if (existsSync(this.quarantinePath)) {
      this.records.clear();
      try {
        const q = JSON.parse(readFileSync(this.quarantinePath, 'utf8')) as { reason?: string };
        this.lastError = `Database is quarantined: ${q.reason ?? 'corrupted storage'}`;
      } catch {
        this.lastError = 'Database is quarantined.';
      }
      return false;
    }
    if (!existsSync(this.filePath)) {
      this.records = new Map();
      this.lastError = null;
      return true;
    }
    try {
      const raw = readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) {
        throw new Error('Memory store root is not an array.');
      }
      const nextRecords = new Map<string, VerifiedMemoryRecord>();
      let discarded = 0;
      for (const rec of parsed) {
        if (isValidMemoryRecord(rec, this.signingKey)) {
          nextRecords.delete(rec.normalizedKey);
          nextRecords.set(rec.normalizedKey, rec);
        } else {
          discarded++;
        }
      }
      if (discarded > 0) {
        this.records.clear();
        this.lastError = `${discarded} record(s) failed integrity verification; original database preserved untouched on disk.`;
        this.quarantineCorruptedDatabase(this.lastError, alreadyLocked);
        return false;
      }
      this.records = nextRecords;
      const beforeCap = this.records.size;
      this.enforceCapacity();
      if (allowFlushOnCap && this.records.size < beforeCap) {
        this.flushToDisk();
      }
      this.lastError = null;
      return true;
    } catch (err) {
      this.records.clear();
      this.lastError = err instanceof Error ? err.message : String(err);
      this.quarantineCorruptedDatabase(this.lastError, alreadyLocked);
      return false;
    }
  }

  private flushToDisk(): void {
    const tmpPath = `${this.filePath}.tmp.${process.pid}`;
    try {
      const dir = dirname(this.filePath);
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
      const entries = Array.from(this.records.values());
      writeFileSync(tmpPath, JSON.stringify(entries, null, 2), 'utf8');
      renameSync(tmpPath, this.filePath);
      this.lastError = null;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      try {
        if (existsSync(tmpPath)) unlinkSync(tmpPath);
      } catch {
        // Ignore cleanup failure
      }
      throw err;
    }
  }

  private withFileLock<T>(fn: () => T): T {
    const dir = dirname(this.filePath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
    const lockPath = `${this.filePath}.lock`;
    const ownerToken = randomUUID();
    const maxAttempts = Math.max(1, Math.ceil(this.lockTimeoutMs / 10));
    let fd: number | null = null;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        fd = openSync(lockPath, 'wx');
        try {
          writeFileSync(
            fd,
            JSON.stringify({ pid: process.pid, acquiredAt: new Date().toISOString(), ownerToken }),
            'utf8'
          );
        } catch (writeErr) {
          try {
            closeSync(fd);
          } catch {
            // ignore
          }
          fd = null;
          this.unlinkLockIfOwned(lockPath, ownerToken);
          throw writeErr;
        }
        break;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code !== 'EEXIST' || attempt === maxAttempts - 1) {
          throw new Error(
            `Failed to acquire memory store lock at ${lockPath} within ${this.lockTimeoutMs}ms. If no writer process is active, remove the stale lock manually.`
          );
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
      }
    }
    try {
      return fn();
    } finally {
      if (fd !== null) {
        try {
          closeSync(fd);
        } catch {
          // ignore
        }
      }
      this.unlinkLockIfOwned(lockPath, ownerToken);
    }
  }

  private unlinkLockIfOwned(lockPath: string, ownerToken: string): void {
    try {
      if (!existsSync(lockPath)) return;
      const meta = JSON.parse(readFileSync(lockPath, 'utf8')) as { ownerToken?: string };
      if (meta.ownerToken !== ownerToken) return;
      const releasePath = `${lockPath}.releasing.${ownerToken}`;
      renameSync(lockPath, releasePath);
      const verified = JSON.parse(readFileSync(releasePath, 'utf8')) as { ownerToken?: string };
      if (verified.ownerToken === ownerToken) {
        unlinkSync(releasePath);
      }
    } catch {
      // Never delete a lock whose ownership cannot be verified
    }
  }

  getByNormalizedKey(normalizedKey: string): VerifiedMemoryRecord | null {
    if (!this.loadFromDisk(false)) return null;
    const rec = this.records.get(normalizedKey);
    return rec ? structuredClone(rec) : null;
  }

  private writeRecord(record: VerifiedMemoryRecord): void {
    if (!isValidMemoryRecord(record, this.signingKey)) {
      throw new Error('Invalid VerifiedMemoryRecord.');
    }
    this.records.delete(record.normalizedKey);
    this.records.set(record.normalizedKey, record);
    this.enforceCapacity();
    this.flushToDisk();
  }

  insertIfAbsent(record: VerifiedMemoryRecord): boolean {
    return this.withFileLock(() => {
      if (!this.loadFromDisk(true, true)) return false;
      if (this.records.has(record.normalizedKey)) return false;
      this.writeRecord(record);
      return true;
    });
  }

  upsertIfVersionMatches(record: VerifiedMemoryRecord, expectedVersion: number): boolean {
    return this.withFileLock(() => {
      if (!this.loadFromDisk(true, true)) return false;
      const existing = this.records.get(record.normalizedKey);
      if (!existing || existing.version !== expectedVersion) return false;
      this.writeRecord(record);
      return true;
    });
  }

  count(): number {
    this.loadFromDisk(false);
    return this.records.size;
  }
}
