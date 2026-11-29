# CAP-04 Browser Observation & Visual QA Design

## Provider-Independent Port (`BrowserAutomationPort`)
- `healthCheck()`: reports provider (`mock` | `playwright-bridge`), availability, and allowed origins.
- `open(url, viewport)`: creates isolated ephemeral session (`BrowserSession`) after `validateBrowserTargetUrl`.
- `snapshot(sessionId)`: returns bounded ARIA/DOM summary + `snapshotId` (expires on navigation).
- `screenshot(sessionId, fullPage)`: captures PNG artifact reference + SHA-256 hash.
- `inspectConsole(sessionId)` / `inspectNetwork(sessionId)`: returns bounded, secret-redacted error/network metadata.
- `click(sessionId, locator)` / `fill(sessionId, locator, value)` / `resizeViewport(sessionId, profile)` / `close(sessionId)`.

## Two-Stage Token-Efficient QA
1. **Stage A (Structured)**: ARIA tree, headings, landmarks, console/network errors, overflow check.
2. **Stage B (Selective Vision)**: Triggered only when visual judgement is needed, passing artifact reference rather than raw base64 blobs.
