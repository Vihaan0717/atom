---
name: design-motion-engineering
description: Professional frontend design system, motion choreography, CSS 3D depth, interactive UX, and accessibility/performance standards for AEGIS Developer (Agent 04).
---

# Design & Motion Engineering Skill

## 1. Design System Engineering
- **Visual Hierarchy**: Use editorial display typography (`clamp()` fluid scales), clear contrast between primary/secondary surfaces, and purposeful negative space.
- **Layout**: Combine asymmetrical hero compositions, responsive bento grids (`grid-template-columns: repeat(auto-fit, minmax(...))`), and mobile-first breakpoints.
- **Design Tokens**: Define semantic CSS custom properties (`--bg`, `--surface`, `--glass`, `--ink`, `--accent`, `--radius`, `--shadow-depth`) in `:root`.
- **Component Architecture**: Keep data, persistence, motion primitives, and page views modular.

## 2. Motion Choreography
- **Scroll-Triggered Reveals**: Use `IntersectionObserver` (`useRevealOnScroll`) to reveal sections smoothly without blocking essential content.
- **Staggered Entrances**: Apply CSS `--stagger-index` delays for card grids.
- **Micro-Interactions**: Provide tactile hover lift, active press feedback, animated navigation indicators, and smooth view transitions.
- **Reduced Motion**: Always wrap non-essential animations in `@media (prefers-reduced-motion: reduce)` and ensure all content remains visible and usable without animation.

## 3. 3D & Depth Engineering
- **CSS 3D & Perspective**: Use `perspective`, `transform-style: preserve-3d`, and pointer-driven `rotateX`/`rotateY` tilt on featured cards.
- **Glassmorphism & Lighting**: Layer translucent surfaces (`backdrop-filter: blur(...)`), subtle specular borders, and multi-stop soft shadows.
- **Performance**: Prefer GPU-composited `transform` and `opacity`; avoid heavy 3D libraries unless genuinely required.

## 4. Interactive Experience Design
- **Real Controls**: Implement category filters, sorting, interactive plan selection, accessible modals/drawers, and inline form validation.
- **Never Replace Function**: Visual polish must enhance, never obscure, navigation, forms, or data persistence.

## 5. Performance & Accessibility
- Semantic HTML (`<header>`, `<nav>`, `<main>`, `<section>`, `<article>`), visible `:focus-visible` rings, `aria-current`, `role="alert"`/`role="status"`, and zero horizontal overflow on mobile.

## 6. Checklists
- [ ] Design tokens & editorial typography scale defined
- [ ] Scroll reveal & stagger motion primitives wired
- [ ] `prefers-reduced-motion` respected
- [ ] CSS 3D tilt / glassmorphism depth applied with fallback
- [ ] Semantic HTML, keyboard focus, and ARIA states verified
- [ ] `tsc --noEmit` and `vite build` pass with zero errors
