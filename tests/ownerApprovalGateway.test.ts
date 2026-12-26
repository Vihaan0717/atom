import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryApprovalAuthority, MemoryFirstRecall, InMemoryRecallRepository } from '../src/core/memoryFirstRecall';
import { TrustedOwnerApprovalGateway } from '../src/core/ownerApprovalGateway';
import type { ProductionAuthConfig } from '../src/core/auth';

function base64UrlEncode(bytes: Uint8Array): string {
  return Buffer.from(bytes)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function signTestJwt(
  privateKey: CryptoKey,
  kid: string,
  payload: Record<string, unknown>
): Promise<string> {
  const header = base64UrlEncode(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid })));
  const body = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const signingInput = `${header}.${body}`;
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    privateKey,
    new TextEncoder().encode(signingInput)
  );
  return `${signingInput}.${base64UrlEncode(new Uint8Array(sig))}`;
}

describe('Milestone 01.7.4 — TrustedOwnerApprovalGateway', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('approves and supersedes memory only with a valid RS256 Cloudflare Access owner JWT', async () => {
    const { publicKey, privateKey } = await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify']
    );
    const jwk = (await crypto.subtle.exportKey('jwk', publicKey)) as JsonWebKey & { kid?: string };
    jwk.kid = 'test-kid-1';

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 }))
    );

    const env: ProductionAuthConfig = {
      teamDomain: 'https://atom-team.cloudflareaccess.com',
      accessAud: 'atom-aud',
      ownerEmail: 'owner@example.com',
      jwksOverride: { keys: [jwk] },
    };

    const authority = new MemoryApprovalAuthority('gateway-secret-key-1234');
    const memory = new MemoryFirstRecall(new InMemoryRecallRepository(), authority);
    const gateway = new TrustedOwnerApprovalGateway(authority, memory);

    const candidate = await memory.storeCandidate({
      query: 'What is the speed of light?',
      answer: '299,792,458 m/s',
      confidence: 0.99,
    });
    expect((await memory.recall('What is the speed of light?')).hit).toBe(false);

    const nowSec = Math.floor(Date.now() / 1000);
    const validJwt = await signTestJwt(privateKey, 'test-kid-1', {
      iss: 'https://atom-team.cloudflareaccess.com',
      aud: ['atom-aud'],
      email: 'owner@example.com',
      exp: nowSec + 300,
    });

    const req = new Request('https://atom.example.com/api/memory/approve', {
      method: 'POST',
      headers: { 'Cf-Access-Jwt-Assertion': validJwt },
    });

    const approved = await gateway.approveFromRequest(req, env, {
      query: 'What is the speed of light?',
      recordId: candidate!.id,
      version: candidate!.version,
      contentHash: candidate!.contentHash,
      evidenceRefs: ['physics-codata'],
    });
    expect(approved, approved.reason).toMatchObject({ ok: true });
    expect(approved.record?.verificationStatus).toBe('verified');
    expect((await memory.recall('What is the speed of light?')).hit).toBe(true);

    // Wrong owner email is rejected
    const wrongOwnerJwt = await signTestJwt(privateKey, 'test-kid-1', {
      iss: 'https://atom-team.cloudflareaccess.com',
      aud: ['atom-aud'],
      email: 'attacker@example.com',
      exp: nowSec + 300,
    });
    const wrongRes = await gateway.supersedeFromRequest(
      new Request('https://atom.example.com/api/memory/supersede', {
        method: 'POST',
        headers: { 'Cf-Access-Jwt-Assertion': wrongOwnerJwt },
      }),
      env,
      {
        query: 'What is the speed of light?',
        recordId: approved.record!.id,
        version: approved.record!.version,
        contentHash: approved.record!.contentHash,
        supersededBy: 'attacker',
      }
    );
    expect(wrongRes.ok).toBe(false);
    expect((await memory.recall('What is the speed of light?')).hit).toBe(true);

    // Expired JWT is rejected
    const expiredJwt = await signTestJwt(privateKey, 'test-kid-1', {
      iss: 'https://atom-team.cloudflareaccess.com',
      aud: ['atom-aud'],
      email: 'owner@example.com',
      exp: nowSec - 60,
    });
    const expiredRes = await gateway.supersedeFromRequest(
      new Request('https://atom.example.com/api/memory/supersede', {
        method: 'POST',
        headers: { 'Cf-Access-Jwt-Assertion': expiredJwt },
      }),
      env,
      {
        query: 'What is the speed of light?',
        recordId: approved.record!.id,
        version: approved.record!.version,
        contentHash: approved.record!.contentHash,
        supersededBy: 'owner',
      }
    );
    expect(expiredRes.ok).toBe(false);

    // Unauthenticated request (no JWT) is rejected
    const unauthRes = await gateway.approveFromRequest(
      new Request('https://atom.example.com/api/memory/approve', { method: 'POST' }),
      env,
      {
        query: 'What is the speed of light?',
        recordId: candidate!.id,
        version: candidate!.version,
        contentHash: candidate!.contentHash,
      }
    );
    expect(unauthRes.ok).toBe(false);

    // Authenticated owner can supersede
    const supRes = await gateway.supersedeFromRequest(
      new Request('https://atom.example.com/api/memory/supersede', {
        method: 'POST',
        headers: { 'Cf-Access-Jwt-Assertion': validJwt },
      }),
      env,
      {
        query: 'What is the speed of light?',
        recordId: approved.record!.id,
        version: approved.record!.version,
        contentHash: approved.record!.contentHash,
        supersededBy: 'owner@example.com',
      }
    );
    expect(supRes.ok).toBe(true);
    expect((await memory.recall('What is the speed of light?')).hit).toBe(false);

    // Tampered signature is rejected
    const parts = validJwt.split('.');
    const tamperedJwt = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -2)}AA`;
    const tamperedRes = await gateway.approveFromRequest(
      new Request('https://atom.example.com/api/memory/approve', {
        method: 'POST',
        headers: { 'Cf-Access-Jwt-Assertion': tamperedJwt },
      }),
      env,
      {
        query: 'What is the speed of light?',
        recordId: candidate!.id,
        version: candidate!.version,
        contentHash: candidate!.contentHash,
      }
    );
    expect(tamperedRes.ok).toBe(false);

    // Wrong audience is rejected
    const wrongAudJwt = await signTestJwt(privateKey, 'test-kid-1', {
      iss: 'https://atom-team.cloudflareaccess.com',
      aud: ['wrong-aud'],
      email: 'owner@example.com',
      exp: nowSec + 300,
    });
    const wrongAudRes = await gateway.approveFromRequest(
      new Request('https://atom.example.com/api/memory/approve', {
        method: 'POST',
        headers: { 'Cf-Access-Jwt-Assertion': wrongAudJwt },
      }),
      env,
      {
        query: 'What is the speed of light?',
        recordId: candidate!.id,
        version: candidate!.version,
        contentHash: candidate!.contentHash,
      }
    );
    expect(wrongAudRes.ok).toBe(false);

    // Wrong issuer is rejected
    const wrongIssJwt = await signTestJwt(privateKey, 'test-kid-1', {
      iss: 'https://evil-team.cloudflareaccess.com',
      aud: ['atom-aud'],
      email: 'owner@example.com',
      exp: nowSec + 300,
    });
    const wrongIssRes = await gateway.approveFromRequest(
      new Request('https://atom.example.com/api/memory/approve', {
        method: 'POST',
        headers: { 'Cf-Access-Jwt-Assertion': wrongIssJwt },
      }),
      env,
      {
        query: 'What is the speed of light?',
        recordId: candidate!.id,
        version: candidate!.version,
        contentHash: candidate!.contentHash,
      }
    );
    expect(wrongIssRes.ok).toBe(false);
  });

  it('persists candidate -> approve -> recall -> supersede across separate D1-backed requests and fails closed without secret', async () => {
    const { D1MemoryRecallRepository } = await import('../src/core/d1MemoryRecallRepository');
    const rows = new Map<string, Record<string, unknown>>();
    const mockD1 = {
      prepare(sql: string) {
        let bound: unknown[] = [];
        return {
          bind(...args: unknown[]) {
            bound = args;
            return this;
          },
          async first() {
            if (sql.includes('COUNT(*)')) {
              return { cnt: rows.size };
            }
            const key = String(bound[0] ?? '');
            return (rows.get(key) as Record<string, unknown>) ?? null;
          },
          async run() {
            if (sql.includes('INSERT INTO verified_memory_records')) {
              rows.set(String(bound[0]), {
                normalized_key: bound[0],
                id: bound[1],
                original_query: bound[2],
                answer: bound[3],
                domain: bound[4],
                verification_status: bound[5],
                confidence: bound[6],
                source: bound[7],
                evidence_refs_json: bound[8],
                approved_by: bound[9],
                created_at: bound[10],
                updated_at: bound[11],
                version: bound[12],
                content_hash: bound[13],
                superseded_by: bound[14],
                history_json: bound[15],
                record_mac: bound[16],
              });
              return { success: true, meta: { changes: 1 } };
            } else if (sql.includes('UPDATE verified_memory_records')) {
              const key = String(bound[15]);
              const expectedVer = Number(bound[16]);
              const existing = rows.get(key);
              if (existing && existing.version === expectedVer) {
                rows.set(key, {
                  ...existing,
                  id: bound[0],
                  original_query: bound[1],
                  answer: bound[2],
                  domain: bound[3],
                  verification_status: bound[4],
                  confidence: bound[5],
                  source: bound[6],
                  evidence_refs_json: bound[7],
                  approved_by: bound[8],
                  updated_at: bound[9],
                  version: bound[10],
                  content_hash: bound[11],
                  superseded_by: bound[12],
                  history_json: bound[13],
                  record_mac: bound[14],
                });
                return { success: true, meta: { changes: 1 } };
              }
              return { success: true, meta: { changes: 0 } };
            }
            return { success: true };
          },
        };
      },
    } as unknown as import('@cloudflare/workers-types').D1Database;

    const { publicKey, privateKey } = await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify']
    );
    const jwk = (await crypto.subtle.exportKey('jwk', publicKey)) as JsonWebKey & { kid?: string };
    jwk.kid = 'd1-kid-1';
    const env: ProductionAuthConfig = {
      teamDomain: 'https://atom-team.cloudflareaccess.com',
      accessAud: 'atom-aud',
      ownerEmail: 'owner@example.com',
      jwksOverride: { keys: [jwk] },
    };

    const secret = 'stable-production-secret-123456';
    // Request 1: store candidate in D1
    const repo1 = new D1MemoryRecallRepository(mockD1);
    const auth1 = new MemoryApprovalAuthority(secret);
    const mem1 = new MemoryFirstRecall(repo1, auth1);
    const cand = await mem1.storeCandidate({
      query: 'D1 persistence test',
      answer: 'persisted in D1',
      confidence: 0.98,
    });
    expect(cand?.verificationStatus).toBe('unverified');

    // Request 2: new MemoryFirstRecall + Gateway instance approves using D1
    const repo2 = new D1MemoryRecallRepository(mockD1);
    const auth2 = new MemoryApprovalAuthority(secret);
    const mem2 = new MemoryFirstRecall(repo2, auth2);
    const gw2 = new TrustedOwnerApprovalGateway(auth2, mem2);

    const nowSec = Math.floor(Date.now() / 1000);
    const jwt = await signTestJwt(privateKey, 'd1-kid-1', {
      iss: 'https://atom-team.cloudflareaccess.com',
      aud: ['atom-aud'],
      email: 'owner@example.com',
      exp: nowSec + 300,
    });

    const approveRes = await gw2.approveFromRequest(
      new Request('https://atom.example.com/api/memory/recall/approve', {
        method: 'POST',
        headers: { 'Cf-Access-Jwt-Assertion': jwt },
      }),
      env,
      {
        query: 'D1 persistence test',
        recordId: cand!.id,
        version: cand!.version,
        contentHash: cand!.contentHash,
      }
    );
    expect(approveRes.ok).toBe(true);

    // Request 3: new instance recalls from D1
    const repo3 = new D1MemoryRecallRepository(mockD1);
    const mem3 = new MemoryFirstRecall(repo3, new MemoryApprovalAuthority(secret));
    const recalled = await mem3.recall('D1 persistence test');
    expect(recalled.hit).toBe(true);
    expect(recalled.answer).toBe('persisted in D1');

    // Tampered recordMac in D1 is rejected on recall()
    const storedRow = rows.get('d1 persistence test')!;
    storedRow.answer = 'tampered answer';
    expect((await mem3.recall('D1 persistence test')).hit).toBe(false);

    // Worker handleRequest() fails closed (503) when MEMORY_APPROVAL_SECRET is missing
    const { handleRequest } = await import('../src/worker/index');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 }))
    );

    const missingSecretRes = await handleRequest(
      new Request('http://127.0.0.1:8787/api/memory/recall?q=test', {
        method: 'GET',
        headers: { 'x-aegis-local-user': 'local-dev' },
      }),
      { DB: mockD1, AEGIS_ENV: 'local-dev', AUTH_MODE: 'local' }
    );
    expect([401, 403, 503]).toContain(missingSecretRes.status);
  });

  it('exercises full handleRequest() lifecycle over real node:sqlite D1 with optimistic concurrency and mandatory MAC', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { handleRequest } = await import('../src/worker/index');

    const sqlite = new DatabaseSync(':memory:');
    const migrationSql = readFileSync(
      join(process.cwd(), 'migrations/0013_verified_memory_recall.sql'),
      'utf8'
    );
    sqlite.exec(migrationSql);

    const realSqliteD1 = {
      prepare(sql: string) {
        let bound: unknown[] = [];
        return {
          bind(...args: unknown[]) {
            bound = args;
            return this;
          },
          async first() {
            const stmt = sqlite.prepare(sql);
            const row = stmt.get(...(bound as import('node:sqlite').SQLInputValue[]));
            return (row as Record<string, unknown>) ?? null;
          },
          async run() {
            const stmt = sqlite.prepare(sql);
            const info = stmt.run(...(bound as import('node:sqlite').SQLInputValue[]));
            return { success: true, meta: { changes: Number(info.changes) } };
          },
        };
      },
    } as unknown as import('@cloudflare/workers-types').D1Database;

    const { publicKey, privateKey } = await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify']
    );
    const jwk = (await crypto.subtle.exportKey('jwk', publicKey)) as JsonWebKey & { kid?: string };
    jwk.kid = 'sqlite-kid-1';

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 }))
    );

    const nowSec = Math.floor(Date.now() / 1000);
    const jwt = await signTestJwt(privateKey, 'sqlite-kid-1', {
      iss: 'https://sqlite-team.cloudflareaccess.com',
      aud: ['atom-aud'],
      email: 'owner@example.com',
      exp: nowSec + 300,
    });

    const workerEnv = {
      DB: realSqliteD1,
      AEGIS_ENV: 'production',
      AUTH_MODE: 'production',
      CF_ACCESS_AUD: 'atom-aud',
      CF_ACCESS_OWNER_EMAIL: 'owner@example.com',
      CF_ACCESS_TEAM_DOMAIN: 'https://sqlite-team.cloudflareaccess.com',
      MEMORY_APPROVAL_SECRET: 'sqlite-prod-secret-123456',
    };

    // 1. Create candidate
    const candRes = await handleRequest(
      new Request('https://atom.example.com/api/memory/recall/candidate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Cf-Access-Jwt-Assertion': jwt },
        body: JSON.stringify({ query: 'SQLite D1 fact', answer: 'real sqlite', confidence: 0.99 }),
      }),
      workerEnv
    );
    expect(candRes.status, await candRes.clone().text()).toBe(201);
    const candBody = (await candRes.json()) as { record: { id: string; version: number; contentHash: string } };

    // 2. Unverified candidate is not recalled
    const recall1 = await handleRequest(
      new Request('https://atom.example.com/api/memory/recall?q=SQLite%20D1%20fact', {
        headers: { 'Cf-Access-Jwt-Assertion': jwt },
      }),
      workerEnv
    );
    expect(((await recall1.json()) as { hit: boolean }).hit).toBe(false);

    // 3. Approve candidate
    const appRes = await handleRequest(
      new Request('https://atom.example.com/api/memory/recall/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Cf-Access-Jwt-Assertion': jwt },
        body: JSON.stringify({
          query: 'SQLite D1 fact',
          recordId: candBody.record.id,
          version: candBody.record.version,
          contentHash: candBody.record.contentHash,
        }),
      }),
      workerEnv
    );
    expect(appRes.status).toBe(200);
    const appBody = (await appRes.json()) as { record: { id: string; version: number; contentHash: string } };

    // 4. Recall approved record
    const recall2 = await handleRequest(
      new Request('https://atom.example.com/api/memory/recall?q=SQLite%20D1%20fact', {
        headers: { 'Cf-Access-Jwt-Assertion': jwt },
      }),
      workerEnv
    );
    expect(((await recall2.json()) as { hit: boolean; answer: string }).answer).toBe('real sqlite');

    // 5. Stale version approval fails
    const staleRes = await handleRequest(
      new Request('https://atom.example.com/api/memory/recall/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Cf-Access-Jwt-Assertion': jwt },
        body: JSON.stringify({
          query: 'SQLite D1 fact',
          recordId: candBody.record.id,
          version: candBody.record.version,
          contentHash: candBody.record.contentHash,
        }),
      }),
      workerEnv
    );
    expect(staleRes.status).toBe(403);

    // 6. Supersede record
    const supRes = await handleRequest(
      new Request('https://atom.example.com/api/memory/recall/supersede', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Cf-Access-Jwt-Assertion': jwt },
        body: JSON.stringify({
          query: 'SQLite D1 fact',
          recordId: appBody.record.id,
          version: appBody.record.version,
          contentHash: appBody.record.contentHash,
          supersededBy: 'owner@example.com',
        }),
      }),
      workerEnv
    );
    expect(supRes.status).toBe(200);

    // 7. Superseded record is not recalled
    const recall3 = await handleRequest(
      new Request('https://atom.example.com/api/memory/recall?q=SQLite%20D1%20fact', {
        headers: { 'Cf-Access-Jwt-Assertion': jwt },
      }),
      workerEnv
    );
    expect(((await recall3.json()) as { hit: boolean }).hit).toBe(false);

    // 8. Concurrent initial creations: only one succeeds
    const [c1, c2] = await Promise.all([
      handleRequest(
        new Request('https://atom.example.com/api/memory/recall/candidate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Cf-Access-Jwt-Assertion': jwt },
          body: JSON.stringify({ query: 'race-key', answer: 'first', confidence: 0.9 }),
        }),
        workerEnv
      ),
      handleRequest(
        new Request('https://atom.example.com/api/memory/recall/candidate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Cf-Access-Jwt-Assertion': jwt },
          body: JSON.stringify({ query: 'race-key', answer: 'second', confidence: 0.9 }),
        }),
        workerEnv
      ),
    ]);
    expect([c1.status, c2.status].sort()).toEqual([201, 400]);

    // 9. Missing record_mac in SQLite fails closed
    sqlite.exec(`UPDATE verified_memory_records SET verification_status = 'verified', record_mac = NULL`);
    const recall4 = await handleRequest(
      new Request('https://atom.example.com/api/memory/recall?q=SQLite%20D1%20fact', {
        headers: { 'Cf-Access-Jwt-Assertion': jwt },
      }),
      workerEnv
    );
    expect(((await recall4.json()) as { hit: boolean }).hit).toBe(false);
  });
});
