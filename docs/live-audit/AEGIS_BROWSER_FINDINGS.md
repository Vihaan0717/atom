# AEGIS 3.0 — Live Browser Findings

## 1. Real-Browser Defect Found & Fixed
- **Target**: AEGIS (`http://localhost:5173/`)
- **Viewport**: Mobile (`390x844`)
- **Before**: `document.documentElement.scrollWidth` was `405` against `window.innerWidth` `390` (`overflowX: true`), caused by `.shell` using `grid-template-columns: 1fr` (which defaults to `minmax(auto, 1fr)`) and `.sidebar` lacking `min-width: 0; max-width: 100%;` in `src/index.css` under `@media (max-width: 820px)`.
- **Fix**: Updated `src/index.css` `@media (max-width: 820px)` to use `grid-template-columns: minmax(0, 1fr);` on `.shell` and `min-width: 0; max-width: 100%;` on `.sidebar`.
- **After**: Re-ran real Chromium E2E audit; `scrollWidth` is now `390` (`overflowX: false`) across desktop (`1440x900`), tablet (`768x1024`), and mobile (`390x844`).

## 2. Console & Network Health
- **AEGIS (`http://localhost:5173/`)**: 0 console errors, 0 page errors, 0 failed network requests (`>= 400`).
- **GreenSprout (`http://localhost:4174/`)**: 0 console errors, 0 page errors, 0 failed network requests (`>= 400`), `overflowX: false` on desktop, tablet, and mobile.
