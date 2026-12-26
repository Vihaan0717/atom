/**
 * MemoryFirstRecall — Durable, policy-governed memory-first recall + safe deterministic
 * arithmetic evaluator (no eval()).
 *
 * Verification governance:
 * - Newly discovered or model-generated memories are `unverified` by default.
 * - Only explicit `approveMemory()` (with an explicit approver) or `storeVerified()`
 *   with `approvedBy` can mark a record `verified`.
 * - Updating an existing record via `storeCandidate()` resets status to `unverified`.
 * - `superseded` and `unverified` records are never returned as verified hits.
 */

export type VerificationStatus = 'verified' | 'unverified' | 'superseded';

export interface VerificationHistoryEvent {
  version: number;
  status: VerificationStatus;
  timestamp: string;
  actor: string;
  note?: string;
}

export interface VerifiedMemoryRecord {
  id: string;
  originalQuery: string;
  normalizedKey: string;
  answer: string;
  domain: string;
  verificationStatus: VerificationStatus;
  confidence: number;
  source: string;
  evidenceRefs: string[];
  approvedBy?: string;
  createdAt: string;
  updatedAt: string;
  version: number;
  contentHash: string;
  supersededBy?: string;
  history?: VerificationHistoryEvent[];
  recordMac?: string;
}

export interface RecallResult {
  hit: boolean;
  source: 'memory' | 'deterministic_math' | 'none';
  answer?: string;
  confidence: number;
  recordId?: string;
  retrievalMethod: 'exact_normalized' | 'deterministic_parser' | 'none';
}

export interface MemoryRecallRepository {
  getByNormalizedKey(normalizedKey: string): Promise<VerifiedMemoryRecord | null> | VerifiedMemoryRecord | null;
  upsert(record: VerifiedMemoryRecord): Promise<void> | void;
  insertIfAbsent(record: VerifiedMemoryRecord): Promise<boolean> | boolean;
  upsertIfVersionMatches(record: VerifiedMemoryRecord, expectedVersion: number): Promise<boolean> | boolean;
  count(): Promise<number> | number;
}

export function normalizeQuery(query: string): string {
  return query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s.+\-*/%()]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function computeSimpleHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const MAX_ARITHMETIC_LENGTH = 512;

/**
 * Safe recursive-descent arithmetic evaluator (+, -, *, /, %, parentheses).
 * Returns null if the input is not a valid arithmetic expression, exceeds bounds, or divides by zero.
 */
export function evaluateSafeArithmetic(expr: string): number | null {
  if (expr.length > MAX_ARITHMETIC_LENGTH) return null;
  const cleaned = expr.replace(/^(calculate|compute|what is|eval)\s+/i, '').trim();
  if (!cleaned || !/^[0-9+\-*/%().\s]+$/.test(cleaned)) {
    return null;
  }

  let pos = 0;
  const skipWs = () => {
    while (pos < cleaned.length && cleaned[pos] === ' ') pos++;
  };

  const parseExpr = (): number | null => {
    let left = parseTerm();
    if (left === null) return null;
    while (true) {
      skipWs();
      const op = cleaned[pos];
      if (op === '+' || op === '-') {
        pos++;
        const right = parseTerm();
        if (right === null) return null;
        left = op === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseTerm = (): number | null => {
    let left = parseFactor();
    if (left === null) return null;
    while (true) {
      skipWs();
      const op = cleaned[pos];
      if (op === '*' || op === '/' || op === '%') {
        pos++;
        const right = parseFactor();
        if (right === null) return null;
        if ((op === '/' || op === '%') && right === 0) return null;
        if (op === '*') left *= right;
        else if (op === '/') left /= right;
        else left %= right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseFactor = (): number | null => {
    skipWs();
    if (cleaned[pos] === '+') {
      pos++;
      return parseFactor();
    }
    if (cleaned[pos] === '-') {
      pos++;
      const val = parseFactor();
      return val === null ? null : -val;
    }
    if (cleaned[pos] === '(') {
      pos++;
      const val = parseExpr();
      skipWs();
      if (val === null || cleaned[pos] !== ')') return null;
      pos++;
      return val;
    }
    const start = pos;
    let dots = 0;
    while (pos < cleaned.length && ((cleaned[pos] >= '0' && cleaned[pos] <= '9') || cleaned[pos] === '.')) {
      if (cleaned[pos] === '.') dots++;
      if (dots > 1) return null;
      pos++;
    }
    if (pos === start) return null;
    const num = Number(cleaned.slice(start, pos));
    return Number.isFinite(num) ? num : null;
  };

  const result = parseExpr();
  skipWs();
  if (result === null || pos !== cleaned.length || !Number.isFinite(result)) {
    return null;
  }
  return Object.is(result, -0) ? 0 : result;
}

export class InMemoryRecallRepository implements MemoryRecallRepository {
  private readonly records = new Map<string, VerifiedMemoryRecord>();

  getByNormalizedKey(normalizedKey: string): VerifiedMemoryRecord | null {
    return this.records.get(normalizedKey) ?? null;
  }

  upsert(record: VerifiedMemoryRecord): void {
    this.records.set(record.normalizedKey, record);
  }

  insertIfAbsent(record: VerifiedMemoryRecord): boolean {
    if (this.records.has(record.normalizedKey)) return false;
    this.records.set(record.normalizedKey, record);
    return true;
  }

  upsertIfVersionMatches(record: VerifiedMemoryRecord, expectedVersion: number): boolean {
    const existing = this.records.get(record.normalizedKey);
    if (!existing || existing.version !== expectedVersion) return false;
    this.records.set(record.normalizedKey, record);
    return true;
  }

  count(): number {
    return this.records.size;
  }
}

export interface MemoryApprovalToken {
  readonly approver: string;
  readonly recordId: string;
  readonly version: number;
  readonly contentHash: string;
  readonly signature: string;
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export type OwnerAuthKind = 'cloudflare_access' | 'os_local_owner';

export interface OwnerPrincipal {
  readonly id: string;
  readonly kind: OwnerAuthKind;
  readonly authenticated: boolean;
  readonly permissions: readonly string[];
}

export function authorizeOwnerPrincipal(principal: OwnerPrincipal | null | undefined): boolean {
  if (!principal || !principal.authenticated || !principal.id.trim()) return false;
  return principal.permissions.includes('memory:approve');
}

export async function computeRecordMac(
  signingKey: string,
  r: Omit<VerifiedMemoryRecord, 'recordMac'>
): Promise<string> {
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
  return hmacSha256Hex(signingKey, canonical);
}

/**
 * Trusted approval authority. Held only by owner/SecurityGateway bootstrap,
 * NEVER exposed on MemoryFirstRecall or as an AI tool.
 * Does NOT expose its raw signing key.
 */
export class MemoryApprovalAuthority {
  readonly #secret: string;

  constructor(secret = `aegis-owner-${crypto.randomUUID()}`) {
    this.#secret = secret;
  }

  async computeMac(record: Omit<VerifiedMemoryRecord, 'recordMac'>): Promise<string> {
    return computeRecordMac(this.#secret, record);
  }

  async issueScopedToken(
    principal: OwnerPrincipal,
    recordId: string,
    version: number,
    contentHash: string
  ): Promise<MemoryApprovalToken> {
    if (!authorizeOwnerPrincipal(principal)) {
      throw new Error('Unauthorized: valid authenticated OwnerPrincipal with memory:approve is required.');
    }
    const clean = principal.id.trim();
    const payload = `${clean}|${recordId}|${version}|${contentHash}`;
    const signature = await hmacSha256Hex(this.#secret, payload);
    return { approver: clean, recordId, version, contentHash, signature };
  }

  async verifyToken(
    token: MemoryApprovalToken | undefined,
    expectedRecordId: string,
    expectedVersion: number,
    expectedContentHash: string
  ): Promise<boolean> {
    if (!token || !token.approver.trim()) return false;
    if (
      token.recordId !== expectedRecordId ||
      token.version !== expectedVersion ||
      token.contentHash !== expectedContentHash
    ) {
      return false;
    }
    const payload = `${token.approver.trim()}|${expectedRecordId}|${expectedVersion}|${expectedContentHash}`;
    const expectedSig = await hmacSha256Hex(this.#secret, payload);
    return token.signature === expectedSig;
  }
}

export class MemoryFirstRecall {
  readonly #repo: MemoryRecallRepository;
  readonly #authority: MemoryApprovalAuthority;

  constructor(
    repo: MemoryRecallRepository = new InMemoryRecallRepository(),
    authority: MemoryApprovalAuthority = new MemoryApprovalAuthority()
  ) {
    this.#repo = repo;
    this.#authority = authority;
  }

  /**
   * Store a newly discovered or model-generated candidate memory.
   * Always starts as `unverified` (and resets existing verified records to `unverified` on update).
   */
  async storeCandidate(params: {
    query: string;
    answer: string;
    domain?: string;
    confidence?: number;
    source?: string;
    evidenceRefs?: string[];
  }): Promise<VerifiedMemoryRecord | null> {
    const normalizedKey = normalizeQuery(params.query);
    if (!normalizedKey) return null;

    const existing = await this.#repo.getByNormalizedKey(normalizedKey);
    if (existing) {
      if (typeof existing.recordMac !== 'string' || !existing.recordMac) return null;
      if (existing.recordMac !== (await this.#authority.computeMac(existing))) return null;
    }
    if (existing) {
      if (typeof existing.recordMac !== 'string' || !existing.recordMac) return null;
      if (existing.recordMac !== (await this.#authority.computeMac(existing))) return null;
    }
    const now = new Date().toISOString();
    const version = (existing?.version ?? 0) + 1;
    const history: VerificationHistoryEvent[] = [
      ...(existing?.history ?? []),
      { version, status: 'unverified', timestamp: now, actor: params.source ?? 'model_generated', note: 'candidate' },
    ];
    const record: VerifiedMemoryRecord = {
      id: existing?.id ?? `mem-${computeSimpleHash(normalizedKey)}`,
      originalQuery: params.query,
      normalizedKey,
      answer: params.answer,
      domain: params.domain ?? 'general',
      verificationStatus: 'unverified',
      confidence: Math.max(0, Math.min(1, params.confidence ?? 0.5)),
      source: params.source ?? 'model_generated',
      evidenceRefs: params.evidenceRefs ?? [],
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      version,
      contentHash: computeSimpleHash(`${normalizedKey}:${params.answer}`),
      history,
    };
    record.recordMac = await this.#authority.computeMac(record);
    const saved = existing
      ? await this.#repo.upsertIfVersionMatches(record, existing.version)
      : await this.#repo.insertIfAbsent(record);
    return saved ? record : null;
  }

  /**
   * Explicitly approve an existing memory record using a scope-bound MemoryApprovalToken.
   */
  async approveMemory(
    query: string,
    token: MemoryApprovalToken,
    evidenceRefs: string[] = []
  ): Promise<VerifiedMemoryRecord | null> {
    const normalizedKey = normalizeQuery(query);
    if (!normalizedKey) return null;
    const existing = await this.#repo.getByNormalizedKey(normalizedKey);
    if (existing) {
      if (typeof existing.recordMac !== 'string' || !existing.recordMac) return null;
      if (existing.recordMac !== (await this.#authority.computeMac(existing))) return null;
    }
    if (!existing || existing.verificationStatus === 'superseded') return null;
    if (typeof existing.recordMac !== 'string' || !existing.recordMac) return null;
    if (existing.recordMac !== (await this.#authority.computeMac(existing))) return null;
    const valid = await this.#authority.verifyToken(
      token,
      existing.id,
      existing.version,
      existing.contentHash
    );
    if (!valid) return null;

    const now = new Date().toISOString();
    const version = existing.version + 1;
    const updated: VerifiedMemoryRecord = {
      ...existing,
      verificationStatus: 'verified',
      approvedBy: token.approver,
      source: existing.source === 'model_generated' ? 'owner_approved' : existing.source,
      evidenceRefs: evidenceRefs.length > 0 ? evidenceRefs : existing.evidenceRefs,
      updatedAt: now,
      version,
      history: [
        ...(existing.history ?? []),
        { version, status: 'verified', timestamp: now, actor: token.approver, note: 'approved' },
      ],
    };
    updated.recordMac = await this.#authority.computeMac(updated);
    const ok = await this.#repo.upsertIfVersionMatches(updated, existing.version);
    return ok ? updated : null;
  }

  async supersedeMemory(
    query: string,
    token: MemoryApprovalToken,
    supersededBy: string
  ): Promise<VerifiedMemoryRecord | null> {
    const normalizedKey = normalizeQuery(query);
    if (!normalizedKey) return null;
    const existing = await this.#repo.getByNormalizedKey(normalizedKey);
    if (existing) {
      if (typeof existing.recordMac !== 'string' || !existing.recordMac) return null;
      if (existing.recordMac !== (await this.#authority.computeMac(existing))) return null;
    }
    if (!existing) return null;
    if (typeof existing.recordMac !== 'string' || !existing.recordMac) return null;
    if (existing.recordMac !== (await this.#authority.computeMac(existing))) return null;
    const valid = await this.#authority.verifyToken(
      token,
      existing.id,
      existing.version,
      existing.contentHash
    );
    if (!valid) return null;

    const now = new Date().toISOString();
    const version = existing.version + 1;
    const updated: VerifiedMemoryRecord = {
      ...existing,
      verificationStatus: 'superseded',
      supersededBy,
      updatedAt: now,
      version,
      history: [
        ...(existing.history ?? []),
        { version, status: 'superseded', timestamp: now, actor: token.approver, note: 'superseded' },
      ],
    };
    updated.recordMac = await this.#authority.computeMac(updated);
    const ok = await this.#repo.upsertIfVersionMatches(updated, existing.version);
    return ok ? updated : null;
  }

  /**
   * Store a record with explicit governance: only becomes `verified` if a valid
   * scope-bound MemoryApprovalToken is provided.
   */
  async storeVerified(params: {
    query: string;
    answer: string;
    domain?: string;
    confidence?: number;
    source?: string;
    evidenceRefs?: string[];
    approvalToken?: MemoryApprovalToken;
    verificationStatus?: VerificationStatus;
  }): Promise<VerifiedMemoryRecord | null> {
    const normalizedKey = normalizeQuery(params.query);
    if (!normalizedKey) return null;

    const existing = await this.#repo.getByNormalizedKey(normalizedKey);
    if (existing) {
      if (typeof existing.recordMac !== 'string' || !existing.recordMac) return null;
      if (existing.recordMac !== (await this.#authority.computeMac(existing))) return null;
    }
    const now = new Date().toISOString();
    const id = existing?.id ?? `mem-${computeSimpleHash(normalizedKey)}`;
    const version = (existing?.version ?? 0) + 1;
    const contentHash = computeSimpleHash(`${normalizedKey}:${params.answer}`);
    const tokenValid = await this.#authority.verifyToken(
      params.approvalToken,
      id,
      version,
      contentHash
    );
    const status: VerificationStatus =
      params.verificationStatus === 'superseded'
        ? 'superseded'
        : params.verificationStatus === 'unverified'
          ? 'unverified'
          : tokenValid
            ? 'verified'
            : 'unverified';
    const approver = tokenValid ? params.approvalToken!.approver : undefined;

    const record: VerifiedMemoryRecord = {
      id,
      originalQuery: params.query,
      normalizedKey,
      answer: params.answer,
      domain: params.domain ?? 'general',
      verificationStatus: status,
      confidence: Math.max(0, Math.min(1, params.confidence ?? (status === 'verified' ? 1.0 : 0.5))),
      source: params.source ?? (approver ? 'owner_verified' : 'unverified_input'),
      evidenceRefs: params.evidenceRefs ?? [],
      ...(approver ? { approvedBy: approver } : {}),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      version,
      contentHash,
      history: [
        ...(existing?.history ?? []),
        { version, status, timestamp: now, actor: approver ?? 'unverified_caller' },
      ],
    };
    record.recordMac = await this.#authority.computeMac(record);
    const saved = existing
      ? await this.#repo.upsertIfVersionMatches(record, existing.version)
      : await this.#repo.insertIfAbsent(record);
    return saved ? record : null;
  }

  async recall(query: string, minConfidence = 0.8): Promise<RecallResult> {
    const normalized = normalizeQuery(query);
    if (normalized) {
      const entry = await this.#repo.getByNormalizedKey(normalized);
      if (
        entry &&
        entry.verificationStatus === 'verified' &&
        entry.confidence >= minConfidence
      ) {
        if (typeof entry.recordMac !== 'string' || !entry.recordMac) {
          return { hit: false, source: 'none', confidence: 0, retrievalMethod: 'none' };
        }
        const expectedMac = await this.#authority.computeMac(entry);
        if (entry.recordMac !== expectedMac) {
          return { hit: false, source: 'none', confidence: 0, retrievalMethod: 'none' };
        }
        return {
          hit: true,
          source: 'memory',
          answer: entry.answer,
          confidence: entry.confidence,
          recordId: entry.id,
          retrievalMethod: 'exact_normalized',
        };
      }
    }

    const mathResult = evaluateSafeArithmetic(query);
    if (mathResult !== null) {
      const formatted = Number.isInteger(mathResult)
        ? String(mathResult)
        : String(Number(mathResult.toFixed(6)));
      return {
        hit: true,
        source: 'deterministic_math',
        answer: formatted,
        confidence: 1.0,
        retrievalMethod: 'deterministic_parser',
      };
    }

    return { hit: false, source: 'none', confidence: 0, retrievalMethod: 'none' };
  }

  async size(): Promise<number> {
    return await this.#repo.count();
  }
}
