# AEGIS 3.0 — CAP-05 Implementation Plan

**Phase**: CAP-05 — Frontend Design Intelligence, Design-System Skills & Automated UI Quality Gates  
**Status**: In Progress

## 1. Work Packages
1. **CAP-05.0 — Baseline & Planning**: Verify CAP-04 baseline, document research & skill catalog, create verification report template.
2. **CAP-05.1 — Design Brief Specification (`src/core/designSystem.ts`)**: Typed, versioned `DesignBrief` with validation (goal, audience, CTA, colour/token safety, URL allowlist, content bounds).
3. **CAP-05.2 — Design-System & Token Engine (`src/core/designSystem.ts`)**: DTCG 2025.10-aligned `DesignTokenSet`, semantic alias resolution, cycle detection, WCAG 2.2 relative-luminance contrast math, CSS custom properties generator, deterministic SHA-256 content hash.
4. **CAP-05.3 — Design Skills (`.agents/skills/`)**: Actionable skill packages (`design-brief-engineering`, `design-system-tokens`, `accessible-interaction-design`) with triggers, inputs/outputs, checklists, and security boundaries.
5. **CAP-05.4 — Independent UI Quality Evaluation Engine (`src/core/uiQualityEvaluator.ts`)**: Structured `UiQualityFinding` and `UiQualityReport` (accessibility, contrast, responsive overflow, 320px reflow, reduced-motion, subjective heuristic separation).
6. **CAP-05.5 — Bounded Design Correction Loop & Isolated Design Lab (`prototypes/design-lab/`)**: Standalone responsive landing page ("KiteNote") using generated tokens, tested in real Chromium at `1440x900`, `768x1024`, `390x844`, and `320px`, with a seeded defect detection + bounded correction verification.

## 2. Out of Scope
- No modifications to AEGIS Command Center (`src/App.tsx`) or GreenSprout (`prototypes/greensprout-web/`).
- No paid/external LLM calls (deterministic scripted providers only).
- No CAP-06 work.
