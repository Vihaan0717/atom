/**
 * AEGIS DEPT-02.1 — Governed React Component Registry
 */
import type { ThemeMode } from './designTokenRegistry';

export type ComponentCategory = 'layout' | 'glass' | 'editorial' | 'core';

export interface ComponentMetadata {
  id: string;
  name: string;
  category: ComponentCategory;
  description: string;
  a11yRequirements: string[];
  compatibleThemes: ThemeMode[];
  version: string;
  integrityHash: string;
  approved: boolean;
}

const APPROVED_COMPONENTS: ComponentMetadata[] = [
  { id: 'Container', name: 'Container', category: 'layout', description: 'Centered max-width layout container', a11yRequirements: ['Preserves reading order'], compatibleThemes: ['dark-glass', 'warm-editorial', 'clean-light'], version: '1.0.0', integrityHash: 'sha256-container-v1', approved: true },
  { id: 'Section', name: 'Section', category: 'layout', description: 'Semantic page section', a11yRequirements: ['aria-label or heading'], compatibleThemes: ['dark-glass', 'warm-editorial', 'clean-light'], version: '1.0.0', integrityHash: 'sha256-section-v1', approved: true },
  { id: 'BentoGrid', name: 'BentoGrid', category: 'layout', description: 'Responsive CSS grid for bento cards', a11yRequirements: ['No horizontal overflow'], compatibleThemes: ['dark-glass', 'warm-editorial', 'clean-light'], version: '1.0.0', integrityHash: 'sha256-bentogrid-v1', approved: true },
  { id: 'BentoCard', name: 'BentoCard', category: 'layout', description: 'Individual bento grid card', a11yRequirements: ['Semantic article'], compatibleThemes: ['dark-glass', 'warm-editorial', 'clean-light'], version: '1.0.0', integrityHash: 'sha256-bentocard-v1', approved: true },
  { id: 'GlassPanel', name: 'GlassPanel', category: 'glass', description: 'Frosted glass surface container', a11yRequirements: ['WCAG AA contrast'], compatibleThemes: ['dark-glass', 'warm-editorial'], version: '1.0.0', integrityHash: 'sha256-glasspanel-v1', approved: true },
  { id: 'GlassCard', name: 'GlassCard', category: 'glass', description: 'Interactive glass card', a11yRequirements: ['Focus-visible ring'], compatibleThemes: ['dark-glass', 'warm-editorial'], version: '1.0.0', integrityHash: 'sha256-glasscard-v1', approved: true },
  { id: 'EditorialHero', name: 'EditorialHero', category: 'editorial', description: 'Hero banner with H1, tagline, and CTA', a11yRequirements: ['Single H1'], compatibleThemes: ['dark-glass', 'warm-editorial', 'clean-light'], version: '1.0.0', integrityHash: 'sha256-hero-v1', approved: true },
  { id: 'Footer', name: 'Footer', category: 'editorial', description: 'Semantic page footer', a11yRequirements: ['footer landmark'], compatibleThemes: ['dark-glass', 'warm-editorial', 'clean-light'], version: '1.0.0', integrityHash: 'sha256-footer-v1', approved: true },
  { id: 'Button', name: 'Button', category: 'core', description: 'Accessible button control', a11yRequirements: ['Keyboard focusable'], compatibleThemes: ['dark-glass', 'warm-editorial', 'clean-light'], version: '1.0.0', integrityHash: 'sha256-button-v1', approved: true },
];

export class ComponentRegistry {
  private items = new Map<string, ComponentMetadata>();

  constructor() {
    for (const c of APPROVED_COMPONENTS) this.items.set(c.id, c);
  }

  public listApproved(): ComponentMetadata[] {
    return Array.from(this.items.values()).filter((c) => c.approved);
  }

  public get(id: string): ComponentMetadata | undefined {
    return this.items.get(id);
  }

  public registerCandidate(meta: Omit<ComponentMetadata, 'approved'>): ComponentMetadata {
    const candidate: ComponentMetadata = { ...meta, approved: false };
    this.items.set(candidate.id, candidate);
    return candidate;
  }
}
