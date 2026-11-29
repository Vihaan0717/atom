---
name: visual-ui-critic
description: Live DOM inspection, Accessibility-Tree-first checks, targeted screenshot visual self-critique, and batched layout repair for Developer (Agent 04) and Auditor (Agent 06).
---

# Live Visual UI Inspection & Multimodal Self-Critique

## Target Agents
- **04 Developer** (Builder), **06 Auditor** (Independent Reviewer)

## 1. Why Text-Only UI Generation Fails
Code compilers verify syntax, not visual hierarchy, spacing collisions, contrast, or responsive overflow. Pairing DOM state with Multimodal VLM screenshots (**SeeAct**, **BrowserGym**, **ScreenSpot**) turns UI generation into a closed feedback loop.

## 2. Token-Efficient Inspection Sequence
1. **DOM & Accessibility Tree First**: Inspect interactive roles (`button`, `textbox`, `alert`), computed text, and console/network errors in lightweight text before requesting pixels.
2. **Multi-Viewport Coverage**: Verify desktop (`1280x800`) and mobile (`390x844`) viewports with zero horizontal overflow.
3. **Cropped Component Captures**: When pixel inspection is needed, prefer cropped component bounding boxes over redundant full-page high-res dumps to conserve vision tokens.
4. **Single-Pass Batched Patching**: Aggregate layout, contrast, spacing, and state bugs from one inspection pass into a single fix batch instead of multi-turn ping-pong loops.

## 3. Interactive State Verification Checklist
- [ ] Navigation switches all views cleanly with `aria-current` updates.
- [ ] Forms reject invalid input with clear `role="alert"` messages and persist valid synthetic records across browser reload.
- [ ] Zero console errors and zero broken asset requests.
- [ ] Visual fallback when live browser automation is unavailable is reported honestly as `BLOCKED` or `NOT_TESTED`.
