/**
 * TrustedOwnerApprovalGateway — Bridges Cloudflare Access JWT authentication
 * (`authenticateRequestAsync`) to `MemoryApprovalAuthority` and `MemoryFirstRecall`.
 *
 * Security invariants:
 * - Never accepts caller-supplied `AuthResult` or `OwnerPrincipal` objects.
 * - Verifies the incoming `Request` via `authenticateRequestAsync(request, env)`.
 * - Requires `authenticated === true`, `role === 'owner'`, and non-empty `identity`.
 * - Keeps `#authority` private so ordinary callers, AI agents, and offline CLI
 *   sessions cannot issue approval tokens.
 */

import { authenticateRequestAsync, type ProductionAuthConfig } from './auth';
import type {
  MemoryApprovalAuthority,
  MemoryFirstRecall,
  OwnerPrincipal,
  VerifiedMemoryRecord,
} from './memoryFirstRecall';

export interface OwnerApprovalResult {
  ok: boolean;
  reason: string;
  record?: VerifiedMemoryRecord;
}

export class TrustedOwnerApprovalGateway {
  readonly #authority: MemoryApprovalAuthority;
  readonly #memory: MemoryFirstRecall;

  constructor(authority: MemoryApprovalAuthority, memory: MemoryFirstRecall) {
    this.#authority = authority;
    this.#memory = memory;
  }

  async approveFromRequest(
    request: Request,
    config: ProductionAuthConfig,
    params: {
      query: string;
      recordId: string;
      version: number;
      contentHash: string;
      evidenceRefs?: string[];
    }
  ): Promise<OwnerApprovalResult> {
    const auth = await authenticateRequestAsync(request, 'production', config);
    if (!auth.authenticated || !auth.user?.trim()) {
      return {
        ok: false,
        reason: auth.reason ?? 'Owner authentication failed; approval denied.',
      };
    }

    const principal: OwnerPrincipal = {
      id: auth.user.trim(),
      kind: 'cloudflare_access',
      authenticated: true,
      permissions: ['memory:approve'],
    };

    const token = await this.#authority.issueScopedToken(
      principal,
      params.recordId,
      params.version,
      params.contentHash
    );

    const record = await this.#memory.approveMemory(
      params.query,
      token,
      params.evidenceRefs ?? []
    );

    if (!record) {
      return {
        ok: false,
        reason: 'Memory record not found, already superseded, or token scope mismatch.',
      };
    }

    return { ok: true, reason: 'Approved by authenticated owner.', record };
  }

  async supersedeFromRequest(
    request: Request,
    config: ProductionAuthConfig,
    params: {
      query: string;
      recordId: string;
      version: number;
      contentHash: string;
      supersededBy: string;
    }
  ): Promise<OwnerApprovalResult> {
    const auth = await authenticateRequestAsync(request, 'production', config);
    if (!auth.authenticated || !auth.user?.trim()) {
      return {
        ok: false,
        reason: auth.reason ?? 'Owner authentication failed; supersession denied.',
      };
    }

    const principal: OwnerPrincipal = {
      id: auth.user.trim(),
      kind: 'cloudflare_access',
      authenticated: true,
      permissions: ['memory:approve'],
    };

    const token = await this.#authority.issueScopedToken(
      principal,
      params.recordId,
      params.version,
      params.contentHash
    );

    const record = await this.#memory.supersedeMemory(
      params.query,
      token,
      params.supersededBy
    );

    if (!record) {
      return {
        ok: false,
        reason: 'Memory record not found or token scope mismatch.',
      };
    }

    return { ok: true, reason: 'Superseded by authenticated owner.', record };
  }
}
