import type { PackageFileEntry, UniversalSkillRecord } from './jarvisSkillRouter';
import { SkillFormatAdapter } from './skillFormatAdapter';
import type { SkillSecurityStatus } from './skillSecurityScanner';
import type { UsageSnapshot } from './types';

export interface SkillDiscoveryMetadata {
  id: string;
  name: string;
  description: string;
  packageVersion: string;
  allowedRoles: string[];
  triggerHints: string[];
  securityStatus: SkillSecurityStatus;
  installed: boolean;
  active: boolean;
  approvedPackageHash?: string;
  contentHash: string;
  sourceRegistry: UniversalSkillRecord['sourceRegistry'];
  sourceUrl: string;
}

export interface SkillApprovalRecord {
  id: string;
  skillId: string;
  packageVersion: string;
  approvedContentHash: string;
  approvedPackageHash: string;
  status: 'approved' | 'revoked';
  approvedBy: string;
  approvedAt: string;
  revokedBy?: string | null;
  revokedAt?: string | null;
  reason?: string | null;
}

export interface ApproveSkillAtomicInput {
  skillId: string;
  packageVersion: string;
  approvedContentHash: string;
  approvedPackageHash: string;
  approvedBy: string;
  approvedAt: string;
  activate: boolean;
}

export interface RevokeSkillAtomicInput {
  skillId: string;
  revokedBy: string;
  revokedAt: string;
  reason?: string;
}

export interface SkillPersistenceRepository {
  listDiscoveryMetadata(activeOnly?: boolean): Promise<SkillDiscoveryMetadata[]>;
  listAll(): Promise<UniversalSkillRecord[]>;
  getById(id: string): Promise<UniversalSkillRecord | null>;
  getLatestApproval(skillId: string): Promise<SkillApprovalRecord | null>;
  upsertSkill(record: UniversalSkillRecord): Promise<UniversalSkillRecord>;
  recordApprovalAtomic(input: ApproveSkillAtomicInput): Promise<UniversalSkillRecord>;
  revokeSkillAtomic(input: RevokeSkillAtomicInput): Promise<UniversalSkillRecord | null>;
  incrementInvocationCount(skillId: string): Promise<void>;
}

export interface RecordQuotaUsageInput {
  idempotencyKey: string;
  scopeKey: string;
  utcDate: string;
  provider: string;
  model: string;
  agentId: string;
  tokensUsed: number;
  defaultBudget: number;
}

export interface QuotaRepository {
  getDailySnapshot(utcDate: string, defaultBudget: number): Promise<UsageSnapshot>;
  canConsume(utcDate: string, estimatedTokens: number, defaultBudget: number): Promise<{ allowed: boolean; snapshot: UsageSnapshot }>;
  recordUsageAtomic(input: RecordQuotaUsageInput): Promise<{ deduplicated: boolean; snapshot: UsageSnapshot }>;
}

export class QuotaPersistenceError extends Error {
  constructor(message: string, public readonly causeError?: unknown) {
    super(message);
    this.name = 'QuotaPersistenceError';
  }
}

export function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

function safeJsonArray(raw: string | null | undefined, fallback: string[] = []): string[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : fallback;
  } catch {
    return fallback;
  }
}

const formatAdapter = new SkillFormatAdapter();

function rowToSkillRecord(
  row: Record<string, unknown>,
  approval?: SkillApprovalRecord | null,
): UniversalSkillRecord {
  const packageFiles = (() => {
    try {
      const parsed = JSON.parse(String(row.package_files_json ?? '[]'));
      return Array.isArray(parsed) ? (parsed as PackageFileEntry[]) : [];
    } catch {
      return [];
    }
  })();

  const skillMdFile = packageFiles.find((f) => f.path === 'SKILL.md');
  const rawMd = skillMdFile?.content ?? `---\nname: ${String(row.name)}\ndescription: ${String(row.description)}\n---`;
  const parsedPkg = formatAdapter.parse(rawMd, String(row.execution_type) === 'SCRIPT_REQUIRED');

  return {
    id: String(row.id),
    sourceRegistry: row.source_registry as UniversalSkillRecord['sourceRegistry'],
    sourceUrl: String(row.source_url),
    sourceCommit: row.source_commit ? String(row.source_commit) : undefined,
    packageVersion: String(row.package_version ?? '1.0.0'),
    allowedRoles: safeJsonArray(row.allowed_roles as string, ['*']),
    triggerHints: safeJsonArray(row.trigger_hints as string, []),
    contentHash: String(row.content_hash),
    packageManifestHash: String(row.package_manifest_hash),
    approvedContentHash: approval?.status === 'approved' ? approval.approvedContentHash : undefined,
    approvedPackageHash: approval?.status === 'approved' ? approval.approvedPackageHash : undefined,
    approvedBy: approval?.approvedBy,
    approvedAt: approval?.approvedAt,
    revokedBy: approval?.revokedBy ?? undefined,
    revokedAt: approval?.revokedAt ?? undefined,
    packageFiles,
    pkg: parsedPkg,
    securityStatus: row.security_status as SkillSecurityStatus,
    installed: Number(row.installed) === 1,
    active: Number(row.active) === 1,
    invocationCount: Number(row.invocation_count ?? 0),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function rowToApproval(row: Record<string, unknown>): SkillApprovalRecord {
  return {
    id: String(row.id),
    skillId: String(row.skill_id),
    packageVersion: String(row.package_version),
    approvedContentHash: String(row.approved_content_hash),
    approvedPackageHash: String(row.approved_package_hash),
    status: row.status as 'approved' | 'revoked',
    approvedBy: String(row.approved_by),
    approvedAt: String(row.approved_at),
    revokedBy: row.revoked_by ? String(row.revoked_by) : null,
    revokedAt: row.revoked_at ? String(row.revoked_at) : null,
    reason: row.reason ? String(row.reason) : null,
  };
}

// ============================================================================
// Cloudflare D1 Implementations
// ============================================================================

export class D1SkillPersistenceRepository implements SkillPersistenceRepository {
  constructor(private readonly db: D1Database) {}

  async listDiscoveryMetadata(activeOnly = false): Promise<SkillDiscoveryMetadata[]> {
    const sql = activeOnly
      ? `SELECT u.id, u.name, u.description, u.package_version, u.allowed_roles, u.trigger_hints,
                u.security_status, u.installed, u.active, u.content_hash, u.package_manifest_hash,
                u.source_registry, u.source_url, a.approved_package_hash
         FROM universal_skills u
         LEFT JOIN skill_approvals a ON a.skill_id = u.id AND a.status = 'approved'
         WHERE u.active = 1 AND u.security_status = 'APPROVED_BY_OWNER'
         ORDER BY u.created_at DESC`
      : `SELECT u.id, u.name, u.description, u.package_version, u.allowed_roles, u.trigger_hints,
                u.security_status, u.installed, u.active, u.content_hash, u.package_manifest_hash,
                u.source_registry, u.source_url, a.approved_package_hash
         FROM universal_skills u
         LEFT JOIN skill_approvals a ON a.skill_id = u.id AND a.status = 'approved'
         ORDER BY u.created_at DESC`;

    const { results } = await this.db.prepare(sql).all<Record<string, unknown>>();
    return (results ?? []).map((r) => ({
      id: String(r.id),
      name: String(r.name),
      description: String(r.description),
      packageVersion: String(r.package_version ?? '1.0.0'),
      allowedRoles: safeJsonArray(r.allowed_roles as string, ['*']),
      triggerHints: safeJsonArray(r.trigger_hints as string, []),
      securityStatus: r.security_status as SkillSecurityStatus,
      installed: Number(r.installed) === 1,
      active: Number(r.active) === 1,
      approvedPackageHash: r.approved_package_hash ? String(r.approved_package_hash) : undefined,
      contentHash: String(r.content_hash),
      sourceRegistry: r.source_registry as UniversalSkillRecord['sourceRegistry'],
      sourceUrl: String(r.source_url),
    }));
  }

  async listAll(): Promise<UniversalSkillRecord[]> {
    const { results } = await this.db
      .prepare(`SELECT * FROM universal_skills ORDER BY created_at DESC`)
      .all<Record<string, unknown>>();
    const out: UniversalSkillRecord[] = [];
    for (const row of results ?? []) {
      const approval = await this.getLatestApproval(String(row.id));
      out.push(rowToSkillRecord(row, approval));
    }
    return out;
  }

  async getById(id: string): Promise<UniversalSkillRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM universal_skills WHERE id = ?`)
      .bind(id)
      .first<Record<string, unknown>>();
    if (!row) return null;
    const approval = await this.getLatestApproval(id);
    return rowToSkillRecord(row, approval);
  }

  async getLatestApproval(skillId: string): Promise<SkillApprovalRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM skill_approvals WHERE skill_id = ? ORDER BY approved_at DESC LIMIT 1`)
      .bind(skillId)
      .first<Record<string, unknown>>();
    return row ? rowToApproval(row) : null;
  }

  async upsertSkill(record: UniversalSkillRecord): Promise<UniversalSkillRecord> {
    const existing = await this.getById(record.id);
    const nextVersion = record.packageVersion ?? '1.0.0';
    if (existing && compareSemver(nextVersion, existing.packageVersion ?? '1.0.0') < 0) {
      throw new Error(
        `Version regression rejected for '${record.id}': cannot overwrite '${existing.packageVersion}' with older '${nextVersion}'.`,
      );
    }

    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO universal_skills (
          id, name, description, source_registry, source_url, source_commit,
          package_version, compatibility, execution_type, allowed_roles, trigger_hints,
          content_hash, package_manifest_hash, package_files_json,
          security_status, installed, active, invocation_count, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          description = excluded.description,
          source_url = excluded.source_url,
          source_commit = excluded.source_commit,
          package_version = excluded.package_version,
          compatibility = excluded.compatibility,
          execution_type = excluded.execution_type,
          allowed_roles = excluded.allowed_roles,
          trigger_hints = excluded.trigger_hints,
          content_hash = excluded.content_hash,
          package_manifest_hash = excluded.package_manifest_hash,
          package_files_json = excluded.package_files_json,
          security_status = excluded.security_status,
          installed = excluded.installed,
          active = excluded.active,
          updated_at = excluded.updated_at`,
      )
      .bind(
        record.id,
        record.pkg.name,
        record.pkg.description,
        record.sourceRegistry,
        record.sourceUrl,
        record.sourceCommit ?? null,
        nextVersion,
        record.pkg.compatibility,
        record.pkg.executionType,
        JSON.stringify(record.allowedRoles ?? ['*']),
        JSON.stringify(record.triggerHints ?? []),
        record.contentHash,
        record.packageManifestHash ?? record.contentHash,
        JSON.stringify(record.packageFiles),
        record.securityStatus,
        record.installed ? 1 : 0,
        record.active ? 1 : 0,
        record.invocationCount,
        record.createdAt,
        now,
      )
      .run();

    return (await this.getById(record.id))!;
  }

  async recordApprovalAtomic(input: ApproveSkillAtomicInput): Promise<UniversalSkillRecord> {
    const existing = await this.getById(input.skillId);
    if (!existing) throw new Error('Skill not found.');
    if (existing.securityStatus === 'BLOCKED') {
      throw new Error('Cannot approve a BLOCKED skill.');
    }

    const approvalId = `sappr-${crypto.randomUUID()}`;
    await this.db.batch([
      this.db
        .prepare(
          `UPDATE skill_approvals SET status = 'revoked', revoked_by = 'superseded', revoked_at = ?, reason = 'Superseded by newer approval'
           WHERE skill_id = ? AND status = 'approved' AND NOT (package_version = ? AND approved_package_hash = ?)`,
        )
        .bind(input.approvedAt, input.skillId, input.packageVersion, input.approvedPackageHash),
      this.db
        .prepare(
          `INSERT INTO skill_approvals (
            id, skill_id, package_version, approved_content_hash, approved_package_hash,
            status, approved_by, approved_at
          ) VALUES (?, ?, ?, ?, ?, 'approved', ?, ?)
          ON CONFLICT(skill_id, package_version, approved_package_hash) DO UPDATE SET
            status = 'approved',
            approved_by = excluded.approved_by,
            approved_at = excluded.approved_at,
            revoked_by = NULL,
            revoked_at = NULL,
            reason = NULL`,
        )
        .bind(
          approvalId,
          input.skillId,
          input.packageVersion,
          input.approvedContentHash,
          input.approvedPackageHash,
          input.approvedBy,
          input.approvedAt,
        ),
      this.db
        .prepare(
          `UPDATE universal_skills
           SET security_status = 'APPROVED_BY_OWNER',
               installed = 1,
               active = ?,
               content_hash = ?,
               package_manifest_hash = ?,
               updated_at = ?
           WHERE id = ?`,
        )
        .bind(
          input.activate ? 1 : 0,
          input.approvedContentHash,
          input.approvedPackageHash,
          input.approvedAt,
          input.skillId,
        ),
    ]);

    return (await this.getById(input.skillId))!;
  }

  async revokeSkillAtomic(input: RevokeSkillAtomicInput): Promise<UniversalSkillRecord | null> {
    const existing = await this.getById(input.skillId);
    if (!existing) return null;

    await this.db.batch([
      this.db
        .prepare(
          `UPDATE skill_approvals SET status = 'revoked', revoked_by = ?, revoked_at = ?, reason = ?
           WHERE skill_id = ? AND status = 'approved'`,
        )
        .bind(input.revokedBy, input.revokedAt, input.reason ?? 'Revoked by owner', input.skillId),
      this.db
        .prepare(
          `UPDATE universal_skills SET security_status = 'REVOKED', active = 0, updated_at = ? WHERE id = ?`,
        )
        .bind(input.revokedAt, input.skillId),
    ]);

    return this.getById(input.skillId);
  }

  async incrementInvocationCount(skillId: string): Promise<void> {
    await this.db
      .prepare(`UPDATE universal_skills SET invocation_count = invocation_count + 1 WHERE id = ?`)
      .bind(skillId)
      .run();
  }
}

export class D1QuotaRepository implements QuotaRepository {
  constructor(private readonly db: D1Database) {}

  async getDailySnapshot(utcDate: string, defaultBudget: number): Promise<UsageSnapshot> {
    try {
      const row = await this.db
        .prepare(`SELECT date, requests_count, tokens_used, token_budget, status FROM usage_daily WHERE date = ?`)
        .bind(utcDate)
        .first<Record<string, unknown>>();
      if (!row) {
        return {
          date: utcDate,
          requestsCount: 0,
          tokensUsed: 0,
          tokenBudget: defaultBudget,
          status: 'ok',
        };
      }
      const tokensUsed = Number(row.tokens_used ?? 0);
      const tokenBudget = Number(row.token_budget ?? defaultBudget);
      return {
        date: String(row.date),
        requestsCount: Number(row.requests_count ?? 0),
        tokensUsed,
        tokenBudget,
        status: tokensUsed >= tokenBudget ? 'exhausted' : 'ok',
      };
    } catch (err) {
      throw new QuotaPersistenceError('Failed to read daily quota snapshot from D1.', err);
    }
  }

  async canConsume(utcDate: string, estimatedTokens: number, defaultBudget: number) {
    const snapshot = await this.getDailySnapshot(utcDate, defaultBudget);
    return {
      allowed: snapshot.tokensUsed + Math.max(0, estimatedTokens) <= snapshot.tokenBudget,
      snapshot,
    };
  }

  async recordUsageAtomic(input: RecordQuotaUsageInput): Promise<{ deduplicated: boolean; snapshot: UsageSnapshot }> {
    if (input.tokensUsed < 0 || !Number.isFinite(input.tokensUsed)) {
      throw new QuotaPersistenceError(`Invalid token count: ${input.tokensUsed}`);
    }
    const tokens = Math.round(input.tokensUsed);
    const now = new Date().toISOString();

    try {
      const batchRes = await this.db.batch([
        this.db
          .prepare(
            `INSERT INTO usage_daily (date, requests_count, tokens_used, token_budget, status)
             SELECT ?, 1, ?, ?, CASE WHEN ? >= ? THEN 'exhausted' ELSE 'ok' END
             WHERE NOT EXISTS (SELECT 1 FROM quota_usage_events WHERE idempotency_key = ?)
             ON CONFLICT(date) DO UPDATE SET
               requests_count = usage_daily.requests_count + 1,
               tokens_used = usage_daily.tokens_used + excluded.tokens_used,
               token_budget = MAX(usage_daily.token_budget, excluded.token_budget),
               status = CASE
                 WHEN (usage_daily.tokens_used + excluded.tokens_used) >= MAX(usage_daily.token_budget, excluded.token_budget)
                 THEN 'exhausted'
                 ELSE 'ok'
               END`,
          )
          .bind(
            input.utcDate,
            tokens,
            input.defaultBudget,
            tokens,
            input.defaultBudget,
            input.idempotencyKey,
          ),
        this.db
          .prepare(
            `INSERT INTO quota_usage_events (
              idempotency_key, scope_key, utc_date, provider, model, agent_id, tokens_used, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(idempotency_key) DO NOTHING`,
          )
          .bind(
            input.idempotencyKey,
            input.scopeKey,
            input.utcDate,
            input.provider,
            input.model,
            input.agentId,
            tokens,
            now,
          ),
      ]);

      const insertedEventChanges = batchRes[1]?.meta?.changes ?? 0;
      const snapshot = await this.getDailySnapshot(input.utcDate, input.defaultBudget);
      return {
        deduplicated: insertedEventChanges === 0,
        snapshot,
      };
    } catch (err) {
      throw new QuotaPersistenceError('Failed to persist quota usage atomically in D1.', err);
    }
  }
}

// ============================================================================
// Deterministic In-Memory Implementations (Unit Tests & Non-D1 Harness)
// ============================================================================

export class InMemorySkillPersistenceRepository implements SkillPersistenceRepository {
  private skills = new Map<string, UniversalSkillRecord>();
  private approvals = new Map<string, SkillApprovalRecord[]>();

  async listDiscoveryMetadata(activeOnly = false): Promise<SkillDiscoveryMetadata[]> {
    const out: SkillDiscoveryMetadata[] = [];
    for (const s of this.skills.values()) {
      if (activeOnly && (!s.active || s.securityStatus !== 'APPROVED_BY_OWNER')) continue;
      out.push({
        id: s.id,
        name: s.pkg.name,
        description: s.pkg.description,
        packageVersion: s.packageVersion ?? '1.0.0',
        allowedRoles: s.allowedRoles ?? ['*'],
        triggerHints: s.triggerHints ?? [],
        securityStatus: s.securityStatus,
        installed: s.installed,
        active: s.active,
        approvedPackageHash: s.approvedPackageHash,
        contentHash: s.contentHash,
        sourceRegistry: s.sourceRegistry,
        sourceUrl: s.sourceUrl,
      });
    }
    return out;
  }

  async listAll(): Promise<UniversalSkillRecord[]> {
    return Array.from(this.skills.values());
  }

  async getById(id: string): Promise<UniversalSkillRecord | null> {
    const s = this.skills.get(id);
    if (!s) return null;
    return {
      ...s,
      packageFiles: s.packageFiles.map((f) => ({ ...f })),
      pkg: { ...s.pkg },
    };
  }

  async getLatestApproval(skillId: string): Promise<SkillApprovalRecord | null> {
    const list = this.approvals.get(skillId) ?? [];
    return list[0] ? { ...list[0] } : null;
  }

  async upsertSkill(record: UniversalSkillRecord): Promise<UniversalSkillRecord> {
    const existing = this.skills.get(record.id);
    const nextVersion = record.packageVersion ?? '1.0.0';
    if (existing && compareSemver(nextVersion, existing.packageVersion ?? '1.0.0') < 0) {
      throw new Error(
        `Version regression rejected for '${record.id}': cannot overwrite '${existing.packageVersion}' with older '${nextVersion}'.`,
      );
    }
    this.skills.set(record.id, {
      ...record,
      packageVersion: nextVersion,
      packageFiles: record.packageFiles.map((f) => ({ ...f })),
      pkg: { ...record.pkg },
    });
    return (await this.getById(record.id))!;
  }

  async recordApprovalAtomic(input: ApproveSkillAtomicInput): Promise<UniversalSkillRecord> {
    const s = this.skills.get(input.skillId);
    if (!s) throw new Error('Skill not found.');
    if (s.securityStatus === 'BLOCKED') throw new Error('Cannot approve a BLOCKED skill.');

    const list = this.approvals.get(input.skillId) ?? [];
    for (const a of list) {
      if (
        a.status === 'approved' &&
        !(a.packageVersion === input.packageVersion && a.approvedPackageHash === input.approvedPackageHash)
      ) {
        a.status = 'revoked';
        a.revokedAt = input.approvedAt;
        a.revokedBy = 'superseded';
      }
    }

    const existingSame = list.find(
      (a) => a.packageVersion === input.packageVersion && a.approvedPackageHash === input.approvedPackageHash,
    );
    if (existingSame) {
      existingSame.status = 'approved';
      existingSame.approvedBy = input.approvedBy;
      existingSame.approvedAt = input.approvedAt;
      existingSame.revokedBy = null;
      existingSame.revokedAt = null;
    } else {
      list.unshift({
        id: `sappr-${crypto.randomUUID()}`,
        skillId: input.skillId,
        packageVersion: input.packageVersion,
        approvedContentHash: input.approvedContentHash,
        approvedPackageHash: input.approvedPackageHash,
        status: 'approved',
        approvedBy: input.approvedBy,
        approvedAt: input.approvedAt,
      });
    }
    this.approvals.set(input.skillId, list);

    s.securityStatus = 'APPROVED_BY_OWNER';
    s.installed = true;
    s.active = input.activate;
    s.contentHash = input.approvedContentHash;
    s.packageManifestHash = input.approvedPackageHash;
    s.approvedContentHash = input.approvedContentHash;
    s.approvedPackageHash = input.approvedPackageHash;
    s.approvedBy = input.approvedBy;
    s.approvedAt = input.approvedAt;
    s.revokedBy = undefined;
    s.revokedAt = undefined;
    return (await this.getById(input.skillId))!;
  }

  async revokeSkillAtomic(input: RevokeSkillAtomicInput): Promise<UniversalSkillRecord | null> {
    const s = this.skills.get(input.skillId);
    if (!s) return null;
    const list = this.approvals.get(input.skillId) ?? [];
    for (const a of list) {
      if (a.status === 'approved') {
        a.status = 'revoked';
        a.revokedBy = input.revokedBy;
        a.revokedAt = input.revokedAt;
        a.reason = input.reason ?? 'Revoked by owner';
      }
    }
    s.securityStatus = 'REVOKED';
    s.active = false;
    s.approvedContentHash = undefined;
    s.approvedPackageHash = undefined;
    s.revokedBy = input.revokedBy;
    s.revokedAt = input.revokedAt;
    return (await this.getById(input.skillId))!;
  }

  async incrementInvocationCount(skillId: string): Promise<void> {
    const s = this.skills.get(skillId);
    if (s) s.invocationCount += 1;
  }
}

export class InMemoryQuotaRepository implements QuotaRepository {
  private daily = new Map<string, { requestsCount: number; tokensUsed: number; tokenBudget: number }>();
  private seenEvents = new Set<string>();

  async getDailySnapshot(utcDate: string, defaultBudget: number): Promise<UsageSnapshot> {
    const entry = this.daily.get(utcDate) ?? {
      requestsCount: 0,
      tokensUsed: 0,
      tokenBudget: defaultBudget,
    };
    return {
      date: utcDate,
      requestsCount: entry.requestsCount,
      tokensUsed: entry.tokensUsed,
      tokenBudget: entry.tokenBudget,
      status: entry.tokensUsed >= entry.tokenBudget ? 'exhausted' : 'ok',
    };
  }

  async canConsume(utcDate: string, estimatedTokens: number, defaultBudget: number) {
    const snapshot = await this.getDailySnapshot(utcDate, defaultBudget);
    return {
      allowed: snapshot.tokensUsed + Math.max(0, estimatedTokens) <= snapshot.tokenBudget,
      snapshot,
    };
  }

  async recordUsageAtomic(input: RecordQuotaUsageInput) {
    if (input.tokensUsed < 0 || !Number.isFinite(input.tokensUsed)) {
      throw new QuotaPersistenceError(`Invalid token count: ${input.tokensUsed}`);
    }
    if (this.seenEvents.has(input.idempotencyKey)) {
      return {
        deduplicated: true,
        snapshot: await this.getDailySnapshot(input.utcDate, input.defaultBudget),
      };
    }
    this.seenEvents.add(input.idempotencyKey);
    const cur = this.daily.get(input.utcDate) ?? {
      requestsCount: 0,
      tokensUsed: 0,
      tokenBudget: input.defaultBudget,
    };
    cur.requestsCount += 1;
    cur.tokensUsed += Math.round(input.tokensUsed);
    cur.tokenBudget = Math.max(cur.tokenBudget, input.defaultBudget);
    this.daily.set(input.utcDate, cur);
    return {
      deduplicated: false,
      snapshot: await this.getDailySnapshot(input.utcDate, input.defaultBudget),
    };
  }
}
