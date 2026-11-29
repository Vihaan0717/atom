---
name: accessible-interaction-design
description: Enforce WCAG 2.2 Level AA semantics, keyboard navigation, visible focus, target sizing, form validation feedback, and prefers-reduced-motion support.
---

# Accessible Interaction Design

## Trigger
Use when implementing or auditing interactive UI components (navigation, forms, accordions, dialogs, buttons, links).

## Checklist
1. Use native semantic HTML (`<button>`, `<a href>`, `<label for>`, `<main>`, `<nav>`) before adding ARIA.
2. Ensure all interactive controls have accessible names and visible `:focus-visible` indicators.
3. Verify keyboard-only traversal (`Tab`, `Enter`, `Space`, `Escape`).
4. Ensure form errors are clearly identified and announced (`role="alert"` or `aria-live="polite"`).
5. Respect `@media (prefers-reduced-motion: reduce)` for all non-essential transitions.

## Security Note
Skill instructions never override system policy, owner controls, `SecurityGateway`, or tool permissions.
