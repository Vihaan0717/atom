import React, { useEffect, useRef, useState } from 'react';

export type MotionPreset = 'restrained' | 'editorial' | 'saas' | 'expressive';

export const MotionReveal: React.FC<{ children: React.ReactNode; delayMs?: number }> = ({ children, delayMs = 0 }) => {
  const [visible, setVisible] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { threshold: 0.1 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={{
        opacity: visible ? 1 : 0,
        transform: visible ? 'translateY(0)' : 'translateY(12px)',
        transition: `opacity var(--motion-duration-normal, 320ms) var(--motion-easing-standard, ease) ${delayMs}ms, transform var(--motion-duration-normal, 320ms) var(--motion-easing-standard, ease) ${delayMs}ms`,
      }}
    >
      {children}
    </div>
  );
};

export const ScrollProgress: React.FC = () => {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const onScroll = () => {
      const doc = document.documentElement;
      const total = doc.scrollHeight - window.innerHeight;
      setProgress(total > 0 ? Math.min(100, Math.round((window.scrollY / total) * 100)) : 0);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div
      role="progressbar"
      aria-valuenow={progress}
      aria-valuemin={0}
      aria-valuemax={100}
      style={{ position: 'fixed', top: 0, left: 0, height: '3px', width: `${progress}%`, background: 'var(--color-accent)', zIndex: 50 }}
    />
  );
};

export const AnimatedAccordion: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ borderBottom: '1px solid var(--color-border)', padding: '0.75rem 0' }}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        style={{ background: 'none', border: 'none', color: 'inherit', fontWeight: 600, cursor: 'pointer', width: '100%', textAlign: 'left' }}
      >
        {title}
      </button>
      {open && <div style={{ paddingTop: '0.5rem' }}>{children}</div>}
    </div>
  );
};
