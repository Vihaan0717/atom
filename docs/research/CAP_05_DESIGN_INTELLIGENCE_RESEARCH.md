# CAP-05 — Design Intelligence & Standards Research

**Access Date**: 2026-11-29  
**Note**: Standards and specifications below were consulted for normative criteria and implementation impact.

## 1. Authoritative Standards Baseline
1. **WCAG 2.2 Recommendation** (`https://www.w3.org/TR/WCAG22/`, W3C Recommendation):
   - Target: **Level AA** for `prototypes/design-lab/`.
   - Key criteria encoded: `1.4.3` Contrast (Minimum 4.5:1 normal text, 3:1 large text), `1.4.11` Non-text Contrast (3:1 UI components/focus), `1.4.10` Reflow (320 CSS px without 2D scrolling), `2.4.11` Focus Not Obscured (Minimum), `2.5.8` Target Size (Minimum 24x24 CSS px), `3.3.1`/`3.3.2` Error Identification & Labels.
2. **WAI-ARIA Authoring Practices Guide (APG)** (`https://www.w3.org/WAI/ARIA/apg/`):
   - Semantic HTML first (`<button>`, `<nav>`, `<main>`, `<label>`); ARIA only where native semantics are insufficient (e.g., FAQ accordion `aria-expanded` / `aria-controls`).
3. **Design Tokens Community Group (DTCG) 2025.10** (`https://www.designtokens.org/tr/2025.10/`):
   - Vendor-neutral `$value` / `$type` / `$description` token structure with `{group.token}` semantic alias references.
4. **Reduced Motion (`prefers-reduced-motion`)** (`https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion`):
   - All non-essential transitions/animations must be disabled or reduced under `@media (prefers-reduced-motion: reduce)`.
5. **Playwright Visual Comparisons** (`https://playwright.dev/docs/test-snapshots`):
   - Controlled viewport, device scale factor, animations, and thresholded diffs; screenshots are environment-dependent.
