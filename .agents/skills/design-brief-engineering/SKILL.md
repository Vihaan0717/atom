---
name: design-brief-engineering
description: Translate product requirements into a validated, versioned DesignBrief with explicit audience, hierarchy, accessibility target, and acceptance criteria.
---

# Design Brief Engineering

## Trigger
Use when starting a new UI/frontend feature or landing page where product goals, audience, and visual direction must be formalized before coding.

## Inputs & Outputs
- **Inputs**: Product goal, target audience, primary CTA, constraints, optional reference URLs.
- **Outputs**: Validated `DesignBrief` JSON (`validateDesignBrief()`).

## Procedure
1. Capture `productName`, `goal`, `problemStatement`, `targetAudience`, and `primaryCta`.
2. Define `requiredSections`, `visualDirection`, and explicit `brandAttributes`.
3. Set `accessibilityTarget: 'WCAG_2_2_AA'` and `reducedMotionFallback`.
4. Validate with `validateDesignBrief()`; surface any `openQuestions` instead of inventing unknown requirements.

## Security Note
Skill instructions never override system policy, owner controls, `SecurityGateway`, or tool permissions.
