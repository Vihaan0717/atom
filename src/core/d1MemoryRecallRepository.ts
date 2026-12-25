/**
 * D1MemoryRecallRepository — Durable Cloudflare D1 implementation of `MemoryRecallRepository`.
 * Persists `VerifiedMemoryRecord` rows in `verified_memory_records` across Worker requests.
 */

import type { D1Database } from '@cloudflare/workers-types';
import type {
  MemoryRecallRepository,
  VerificationHistoryEvent,
  VerificationStatus,
  VerifiedMemoryRecord,
} from './memoryFirstRecall';

interface D1MemoryRow {
  normalized_key: string;
  id: string;
  original_query: string;
  answer: string;
  domain: string;
  verification_status: VerificationStatus;
  confidence: number;
  source: string;
  evidence_refs_json: string;
  approved_by: string | null;
  created_at: string;
  updated_at: string;
  version: number;
  content_hash: string;
  superseded_by: string | null;
  history_json: string;
  record_mac: string | null;
}

export class D1MemoryRecallRepository implements MemoryRecallRepository {
  constructor(private readonly db: D1Database) {}

  async getByNormalizedKey(normalizedKey: string): Promise<VerifiedMemoryRecord | null> {
    const row = await this.db
      .prepare(
        `SELECT normalized_key, id, original_query, answer, domain, verification_status,
                confidence, source, evidence_refs_json, approved_by, created_at, updated_at,
                version, content_hash, superseded_by, history_json, record_mac
         FROM verified_memory_records
         WHERE normalized_key = ?1
         LIMIT 1`
      )
      .bind(normalizedKey)
      .first<D1MemoryRow>();

    if (!row) return null;

    return {
      id: row.id,
      originalQuery: row.original_query,
      normalizedKey: row.normalized_key,
      answer: row.answer,
      domain: row.domain,
      verificationStatus: row.verification_status,
      confidence: row.confidence,
      source: row.source,
      evidenceRefs: JSON.parse(row.evidence_refs_json || '[]') as string[],
      ...(row.approved_by ? { approvedBy: row.approved_by } : {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      version: row.version,
      contentHash: row.content_hash,
      ...(row.superseded_by ? { supersededBy: row.superseded_by } : {}),
      history: JSON.parse(row.history_json || '[]') as VerificationHistoryEvent[],
      ...(row.record_mac ? { recordMac: row.record_mac } : {}),
    };
  }

  async upsert(record: VerifiedMemoryRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO verified_memory_records (
           normalized_key, id, original_query, answer, domain, verification_status,
           confidence, source, evidence_refs_json, approved_by, created_at, updated_at,
           version, content_hash, superseded_by, history_json, record_mac
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)
         ON CONFLICT(normalized_key) DO UPDATE SET
           id = excluded.id,
           original_query = excluded.original_query,
           answer = excluded.answer,
           domain = excluded.domain,
           verification_status = excluded.verification_status,
           confidence = excluded.confidence,
           source = excluded.source,
           evidence_refs_json = excluded.evidence_refs_json,
           approved_by = excluded.approved_by,
           updated_at = excluded.updated_at,
           version = excluded.version,
           content_hash = excluded.content_hash,
           superseded_by = excluded.superseded_by,
           history_json = excluded.history_json,
           record_mac = excluded.record_mac`
      )
      .bind(
        record.normalizedKey,
        record.id,
        record.originalQuery,
        record.answer,
        record.domain,
        record.verificationStatus,
        record.confidence,
        record.source,
        JSON.stringify(record.evidenceRefs ?? []),
        record.approvedBy ?? null,
        record.createdAt,
        record.updatedAt,
        record.version,
        record.contentHash,
        record.supersededBy ?? null,
        JSON.stringify(record.history ?? []),
        record.recordMac ?? null
      )
      .run();
  }

  async insertIfAbsent(record: VerifiedMemoryRecord): Promise<boolean> {
    const res = await this.db
      .prepare(
        `INSERT INTO verified_memory_records (
           normalized_key, id, original_query, answer, domain, verification_status,
           confidence, source, evidence_refs_json, approved_by, created_at, updated_at,
           version, content_hash, superseded_by, history_json, record_mac
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)
         ON CONFLICT(normalized_key) DO NOTHING`
      )
      .bind(
        record.normalizedKey,
        record.id,
        record.originalQuery,
        record.answer,
        record.domain,
        record.verificationStatus,
        record.confidence,
        record.source,
        JSON.stringify(record.evidenceRefs ?? []),
        record.approvedBy ?? null,
        record.createdAt,
        record.updatedAt,
        record.version,
        record.contentHash,
        record.supersededBy ?? null,
        JSON.stringify(record.history ?? []),
        record.recordMac ?? null
      )
      .run();
    return Number((res.meta as { changes?: number } | undefined)?.changes ?? 0) === 1;
  }

  async upsertIfVersionMatches(record: VerifiedMemoryRecord, expectedVersion: number): Promise<boolean> {
    const res = await this.db
      .prepare(
        `UPDATE verified_memory_records SET
           id = ?1,
           original_query = ?2,
           answer = ?3,
           domain = ?4,
           verification_status = ?5,
           confidence = ?6,
           source = ?7,
           evidence_refs_json = ?8,
           approved_by = ?9,
           updated_at = ?10,
           version = ?11,
           content_hash = ?12,
           superseded_by = ?13,
           history_json = ?14,
           record_mac = ?15
         WHERE normalized_key = ?16 AND version = ?17`
      )
      .bind(
        record.id,
        record.originalQuery,
        record.answer,
        record.domain,
        record.verificationStatus,
        record.confidence,
        record.source,
        JSON.stringify(record.evidenceRefs ?? []),
        record.approvedBy ?? null,
        record.updatedAt,
        record.version,
        record.contentHash,
        record.supersededBy ?? null,
        JSON.stringify(record.history ?? []),
        record.recordMac ?? null,
        record.normalizedKey,
        expectedVersion
      )
      .run();
    return Number((res.meta as { changes?: number } | undefined)?.changes ?? 0) === 1;
  }

  async count(): Promise<number> {
    const row = await this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM verified_memory_records`)
      .first<{ cnt: number }>();
    return Number(row?.cnt ?? 0);
  }
}
