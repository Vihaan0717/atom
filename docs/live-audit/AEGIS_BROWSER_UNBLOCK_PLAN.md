# AEGIS 3.0 — Browser Environment Unblock & Live E2E Plan

## 1. Objective
Unblock real managed Chromium via Playwright on the Windows development host, bring up the CAP-04 loopback browser bridge (`127.0.0.1:9333`), run real-browser E2E acceptance tests against AEGIS (`http://localhost:5173/`) and GreenSprout (`http://localhost:4174/`) plus a disposable local Wrangler Worker/D1 (`127.0.0.1:8790`), visually inspect captured screenshots, demonstrate one real before/after UI fix, and issue an evidence-based verdict.

## 2. Stages
1. **Stage 0 (Baseline)**: Verify git working tree and local ports (`5173`, `4174` active; `8790`, `9333` free).
2. **Stage 1 (Playwright & Chromium)**: Install `playwright` as a `devDependency`, install Playwright-managed `chromium`, and run a trivial headless Chromium smoke test.
3. **Stage 2 (Loopback Bridge)**: Implement `scripts/playwright-bridge.mjs` bound strictly to `127.0.0.1:9333` with high-entropy Bearer token auth, strict origin allowlist, and clean context/browser teardown, matching `LocalPlaywrightBridgeAdapter` in `src/core/browserAutomation.ts`.
4. **Stage 3 (Real-Browser E2E & CAP-04 Persistence)**:
   - Verify `http://localhost:5173/` and `http://localhost:4174/` at `1440x900`, `768x1024`, and `390x844` via the bridge.
   - Capture real PNG screenshots to `artifacts/live-browser/`.
   - Start a disposable Wrangler Worker (`127.0.0.1:8790`, `--persist-to .wrangler/live-browser-d1`) and verify CAP-04 observation/finding persistence.
5. **Stage 4 & 5 (Visual Inspection & Before/After Fix)**:
   - Inspect all captured screenshots directly.
   - Identify one real UI defect, apply a minimal fix, re-run browser verification, and capture before/after screenshots.
   - Record findings in `docs/live-audit/AEGIS_BROWSER_FINDINGS.md`.
6. **Stage 6 (Verification & Cleanup)**:
   - Run `npx tsc --noEmit`, `npm run build`, `npm test`, and GreenSprout build.
   - Stop temporary bridge/Worker processes and clean disposable D1 state.
   - Write `docs/live-audit/AEGIS_BROWSER_LIVE_E2E_REPORT.md` and update `docs/live-audit/AEGIS_LIVE_ACCEPTANCE_REPORT.md`.
