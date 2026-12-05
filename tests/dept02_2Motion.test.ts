/**
 * AEGIS DEPT-02.2 — Motion Tokens, Motion Primitives & Multi-Site Generation Tests
 */
import { describe, expect, it } from 'vitest';
import { DesignTokenRegistry } from '../src/core/designTokenRegistry';
import { generateReactSiteProject, type CreativeSiteSpec } from '../src/core/creativeSiteGenerator';

describe('DEPT-02.2: Motion Tokens & Intelligent Motion Selection', () => {
  it('exposes duration, easing, and stagger motion tokens as CSS variables', () => {
    const tokenSet = DesignTokenRegistry.getThemeTokens('dark-glass');
    expect(tokenSet.tokens['motion.duration.fast']).toBe('180ms');
    expect(tokenSet.tokens['motion.duration.normal']).toBe('320ms');
    expect(tokenSet.tokens['motion.stagger.default']).toBe('80ms');

    const css = DesignTokenRegistry.toCssVariables(tokenSet);
    expect(css).toContain('--motion-duration-normal: 320ms;');
    expect(css).toContain('--motion-easing-standard:');
  });

  it('generates 3 representative React projects (SaaS, Editorial, Corporate) with reduced-motion support', () => {
    const specs: CreativeSiteSpec[] = [
      {
        project: 'PulseFlow SaaS',
        tagline: 'Automated Cloud Observability',
        theme: 'dark-glass',
        layout: 'bento-grid',
        motionPreset: 'saas',
        ctaLabel: 'Start Free Trial',
        items: [{ title: 'Live Traces', description: 'Sub-millisecond telemetry', priceOrTag: 'Pro' }],
        contactLocation: 'Bengaluru',
      },
      {
        project: 'Kaveri Editorial',
        tagline: 'Indian Design & Craft Journal',
        theme: 'warm-editorial',
        layout: 'stacked-cards',
        motionPreset: 'editorial',
        ctaLabel: 'Read Issue 12',
        items: [{ title: 'Handloom Futures', description: 'Essay on textile craft', priceOrTag: 'Essay' }],
        contactLocation: 'Hyderabad',
      },
      {
        project: 'Deccan FinCorp',
        tagline: 'Institutional Treasury Advisory',
        theme: 'clean-light',
        layout: 'bento-grid',
        motionPreset: 'restrained',
        ctaLabel: 'Contact Advisory',
        items: [{ title: 'Risk Governance', description: 'ISO-aligned controls', priceOrTag: 'Enterprise' }],
        contactLocation: 'Mumbai',
      },
    ];

    for (const spec of specs) {
      const files = generateReactSiteProject(spec);
      expect(files['src/tokens.css']).toContain('prefers-reduced-motion: reduce');
      expect(files['src/tokens.css']).toContain('--motion-duration-normal');
      expect(files['src/App.tsx']).toContain(spec.project);
    }
  });
});
