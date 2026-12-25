/**
 * LocalFileMemoryRepository — Bounded, persistent local JSON store for Node.js/Windows
 * runtime. Kept separate from Cloudflare Worker bundles.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { MemoryRecallRepository, VerifiedMemoryRecord } from '../core/memoryFirstRecall';

export class LocalFileMemoryRepository implements MemoryRecallRepository {
  private records = new Map<string, VerifiedMemoryRecord>();

  constructor(
    private readonly filePath: string,
    private readonly maxEntries = 5000
  ) {
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    if (!existsSync(this.filePath)) return;
    try {
      const raw = readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as VerifiedMemoryRecord[];
      if (Array.isArray(parsed)) {
        for (const rec of parsed) {
          if (rec && typeof rec.normalizedKey === 'string') {
            this.records.set(rec.normalizedKey, rec);
          }
        }
      }
    } catch {
      // Corrupted file: start empty without crashing runtime
      this.records.clear();
    }
  }

  private flushToDisk(): void {
    const dir = dirname(this.filePath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
    const entries = Array.from(this.records.values()).slice(-this.maxEntries);
    const tmpPath = `${this.filePath}.tmp`;
    writeFileSync(tmpPath, JSON.stringify(entries, null, 2), 'utf8');
    renameSync(tmpPath, this.filePath);
  }

  getByNormalizedKey(normalizedKey: string): VerifiedMemoryRecord | null {
    return this.records.get(normalizedKey) ?? null;
  }

  upsert(record: VerifiedMemoryRecord): void {
    this.records.set(record.normalizedKey, record);
    this.flushToDisk();
  }

  count(): number {
    return this.records.size;
  }
}
