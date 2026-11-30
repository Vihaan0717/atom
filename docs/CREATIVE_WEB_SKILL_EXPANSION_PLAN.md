# AEGIS — Creative Web Engineering Department
## Skill Catalog Expansion & Motion Taxonomy Plan

### 1. Architectural Principles for Skills

Skills in AEGIS are **executable knowledge packages**, not merely long system prompts:
1. **Compact Primary Contract**: `SKILL.md` contains strict activation rules, input schemas, workflow steps, and acceptance criteria.
2. **Progressive Disclosure**: Detailed references, code recipes, and token values live in `references/` or `examples/`, loaded only when required by the task.
3. **Deterministic Tool Pairings**: Skills bundle or reference deterministic scripts (e.g. stylelint, axe-core, contrast validators) rather than relying exclusively on LLM generation.
4. **Safety & Governance**: Every skill is cryptographically hashed with SHA-256 package manifests and cannot be injected into agent contexts without explicit owner approval via `JarvisSkillRouter`.

---

### 2. Creative Web Skill Catalog

#### 2.1 Core Frontend Foundations
- **`react-component-composition`**:
  - Focus: Modern React 19 functional patterns, compound components, typed render props, error boundaries, headless UI primitives, and clean separation of concerns.
  - Acceptance: Clean TypeScript types, zero unnecessary re-renders, strict prop-types or Zod validation.
- **`modern-css-grid-layout`**:
  - Focus: Two-dimensional CSS Grid layouts, auto-fill/auto-fit responsive matrices, container queries (`@container`), fluid clamp typography (`clamp(1rem, 2vw + 1rem, 3rem)`), and zero horizontal overflow.
  - Acceptance: Fluid resizing from 320px mobile to 2560px ultra-wide without media-query explosion.

#### 2.2 Visual Style & Surface Archetypes
- **`glassmorphism-surface-design`**:
  - Focus: Multi-layered frosted glass interfaces, `backdrop-filter: blur()`, translucent RGBA/HSLA borders, subtle specular highlights, background noise/grain overlay.
  - Invariant: Mandatory APCA / WCAG 2.2 contrast compliance. If background luminosity compromises legibility, fallback to semi-opaque solid tinting automatically.
- **`bento-grid-composition`**:
  - Focus: Apple-style modular visual grids with variable cell spans (1x1, 2x1, 2x2, 3x2), subtle micro-borders, integrated iconography, and cohesive visual hierarchy.
  - Acceptance: Keyboard navigable cell elements; responsive collapse into a single column at <=640px viewport.
- **`neo-brutalist-interface`**:
  - Focus: High-contrast borders (2-4px solid black), bold primary color blocking, hard offset box-shadows (`box-shadow: 4px 4px 0px #000`), assertive typography, and raw UI honesty.

#### 2.3 Motion & Animation Taxonomy
The motion framework enforces the principle: **"Choose the simplest suitable tool; never animate layout-triggering properties."**

| Animation Class | Recommended Tool | Use Cases & Constraints |
|---|---|---|
| **Micro-Interactions** | CSS Transitions & `@keyframes` | Button hover/active states, toggle switches, spinner pulses, border color shifts. Bounded GPU transforms only (`transform`, `opacity`). |
| **Component Transitions** | `Motion for React` (formerly Framer Motion) | Modal entry/exit (`AnimatePresence`), layout animations (`layoutId`), shared card expansions, drag/swipe gestures. |
| **Scroll Choreography** | GSAP 3 + `ScrollTrigger` | Pinned hero storytelling, multi-stage narrative triggers, scrubbed timeline sequences. Strict prohibition on scroll hijacking. |
| **3D & WebGL Viewports** | `Three.js` / `@react-three/fiber` | Interactive 3D product visualizers, ambient particle meshes, camera orbits, GLTF model inspection with lighting and shadow buffers. Must supply a static 2D poster fallback. |

#### 2.4 Accessibility & Performance Invariants
1. **Reduced Motion**: Every animated component must wrap transitions in `@media (prefers-reduced-motion: reduce)` or `useReducedMotion()`. When active, animations collapse to instantaneous zero-duration opacity changes.
2. **GPU Optimization**: Animating `width`, `height`, `margin`, `padding`, or `top/left` is flagged as an error. Only `transform` (3D translates/scales) and `opacity` are permitted during continuous frame updates.
3. **Resource Cleanup**: All Three.js geometries, textures, materials, and GSAP timeline listeners must implement explicit teardown in `useEffect` cleanup routines to prevent memory leaks.
