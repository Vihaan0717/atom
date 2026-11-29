# AEGIS 3.0 — Phase 7 Security Audit

- **Authentication**: Localhost-only dev auth (`x-aegis-dev-user: local-owner` on `localhost`/`127.0.0.1`/`::1`) enforced; non-local hosts return `403`; `production` mode fails closed (`401`) until Cloudflare Access JWT verification is configured.
- **Authorization**: Independent `SecurityGateway` (`src/core/securityGateway.ts`) enforces immutable denials (`finance:transfer`, `security:modify_policy`, `secrets:read_raw`, `shell:unrestricted_local`) even against `jarvis`.
- **Finance & Memory Isolation**: `FinanceService` and `MemoryService` (`finance` domain) restrict raw access to `analyst` only; `jarvis` and `research` are blocked.
- **Secrets**: `GEMINI_API_KEY` stored via `wrangler secret put`; never present in `wrangler.toml`, client bundles, or logs.
- **Browser Allowlist**: `MockBrowserAutomationAdapter` blocks domains outside the approved allowlist (`403`).
- **Continual Learning**: `MemoryService.proposeImprovement()` blocks proposals targeting security policies, permissions, or credentials.
