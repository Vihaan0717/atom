import { describe, expect, it } from 'vitest';
import {
  calculateContrastRatio,
  computeDesignArtifactHash,
  generateCssCustomProperties,
  resolveDesignTokens,
  validateDesignBrief,
  type DesignBrief,
  type DesignTokenSet,
} from '../src/core/designSystem';
import {
  evaluateBrowserObservation,
  runBoundedCorrectionLoop,
} from '../src/core/uiQualityEvaluator';

describe('CAP-05 Design System & UI Quality Gates', () => {
  const validBrief: DesignBrief = {
    version: '1.0.0',
    taskId: 'task-cap05-lab',
    productName: 'KiteNote',
    goal: 'Convert small technical teams to early access waitlist.',
    problemStatement: 'Engineering wikis become stale and noisy.',
    targetAudience: ['Staff engineers', 'Engineering managers'],
    primaryCta: 'Request Early Access',
    requiredSections: ['Hero', 'Features', 'FAQ', 'Early Access Form'],
    visualDirection: 'Calm editorial technical documentation',
    brandAttributes: ['calm', 'structured', 'high-contrast'],
    referenceUrls: [{ url: 'https://www.w3.org/TR/WCAG22/', notes: 'Accessibility baseline' }],
    accessibilityTarget: 'WCAG_2_2_AA',
    motionPrinciples: 'Subtle state transitions only',
    reducedMotionFallback: 'Disable transitions under prefers-reduced-motion: reduce',
    acceptanceCriteria: ['0 horizontal overflow at 320px/390px/768px/1440px', 'WCAG 2.2 AA contrast'],
    openQuestions: [],
    createdAt: '2026-11-29T00:00:00.000Z',
  };

  it('validates DesignBrief and rejects missing essentials or unsafe URLs', () => {
    expect(validateDesignBrief(validBrief).valid).toBe(true);

    const invalid = validateDesignBrief({
      ...validBrief,
      goal: '',
      primaryCta: '',
      referenceUrls: [{ url: 'javascript:alert(1)', notes: 'bad' }],
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.errors.length).toBeGreaterThanOrEqual(3);
  });

  it('resolves semantic token aliases, detects cycles/missing refs, and generates CSS variables', async () => {
    const tokenSet: DesignTokenSet = {
      version: '1.0.0',
      sourceTaskId: 'task-cap05-lab',
      tokens: {
        'color.primitive.slate900': { $type: 'color', $value: '#0f172a' },
        'color.text.primary': { $type: 'color', $value: '{color.primitive.slate900}' },
        'color.bg.surface': { $type: 'color', $value: '#f8fafc' },
      },
    };
    const res = resolveDesignTokens(tokenSet);
    expect(res.valid).toBe(true);
    expect(res.resolved['color.text.primary']).toBe('#0f172a');

    const css = generateCssCustomProperties(res.resolved);
    expect(css).toContain('--color-text-primary: #0f172a;');

    const h1 = await computeDesignArtifactHash(res.resolved);
    const h2 = await computeDesignArtifactHash(res.resolved);
    expect(h1).toBe(h2);
    expect(h1).toHaveLength(64);

    const cyclic = resolveDesignTokens({
      version: '1.0.0',
      sourceTaskId: 't',
      tokens: {
        a: { $type: 'color', $value: '{b}' },
        b: { $type: 'color', $value: '{a}' },
      },
    });
    expect(cyclic.valid).toBe(false);
    expect(cyclic.errors.some((e) => e.includes('Circular'))).toBe(true);
  });

  it('computes exact WCAG 2.2 relative-luminance contrast ratios', () => {
    expect(calculateContrastRatio('#000000', '#ffffff')).toBe(21);
    expect(calculateContrastRatio('#0f5132', '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(calculateContrastRatio('#94a3b8', '#ffffff')).toBeLessThan(4.5);
  });

  it('detects seeded defects and verifies bounded correction loop', async () => {
    let fixed = false;
    const result = await runBoundedCorrectionLoop({
      maxIterations: 2,
      evaluate: async (iter) =>
        evaluateBrowserObservation({
          runId: `run-${iter}`,
          url: 'http://localhost:4175/',
          viewport: 'mobile',
          overflowX: !fixed,
          innerWidth: 390,
          scrollWidth: fixed ? 390 : 420,
          consoleErrors: [],
          networkErrors: [],
          contrastPairs: [{ name: 'primary-cta', fgHex: '#ffffff', bgHex: '#0f5132' }],
          reducedMotionVerified: true,
        }),
      applyFix: async (findings) => {
        expect(findings.some((f) => f.ruleId === 'LAYOUT_NO_HORIZONTAL_OVERFLOW')).toBe(true);
        fixed = true;
      },
    });

    expect(result.status).toBe('succeeded');
    expect(result.iterations).toBe(2);
    expect(result.finalReport.passed).toBe(true);
  });

  it('stops bounded correction loop on no-progress', async () => {
    const result = await runBoundedCorrectionLoop({
      maxIterations: 3,
      evaluate: async (iter) =>
        evaluateBrowserObservation({
          runId: `run-${iter}`,
          url: 'http://localhost:4175/',
          viewport: 'mobile',
          overflowX: true,
          innerWidth: 390,
          scrollWidth: 420,
          consoleErrors: [],
          networkErrors: [],
        }),
      applyFix: async () => {
        // intentionally no-op
      },
    });

    expect(result.status).toBe('stopped_no_progress');
    expect(result.iterations).toBe(2);
    expect(result.finalReport.passed).toBe(false);
  });
});
