# Website UI/UX Design & Engineering Guide (CAP-05)

**Status**: Documented standard (`design-motion-engineering` Skill + W3C WCAG 2.2 + NN/g Heuristics + GreenSprout vertical slice experience)

## 1. Anti-Slop Design Brief (Mandatory Before Writing Code)
Every UI task executed by **04 Developer** must start with a 7-point brief rather than jumping directly to Tailwind cards:
1. Core user problem and brand identity.
2. Primary user persona & job-to-be-done.
3. Single highest-priority call to action (CTA).
4. Typographic hierarchy (fluid `clamp()` display scale, body measure `45–75ch`).
5. Deliberate palette tokens (`--bg`, `--surface`, `--ink`, `--accent`, `--border`) verified for WCAG AA contrast (`>= 4.5:1` body, `>= 3:1` large text/UI).
6. Responsive breakpoints (mobile `390px`, tablet `768px`, laptop `1280px`) with zero horizontal overflow.
7. Explicit motion & reduced-motion (`@media (prefers-reduced-motion: reduce)`) policy.

## 2. Architecture & Visual Quality Loop
1. **Design Tokens First** (`styles.css` `:root`) before page components.
2. **Modular Motion Primitives** (`motion.ts`: `IntersectionObserver` scroll reveal, pointer CSS 3D tilt with hardware/reduced-motion fallback, composited `transform`/`opacity` only).
3. **Complete State Matrix**: Every interactive form/route must implement loading, empty, inline validation error (`role="alert"`), success (`role="status"`), keyboard `:focus-visible`, and `aria-current`.
4. **Evidence Gate**: `tsc --noEmit && vite build` proves compilation only. Functional + visual signoff requires DOM/accessibility assertions + desktop/mobile screenshots + zero console/network errors.

## 3. Current GreenSprout Reference Lessons
- V1 of `prototypes/greensprout-web/` passed build and CRUD persistence (`greensprout_enquiries_v1`), yet looked like a plain blog template because visual hierarchy, motion, and filter interactions were underspecified.
- V2 upgrade added 3D hero orb + floating glass chips, marquee strip, 3D tilt cards, category filtering, sorting, and `prefers-reduced-motion` support—proving that design criteria encoded into skills raise quality cleanly, while live browser screenshot QA remains blocked on this host until Chrome DevTools or Playwright package access is enabled.
