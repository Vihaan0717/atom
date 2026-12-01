/**
 * AEGIS Adaptive Core A2.2 — Resource-Efficient Creative Execution Tests
 * Deterministic CI suite (no live 90s LLM calls).
 */
import { describe, expect, it } from 'vitest';
import {
  CREATIVE_SITE_SPEC_SCHEMA,
  renderCreativeSiteHtml,
  type CreativeSiteSpec,
} from '../src/core/creativeSiteGenerator';

describe('Milestone A2.2: Deterministic Slot-Based Creative Site Generator', () => {
  it('renders a complete, accessible HTML5/CSS3 site from a compact CreativeSiteSpec', () => {
    const spec: CreativeSiteSpec = {
      project: 'Kaveri Roasters',
      tagline: 'Single-origin Indian filter & specialty espresso in Hyderabad.',
      theme: 'warm-editorial',
      layout: 'bento-grid',
      ctaLabel: 'Explore Menu',
      items: [
        { title: 'Chikmagalur Pour Over', description: 'Washed Arabica with cocoa notes.', priceOrTag: '₹220' },
        { title: 'Malabar Cold Brew', description: '18-hour slow steep.', priceOrTag: '₹240' },
        { title: 'JaggeryCortado', description: 'Double ristretto with palm jaggery.', priceOrTag: '₹210' },
      ],
      contactLocation: 'Jubilee Hills, Hyderabad',
    };

    const html = renderCreativeSiteHtml(spec);

    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('name="viewport"');
    expect(html).toContain(':root {');
    expect(html).toContain('--bg:');
    expect(html).toContain('--accent:');
    expect(html).toContain('<main id="menu">');
    expect(html).toContain(':focus-visible');
    expect(html).toContain('prefers-reduced-motion: reduce');
    expect(html).toContain('Kaveri Roasters');
    expect(html).toContain('Chikmagalur Pour Over');
  });

  it('escapes HTML special characters in user-supplied slots to prevent XSS', () => {
    const spec: CreativeSiteSpec = {
      project: '<script>alert(1)</script>',
      tagline: 'Safe tagline',
      theme: 'dark-glass',
      layout: 'stacked-cards',
      ctaLabel: 'Go',
      items: [{ title: 'Item <b>1</b>', description: 'Desc' }],
      contactLocation: 'Hyderabad',
    };

    const html = renderCreativeSiteHtml(spec);
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('exposes a valid JSON schema for Tier 1 SLM structured output', () => {
    expect(CREATIVE_SITE_SPEC_SCHEMA.type).toBe('object');
    expect(Array.isArray(CREATIVE_SITE_SPEC_SCHEMA.required)).toBe(true);
    expect(CREATIVE_SITE_SPEC_SCHEMA.required).toContain('project');
    expect(CREATIVE_SITE_SPEC_SCHEMA.required).toContain('items');
  });
});
