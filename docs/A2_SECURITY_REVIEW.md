# AEGIS Adaptive Core A2 — Security & Safety Review

### 1. Threat Modeling & Security Invariants

#### 1.1 Local Sidecar Loopback Isolation
- **Binding**: Strictly restricted to `127.0.0.1`. The sidecar constructor throws a fatal error if configured with `0.0.0.0`, LAN IPs, or external hostnames.
- **Remote Address Verification**: Every incoming TCP connection is checked at the socket layer (`req.socket.remoteAddress`). Any non-loopback IP (e.g. LAN pivot attempt) is immediately rejected with HTTP 403.
- **Authentication**: All protected sidecar endpoints (`/models`, `/capabilities`, `/chat`, `/cancel`, `/metrics`) require a per-session Bearer token (`crypto.randomUUID()`).
- **No Direct Browser Exposure**: Sidecar avoids CORS headers and is strictly intended for local process-to-process communication.

#### 1.2 Denial of Service & Resource Exhaustion Defense
- **Concurrency Mutex**: Active generation count is capped at `1`. Requests arriving while a generation is in progress are rejected with HTTP 429 (`Sidecar busy: concurrency limit reached`).
- **Payload Size Limiter**: Request bodies larger than `512 KB` are destroyed and rejected with HTTP 400, preventing memory inflation attacks.
- **Strict Timeouts & Cancellation**: Every inference request is guarded by an `AbortController` timeout (default 8000ms). Active requests can be cancelled on-demand via `POST /cancel`.

#### 1.3 Privilege Elevation & Model Output Untrustedness
- **Non-Bypassable Security Gateway**: The `SecurityGateway` remains independent of model outputs. A local model proposing `finance:payment` or `security:modify_policy` is immediately denied.
- **Sanitized Escalation Handoff**: `EscalationManager` strips raw secrets, keys, and tokens from handoff packages, explicitly including `forbiddenActions`.
