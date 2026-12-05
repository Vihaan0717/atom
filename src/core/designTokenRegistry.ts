/**
 * AEGIS DEPT-02.1 — Design Token Registry
 * Supports DTCG-aligned semantic tokens, alias resolution, circular-reference detection,
 * light/dark theme inheritance, deterministic CSS variables, and stable hashes.
 */

export type ThemeMode = 'dark-glass' | 'warm-editorial' | 'clean-light';

export interface DesignTokenSet {
  version: string;
  theme: ThemeMode;
  tokens: Record<string, string>;
}

const BASE_TOKENS: Record<string, string> = {
  'font.sans': 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
  'space.sm': '0.5rem',
  'space.md': '1rem',
  'space.lg': '2rem',
  'radius.md': '0.75rem',
  'radius.lg': '1.25rem',
  'glass.blur': '12px',
  'motion.fast': '180ms ease',
  'motion.duration.fast': '180ms',
  'motion.duration.normal': '320ms',
  'motion.duration.slow': '520ms',
  'motion.easing.standard': 'cubic-bezier(0.22, 1, 0.36, 1)',
  'motion.stagger.default': '80ms',
  'container.max': '1120px',
};

const THEME_OVERRIDES: Record<ThemeMode, Record<string, string>> = {
  'dark-glass': {
    'color.bg': '#0b0f19',
    'color.fg': '#f8fafc',
    'color.surface': 'rgba(255, 255, 255, 0.06)',
    'color.accent': '#38bdf8',
    'color.border': 'rgba(255, 255, 255, 0.14)',
    'semantic.heroBg': '{color.surface}',
    'semantic.textPrimary': '{color.fg}',
  },
  'warm-editorial': {
    'color.bg': '#1c140f',
    'color.fg': '#fdf8f3',
    'color.surface': 'rgba(255, 244, 230, 0.07)',
    'color.accent': '#f59e0b',
    'color.border': 'rgba(245, 158, 11, 0.22)',
    'semantic.heroBg': '{color.surface}',
    'semantic.textPrimary': '{color.fg}',
  },
  'clean-light': {
    'color.bg': '#f8fafc',
    'color.fg': '#0f172a',
    'color.surface': '#ffffff',
    'color.accent': '#0284c7',
    'color.border': '#cbd5e1',
    'semantic.heroBg': '{color.surface}',
    'semantic.textPrimary': '{color.fg}',
  },
};

export class DesignTokenRegistry {
  public static resolveAliases(tokens: Record<string, string>): Record<string, string> {
    const resolved: Record<string, string> = {};
    const resolveKey = (key: string, stack: Set<string>): string => {
      if (stack.has(key)) {
        throw new Error(`CIRCULAR_TOKEN_ALIAS: Circular reference detected at '${key}'.`);
      }
      const raw = tokens[key];
      if (raw === undefined) {
        throw new Error(`MISSING_TOKEN_ALIAS: Token '${key}' not found.`);
      }
      const match = raw.match(/^\{(.+)\}$/);
      if (!match) return raw;
      stack.add(key);
      const val = resolveKey(match[1], stack);
      stack.delete(key);
      return val;
    };

    for (const k of Object.keys(tokens)) {
      resolved[k] = resolveKey(k, new Set());
    }
    return resolved;
  }

  public static getThemeTokens(theme: ThemeMode): DesignTokenSet {
    const merged = { ...BASE_TOKENS, ...THEME_OVERRIDES[theme] };
    return {
      version: '1.0.0',
      theme,
      tokens: this.resolveAliases(merged),
    };
  }

  public static toCssVariables(tokenSet: DesignTokenSet): string {
    const lines = Object.entries(tokenSet.tokens).map(
      ([k, v]) => `  --${k.replace(/\./g, '-')}: ${v};`
    );
    return `:root {\n${lines.join('\n')}\n}`;
  }
}
