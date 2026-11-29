# CAP-04 Security Review & Threat Model

1. **URL & SSRF Allowlist (`validateBrowserTargetUrl`)**:
   - Allows only `http:`/`https:` on explicitly configured origins (`localhost:5173`, `localhost:4174`, `127.0.0.1:8787`, or explicit owner-approved test origins).
   - Blocks `file:`, `javascript:`, `data:`, credentials-in-URL, cloud metadata (`169.254.169.254`), private/link-local IPs (`10.*`, `172.16-31.*`, `192.168.*`, `::1` unless allowlisted), and unapproved redirects.
2. **Session Isolation**: Ephemeral contexts only; no personal Chrome profiles or cookies persisted in D1.
3. **Mutating Action Gates**: `browser.click` and `browser.fill` can be gated behind `requiresOwnerApproval` or `SecurityGateway` (`code:write_sandbox` / `tasks:write`).
4. **Untrusted Content**: All DOM text, console logs, and network URLs are wrapped in `[UNTRUSTED_TOOL_OBSERVATION]` and redacted via `redactSensitiveContent()`.
