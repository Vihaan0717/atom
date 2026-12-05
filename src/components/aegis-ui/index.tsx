import React from 'react';

export const Container: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ maxWidth: 'var(--container-max, 1120px)', margin: '0 auto', padding: '0 1.25rem' }}>{children}</div>
);

export const Section: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <section aria-label={label} style={{ padding: '2rem 0' }}>{children}</section>
);

export const BentoGrid: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1.25rem' }}>{children}</div>
);

export const BentoCard: React.FC<{ title: string; description: string; tag?: string }> = ({ title, description, tag }) => (
  <article style={{ padding: '1.5rem', borderRadius: 'var(--radius-lg, 1rem)', background: 'var(--color-surface)', border: '1px solid var(--color-border)', backdropFilter: 'blur(var(--glass-blur, 12px))' }}>
    <h3>{title}</h3>
    <p>{description}</p>
    {tag && <span style={{ color: 'var(--color-accent)', fontWeight: 600 }}>{tag}</span>}
  </article>
);

export const GlassPanel: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ padding: '2.5rem', borderRadius: 'var(--radius-lg, 1.25rem)', background: 'var(--color-surface)', border: '1px solid var(--color-border)', backdropFilter: 'blur(var(--glass-blur, 12px))' }}>{children}</div>
);

export const EditorialHero: React.FC<{ title: string; tagline: string; ctaLabel: string }> = ({ title, tagline, ctaLabel }) => (
  <header>
    <GlassPanel>
      <h1>{title}</h1>
      <p>{tagline}</p>
      <a href="#main-content" style={{ display: 'inline-block', marginTop: '1rem', padding: '0.75rem 1.5rem', borderRadius: '0.65rem', background: 'var(--color-accent)', color: '#0b0f19', fontWeight: 700, textDecoration: 'none' }}>{ctaLabel}</a>
    </GlassPanel>
  </header>
);

export const Footer: React.FC<{ project: string; location: string }> = ({ project, location }) => (
  <footer style={{ padding: '2rem 0', opacity: 0.85 }}>
    <p>{project} &middot; {location}</p>
  </footer>
);
