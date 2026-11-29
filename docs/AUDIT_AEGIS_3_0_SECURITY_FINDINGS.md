# AEGIS 3.0 — Security Findings

- **Auth**: Localhost-only dev auth (`x-aegis-dev-user: local-owner`) + RS256 JWKS Cloudflare Access JWT verification in `production` mode (`src/core/auth.ts`). **No bypasses found.**
- **SecurityGateway**: Immutable denials for `finance:transfer`, `security:modify_policy`, `secrets:read_raw`, `pricing:quote`, `telephony:outbound_pstn`.
- **SSRF & Archive Security**: `validateSafePublicUrl()` and `validateSkillFilePath()` block private IPs, metadata endpoints, embedded credentials, and `..` path traversal.
- **Finding (Low)**: `src/App.tsx` currently instantiates `SwarmOrchestrator` in-browser using `InMemory*` stores rather than calling `/api/*` over HTTP.
