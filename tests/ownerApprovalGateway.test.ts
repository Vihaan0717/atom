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
});
