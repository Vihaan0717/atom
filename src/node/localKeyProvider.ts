/**
 * LocalKeyProvider — OS-backed (Windows DPAPI) user-scoped key lifecycle.
 *
 * - Generates a 256-bit random key once on first-time setup.
 * - Protects it at rest using Windows DPAPI (CurrentUser scope) in %LOCALAPPDATA%\Atom\memory.key.dpapi.
 * - Fails closed if an existing key file is corrupted or inaccessible (never silently regenerates).
 * - Supports explicit key rotation.
 */

import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export function getDefaultKeyPath(): string {
  const base = process.env.LOCALAPPDATA || homedir();
  return join(base, 'Atom', 'memory.key.dpapi');
}

function dpapiProtect(plaintext: string): string {
  if (process.platform !== 'win32') {
    throw new Error('DPAPI key protection is only supported on Windows.');
  }
  const ps = `
    $sec = ConvertTo-SecureString -String ${JSON.stringify(plaintext)} -AsPlainText -Force
    ConvertFrom-SecureString -SecureString $sec
  `;
  const res = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], {
    encoding: 'utf8',
  });
  if (res.status !== 0 || !res.stdout.trim()) {
    throw new Error(`DPAPI protect failed: ${res.stderr || 'unknown error'}`);
  }
  return res.stdout.trim();
}

function dpapiUnprotect(protectedText: string): string {
  if (process.platform !== 'win32') {
    throw new Error('DPAPI key unprotection is only supported on Windows.');
  }
  const ps = `
    $sec = ConvertTo-SecureString -String ${JSON.stringify(protectedText.trim())}
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
    try { [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr) }
    finally { [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
  `;
  const res = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], {
    encoding: 'utf8',
  });
  if (res.status !== 0 || !res.stdout.trim()) {
    throw new Error(`DPAPI unprotect failed: ${res.stderr || 'key corrupted or inaccessible'}`);
  }
  return res.stdout.trim();
}

export interface RotationJournal {
  stage: 'backup_created' | 'db_migrated' | 'key_activated';
  backupPath: string;
  protectedOldKey: string;
  protectedNewKey: string;
  startedAt: string;
}

export class LocalKeyProvider {
  constructor(private readonly keyPath: string = getDefaultKeyPath()) {}

  private writeJournalAtomic(journalPath: string, journal: RotationJournal): void {
    const tmp = `${journalPath}.tmp.${process.pid}`;
    writeFileSync(tmp, JSON.stringify(journal, null, 2), 'utf8');
    renameSync(tmp, journalPath);
  }

  private verifyDbRecordsWithKey(filePath: string, key: string): void {
    const raw = readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      throw new Error('Database root is not an array.');
    }
    const { createHmac } = require('node:crypto') as typeof import('node:crypto');
    for (const item of parsed) {
      if (!item || typeof item !== 'object') {
        throw new Error('Invalid record in database.');
      }
      const r = item as Record<string, unknown>;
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
      const expected = createHmac('sha256', key).update(canonical).digest('hex');
      if (r.recordMac !== expected) {
        throw new Error('Record failed HMAC verification during rotation recovery.');
      }
    }
  }

  private matchesExistingKey(expectedKey: string): boolean {
    if (!existsSync(this.keyPath)) return false;
    try {
      return this.loadExistingKey() === expectedKey;
    } catch {
      return false;
    }
  }

  private recoverIncompleteRotation(memoryFilePath: string): string | null {
    const journalPath = `${memoryFilePath}.rotation-journal.json`;
    if (!existsSync(journalPath)) return null;

    const raw = readFileSync(journalPath, 'utf8');
    const journal = JSON.parse(raw) as RotationJournal;
    if (
      !journal ||
      typeof journal.backupPath !== 'string' ||
      typeof journal.protectedOldKey !== 'string' ||
      typeof journal.protectedNewKey !== 'string'
    ) {
      throw new Error('Invalid rotation journal schema; failing closed.');
    }

    if (journal.stage === 'backup_created') {
      if (!existsSync(journal.backupPath)) {
        throw new Error('Rotation backup missing; failing closed without deleting journal.');
      }
      const oldKey = dpapiUnprotect(journal.protectedOldKey);
      this.verifyDbRecordsWithKey(journal.backupPath, oldKey);
      const bak = readFileSync(journal.backupPath, 'utf8');
      const tmpDb = `${memoryFilePath}.tmp.${process.pid}`;
      writeFileSync(tmpDb, bak, 'utf8');
      renameSync(tmpDb, memoryFilePath);
      if (!this.matchesExistingKey(oldKey)) {
        this.writeProtectedKey(oldKey);
      }
      unlinkSync(journalPath);
      return oldKey;
    }

    if (journal.stage === 'db_migrated') {
      const newKey = dpapiUnprotect(journal.protectedNewKey);
      this.verifyDbRecordsWithKey(memoryFilePath, newKey);
      this.writeProtectedKey(newKey);
      this.writeJournalAtomic(journalPath, { ...journal, stage: 'key_activated' });
      unlinkSync(journalPath);
      return newKey;
    }

    if (journal.stage === 'key_activated') {
      const newKey = dpapiUnprotect(journal.protectedNewKey);
      this.verifyDbRecordsWithKey(memoryFilePath, newKey);
      if (!this.matchesExistingKey(newKey)) {
        this.writeProtectedKey(newKey);
      }
      unlinkSync(journalPath);
      return newKey;
    }

    throw new Error('Unknown rotation journal stage; failing closed.');
  }

  /**
   * Safe production initialization:
   * - Recovers any incomplete rotation journal first.
   * - If key exists: decrypt and return it (fail closed if corrupted).
   * - If key is missing AND `memoryFilePath` already exists: FAIL CLOSED to prevent data loss.
   * - Only generate a new key on initial installation when neither key nor database exists.
   */
  getOrCreateKeyForDatabase(memoryFilePath: string): string {
    const recovered = this.recoverIncompleteRotation(memoryFilePath);
    if (recovered !== null) {
      return recovered;
    }
    if (existsSync(this.keyPath)) {
      return this.getOrCreateKey(false);
    }
    if (existsSync(memoryFilePath)) {
      throw new Error(
        `Protected key missing at ${this.keyPath} while existing memory database exists at ${memoryFilePath}; refusing to regenerate key to prevent data loss.`
      );
    }
    return this.getOrCreateKey(true);
  }

  loadExistingKey(): string {
    return this.getOrCreateKey(false);
  }

  /**
   * Private: never expose unrestricted key creation to external callers.
   */
  private getOrCreateKey(createIfMissing: boolean): string {
    if (existsSync(this.keyPath)) {
      const protectedText = readFileSync(this.keyPath, 'utf8').trim();
      if (!protectedText) {
        throw new Error('Protected key file is empty; failing closed.');
      }
      const key = dpapiUnprotect(protectedText);
      if (key.length < 32) {
        throw new Error('Unprotected key is invalid; failing closed.');
      }
      return key;
    }

    if (!createIfMissing) {
      throw new Error(`Protected key missing at ${this.keyPath}; failing closed.`);
    }

    const newKey = randomBytes(32).toString('hex');
    this.writeProtectedKey(newKey);
    return newKey;
  }

  /**
   * Transactional, crash-recoverable key rotation:
   * 1. Decrypts old key (fails closed if missing/corrupted).
   * 2. Verifies all records in `memoryFilePath` with old key.
   * 3. Re-signs all records with new key.
   * 4. Writes backup + rotation journal (`backup_created`), atomically updates DB (`db_migrated`),
   *    activates new key (`key_activated`), and removes journal.
   */
  rotateKeyAndMigrate(memoryFilePath: string): { migratedCount: number; backupPath: string | null } {
    const oldKey = this.getOrCreateKey(false);
    const newKey = randomBytes(32).toString('hex');

    if (!existsSync(memoryFilePath)) {
      this.writeProtectedKey(newKey);
      return { migratedCount: 0, backupPath: null };
    }

    const raw = readFileSync(memoryFilePath, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      throw new Error('Cannot rotate key: memory database root is not an array.');
    }

    const { createHmac } = require('node:crypto') as typeof import('node:crypto');
    const computeMac = (key: string, r: Record<string, unknown>) => {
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
      return createHmac('sha256', key).update(canonical).digest('hex');
    };

    const migrated = parsed.map((item) => {
      if (!item || typeof item !== 'object') {
        throw new Error('Cannot rotate key: invalid record in database.');
      }
      const rec = item as Record<string, unknown>;
      if (rec.recordMac !== computeMac(oldKey, rec)) {
        throw new Error('Cannot rotate key: existing record failed HMAC verification with old key.');
      }
      const updated = { ...rec };
      updated.recordMac = computeMac(newKey, updated);
      return updated;
    });

    const backupPath = `${memoryFilePath}.pre-rotate.${Date.now()}.bak`;
    writeFileSync(backupPath, raw, 'utf8');

    const journalPath = `${memoryFilePath}.rotation-journal.json`;
    const journal: RotationJournal = {
      stage: 'backup_created',
      backupPath,
      protectedOldKey: dpapiProtect(oldKey),
      protectedNewKey: dpapiProtect(newKey),
      startedAt: new Date().toISOString(),
    };
    this.writeJournalAtomic(journalPath, journal);

    const tmpDb = `${memoryFilePath}.tmp.${process.pid}`;
    writeFileSync(tmpDb, JSON.stringify(migrated, null, 2), 'utf8');
    renameSync(tmpDb, memoryFilePath);

    journal.stage = 'db_migrated';
    this.writeJournalAtomic(journalPath, journal);

    this.writeProtectedKey(newKey);
    journal.stage = 'key_activated';
    this.writeJournalAtomic(journalPath, journal);
    unlinkSync(journalPath);
    return { migratedCount: migrated.length, backupPath };
  }

  private writeProtectedKey(plaintextKey: string): void {
    const dir = dirname(this.keyPath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
    const protectedText = dpapiProtect(plaintextKey);
    const tmpPath = `${this.keyPath}.tmp.${process.pid}`;
    writeFileSync(tmpPath, protectedText, 'utf8');
    renameSync(tmpPath, this.keyPath);
  }
}
