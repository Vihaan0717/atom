/**
 * AEGIS DEPT-02.1 — Design Token Registry, Component Registry & React Site Generator Tests
 */
import { describe, expect, it } from 'vitest';
import { DesignTokenRegistry } from '../src/core/designTokenRegistry';
import { ComponentRegistry } from '../src/core/componentRegistry';
import { generateReactSiteProject, renderCreativeSiteHtml, type CreativeSiteSpec } from '../src/core/creativeSiteGenerator';

describe('DEPT-02.1: DesignTokenRegistry', () => {
  it('resolves semantic aliases and generates deterministic CSS variables', () => {
    const tokenSet = DesignTokenRegistry.getThemeTokens('dark-glass');
    expect(tokenSet.tokens['semantic.heroBg']).toBe('rgba(255, 255, 255, 0.06)');
    const css = DesignTokenRegistry.toCssVariables(tokenSet);
    expect(css).toContain('--color-bg: #0b0f19;');
    expect(css).toContain('--semantic-heroBg:');
  });

  it('detects circular token alias references', () => {
    expect(() =>
      DesignTokenRegistry.resolveAliases({
        a: '{b}',
        b: '{a}',
      })
    ).toThrow(/CIRCULAR_TOKEN_ALIAS/);
  });
});

describe('DEPT-02.1: ComponentRegistry & Governance', () => {
  it('lists approved components and blocks unapproved candidates from approved list', () => {
    const reg = new ComponentRegistry();
    expect(reg.listApproved().some((c) => c.id === 'BentoGrid')).toBe(true);

    const candidate = reg.registerCandidate({
      id: 'Experimental3D',
      name: 'Experimental3D',
      category: 'glass',
      description: 'Unapproved candidate',
      a11yRequirements: [],
      compatibleThemes: ['dark-glass'],
      version: '0.1.0',
      integrityHash: 'sha256-exp',
    });
    expect(candidate.approved).toBe(false);
    expect(reg.listApproved().some((c) => c.id === 'Experimental3D')).toBe(false);
  });
});

describe('DEPT-02.1: Multi-Component React + Vite Generation', () => {
  it('generates a complete React + Vite project while preserving single-file HTML mode', () => {
    const spec: CreativeSiteSpec = {
      project: 'Deccan Studio',
      tagline: 'Modern Indian Architecture',
      theme: 'clean-light',
      layout: 'bento-grid',
      ctaLabel: 'View Work',
      items: [{ title: 'Courtyard House', description: 'Passive cooling', priceOrTag: '2026' }],
      contactLocation: 'Hyderabad',
    };

    const files = generateReactSiteProject(spec);
    expect(files['package.json']).toContain('"vite"');
    expect(files['src/tokens.css']).toContain('--color-bg: #f8fafc;');
    expect(files['src/App.tsx']).toContain('BentoGrid');
    expect(files['src/App.tsx']).toContain('EditorialHero');
    expect(files['src/main.tsx']).toContain('createRoot');

    // Backward-compatible single-file HTML mode
    expect(renderCreativeSiteHtml(spec)).toContain('<!DOCTYPE html>');
  });
});
