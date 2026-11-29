# AEGIS 3.0 — Functional Verification

- **Build (`npm run build`)**: `tsc --noEmit && vite build` exited with code `0`.
- **Automated Tests (`npm test`)**: **36/36 tests passed** in `tests/aegis.test.ts` (exit code `0`).
- **Live External Research Providers**:
  - `Crossref`: `HTTP 200` (`LIVE_AND_VERIFIED`)
  - `arXiv`: `HTTP 200` (`LIVE_AND_VERIFIED`)
  - `OpenAlex`: `HTTP 429` (`RATE_LIMITED` on anonymous pool)
- **Browser UI**: Vite dev server runs on `http://localhost:5173`; automated Chrome attach `BLOCKED` (Chrome remote debugging `DevToolsActivePort` not enabled).
