export interface AuthResult {
  authenticated: boolean;
  user?: string;
  status: number;
  reason?: string;
}

export interface ProductionAuthConfig {
  accessAud?: string;
  ownerEmail?: string;
  teamDomain?: string;
  jwksOverride?: { keys: JsonWebKeyWithKid[] };
}

export interface JsonWebKeyWithKid extends JsonWebKey {
  kid?: string;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const jwksCache = new Map<string, { keys: JsonWebKeyWithKid[]; fetchedAt: number }>();

function base64UrlToUint8Array(b64url: string): Uint8Array {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), '=');
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function decodeJsonPart(b64url: string): Record<string, unknown> | null {
  try {
    const bytes = base64UrlToUint8Array(b64url);
    return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function getJwksKeys(teamDomain: string, forceRefresh = false): Promise<JsonWebKeyWithKid[]> {
  const cached = jwksCache.get(teamDomain);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < 300_000) {
    return cached.keys;
  }
  const url = `${teamDomain.replace(/\/$/, '')}/cdn-cgi/access/certs`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch Cloudflare Access JWKS: HTTP ${res.status}`);
  const data = (await res.json()) as { keys?: JsonWebKeyWithKid[] };
  const keys = data.keys ?? [];
  jwksCache.set(teamDomain, { keys, fetchedAt: Date.now() });
  return keys;
}

export async function authenticateRequestAsync(
  request: Request,
  authMode: string = 'development',
  prodConfig: ProductionAuthConfig = {},
): Promise<AuthResult> {
  if (authMode !== 'development') {
    if (!prodConfig.accessAud || !prodConfig.ownerEmail || !prodConfig.teamDomain) {
      return {
        authenticated: false,
        status: 401,
        reason: 'Production auth requires CF_ACCESS_AUD, CF_ACCESS_OWNER_EMAIL, and CF_ACCESS_TEAM_DOMAIN (fail-closed).',
      };
    }

    const jwt = request.headers.get('Cf-Access-Jwt-Assertion');
    if (!jwt) {
      return { authenticated: false, status: 401, reason: 'Missing Cf-Access-Jwt-Assertion header.' };
    }

    const parts = jwt.split('.');
    if (parts.length !== 3) {
      return { authenticated: false, status: 401, reason: 'Malformed Cloudflare Access JWT.' };
    }

    const header = decodeJsonPart(parts[0]);
    const payload = decodeJsonPart(parts[1]);
    if (!header || !payload) {
      return { authenticated: false, status: 401, reason: 'Malformed Cloudflare Access JWT.' };
    }

    if (header.alg !== 'RS256' || typeof header.kid !== 'string') {
      return { authenticated: false, status: 401, reason: 'Unsupported JWT algorithm or missing kid.' };
    }

    let keys = prodConfig.jwksOverride?.keys ?? (await getJwksKeys(prodConfig.teamDomain));
    let jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk && !prodConfig.jwksOverride) {
      keys = await getJwksKeys(prodConfig.teamDomain, true);
      jwk = keys.find((k) => k.kid === header.kid);
    }
    if (!jwk) {
      return { authenticated: false, status: 401, reason: `Unknown signing key kid '${header.kid}'.` };
    }

    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const dataBytes = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const sigBytes = base64UrlToUint8Array(parts[2]);
    const validSig = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      sigBytes as BufferSource,
      dataBytes as BufferSource,
    );
    if (!validSig) {
      return { authenticated: false, status: 401, reason: 'Invalid Cloudflare Access JWT signature.' };
    }

    if (payload.iss !== prodConfig.teamDomain) {
      return { authenticated: false, status: 403, reason: 'Cloudflare Access JWT issuer mismatch.' };
    }

    const audList = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!audList.includes(prodConfig.accessAud)) {
      return { authenticated: false, status: 403, reason: 'Cloudflare Access JWT audience mismatch.' };
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
      return { authenticated: false, status: 401, reason: 'Expired Cloudflare Access JWT.' };
    }
    if (typeof payload.nbf === 'number' && payload.nbf > nowSec) {
      return { authenticated: false, status: 401, reason: 'Cloudflare Access JWT not yet valid (nbf).' };
    }

    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    if (!email || email !== prodConfig.ownerEmail.trim().toLowerCase()) {
      return { authenticated: false, status: 403, reason: 'Unauthorized Cloudflare Access identity.' };
    }

    return { authenticated: true, user: email, status: 200 };
  }

  const url = new URL(request.url);
  if (!LOCAL_HOSTS.has(url.hostname)) {
    return {
      authenticated: false,
      status: 403,
      reason: `Development auth is restricted to localhost; rejected host '${url.hostname}'.`,
    };
  }

  const devUser = request.headers.get('x-aegis-dev-user');
  if (devUser !== 'local-owner') {
    return { authenticated: false, status: 401, reason: "Missing or invalid 'x-aegis-dev-user' header." };
  }

  return { authenticated: true, user: devUser, status: 200 };
}
