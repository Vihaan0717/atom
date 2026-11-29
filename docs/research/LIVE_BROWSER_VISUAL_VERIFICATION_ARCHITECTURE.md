# Live Browser & Visual Verification Architecture (CAP-04 Priority Track)

**Status**: Architecture & Blocker Spec (`src/core/browserAutomation.ts` currently mock-only; Antigravity `browser` blocked by missing Chrome `DevToolsActivePort`)

## 1. Confirmed Blockers vs. Available Paths
- **Current Blocker 1 (Host Chrome)**: `DevToolsActivePort` not active -> Antigravity `browser` subagent cannot attach until user enables `chrome://inspect/#remote-debugging`.
- **Current Blocker 2 (Worker Runtime)**: Cloudflare Workers isolates cannot spawn headless Chromium directly; `npx playwright` CLI (`1.65.1`) exists on the Windows host, though not installed in `package.json`.
- **Current Blocker 3 (Vision Path)**: `GeminiModelAdapter.generate()` in `src/core/aiAdapter.ts` only accepts text `prompt`, not multimodal image `inlineData` parts.

## 2. Target Provider-Neutral Adapter (`BrowserObservationAdapter`)
Unify Antigravity `browser` and portable Playwright behind an extended interface in `src/core/browserAutomation.ts` without tight vendor lock-in:
```text
SwarmOrchestrator -> BrowserObservationAdapter (Antigravity | Playwright CDP | Mock)
   1. open isolated session (no user personal cookies/passwords)
   2. setViewport(1280x800) & setViewport(390x844)
   3. capture DOM + Accessibility Snapshot + consoleErrors[] + failedRequests[]
   4. execute functional assertions (fill invalid/valid forms, click nav, reload)
   5. capture cropped + full viewport PNG artifacts -> Artifact Store
   6. invoke Auditor multimodal VLM check ONLY with relevant screenshots + structured defects
```

## 3. Verification Principle & Anti-Waste Guardrails
- **Screenshots Are Observations, Not Proof**: Always combine VLM pixel critique with deterministic DOM roles, functional clicks, `localStorage`/API reload checks, and console/network error assertions.
- **Token Control**: Send Accessibility Tree snapshots + console/network JSON before images; send only the active viewport/cropped component image (never full screenshot histories).
- **Security**: Domain allowlist (`localhost`, `127.0.0.1`, explicit test origins) and isolated ephemeral browser profiles only.
