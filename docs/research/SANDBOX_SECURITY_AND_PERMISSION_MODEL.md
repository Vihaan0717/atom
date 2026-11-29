# Sandbox, Security & Permission Model (CAP-08)

**Status**: Security Threat Model & Isolation Boundary Architecture (`src/core/securityGateway.ts`, `src/core/auth.ts`, `src/core/skillSecurityScanner.ts`)

## 1. Current Controls Verified in Codebase
- `SecurityGateway`: Server-side RBAC check (`checkPermission`) + immutable `auditLogs`; blocks self-escalation, financial actions, and unauthorized domain access.
- `redactSensitiveContent()` (`src/core/aiAdapter.ts`): Scrubs emails, 12-16 digit numbers, API keys (`AIza...`, `sk-...`, `ghp_`), and `password|secret|token` strings before external LLM inference.
- `SkillSecurityScanner` (`src/core/skillSecurityScanner.ts`): Blocks prompt injections, SecurityGateway overrides, env secret access, and dynamic execution (`eval`, `child_process`, `rm -rf`).
- **Gap**: Workspace has no `.git` repo (`git status` fails), `DeveloperService` uses `MockGitHubAdapter`, and Workers isolate cannot run build/browser sandboxes (`SANDBOX_UNAVAILABLE`).

## 2. Right-Sized Isolation Matrix (Respecting ₹0 & Cloud-First `AGENTS.md`)

| Workload Risk | Appropriate Sandbox | Local VirtualBox / Docker? | Safeguards Required |
| :--- | :--- | :--- | :--- |
| **Control Plane & State** | Cloudflare Workers V8 Isolate + D1 | Not needed | Cloudflare Access (`AUTH_MODE=production`) or `local-owner` on localhost only |
| **Code Parallelism** | Git worktrees / feature branches (once `.git` initialized) | N/A (not a security boundary) | Protected `main`/`master`/`production` branches enforced in `DeveloperService` |
| **Untrusted Prototypes & UI Preview** | In-browser **WebContainers** (WASM) or remote ephemeral **CI runners** (GitHub Actions free tier) | Avoid always-on local VMs on laptop | Isolated test storage, no production `.dev.vars`, synthetic data only |
| **Browser Observation QA** | Isolated Chromium/Playwright context | Avoid attaching personal browser profile | Domain allowlist (`localhost`, `127.0.0.1`), clean cookies/IndexedDB per test run |

## 3. OWASP LLM & Agentic Threat Defenses
- **Prompt Injection (`LLM01`)**: Retrieved webpages, skill files, and form test inputs are untrusted data; `approveSkillAsync` binds owner approval to exact SHA-256 package manifest hashes so post-approval tampering fails immediately.
- **Excessive Agency (`LLM06`)**: Deterministic `SecurityGateway` + confirmation gates wrap any filesystem, PR, or DB write (`this.gateway.checkPermission(...)`).
- **Sensitive Information Disclosure (`LLM02`)**: Never embed API keys in Vite frontend bundles or logs; keep `GEMINI_API_KEY` solely in Worker `env` / `.dev.vars`.
