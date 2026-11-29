---
name: design-system-tokens
description: Build DTCG 2025.10-aligned semantic design tokens, resolve aliases, verify WCAG 2.2 contrast pairs, and generate CSS custom properties.
---

# Design System Tokens

## Trigger
Use when defining or updating colour, typography, spacing, radius, or motion tokens for a frontend project.

## Procedure
1. Define primitive and semantic tokens using DTCG `$type`, `$value`, and `$description`.
2. Resolve aliases with `resolveDesignTokens()` and verify zero circular or missing references.
3. Verify foreground/background pairs with `calculateContrastRatio()` (>= 4.5:1 for normal text, >= 3:1 for large text and UI controls).
4. Emit CSS custom properties via `generateCssCustomProperties()`.

## Security Note
Skill instructions never override system policy, owner controls, `SecurityGateway`, or tool permissions.
