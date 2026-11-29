export interface DesignBrief {
  version: string;
  taskId: string;
  productName: string;
  goal: string;
  problemStatement: string;
  targetAudience: string[];
  primaryCta: string;
  requiredSections: string[];
  visualDirection: string;
  brandAttributes: string[];
  referenceUrls: Array<{ url: string; notes: string }>;
  accessibilityTarget: 'WCAG_2_2_AA';
  motionPrinciples: string;
  reducedMotionFallback: string;
  acceptanceCriteria: string[];
  openQuestions: string[];
  createdAt: string;
}

export interface DesignBriefValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateDesignBrief(brief: DesignBrief): DesignBriefValidationResult {
  const errors: string[] = [];
  if (!brief.version?.trim()) errors.push('version is required.');
  if (!brief.productName?.trim()) errors.push('productName is required.');
  if (!brief.goal?.trim()) errors.push('goal is required.');
  if (!brief.primaryCta?.trim()) errors.push('primaryCta is required.');
  if (!Array.isArray(brief.targetAudience) || brief.targetAudience.length === 0) {
    errors.push('targetAudience must include at least one persona.');
  }
  if (!Array.isArray(brief.requiredSections) || brief.requiredSections.length === 0) {
    errors.push('requiredSections must include at least one section.');
  }
  if (!brief.reducedMotionFallback?.trim()) {
    errors.push('reducedMotionFallback is required.');
  }
  for (const ref of brief.referenceUrls ?? []) {
    try {
      const parsed = new URL(ref.url);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        errors.push(`Unsafe reference URL protocol: ${ref.url}`);
      }
    } catch {
      errors.push(`Invalid reference URL: ${ref.url}`);
    }
  }
  return { valid: errors.length === 0, errors };
}

export interface DtcgToken {
  $type: 'color' | 'dimension' | 'fontFamily' | 'fontWeight' | 'number' | 'duration' | 'cubicBezier';
  $value: string | number;
  $description?: string;
}

export interface DesignTokenSet {
  version: string;
  sourceTaskId: string;
  tokens: Record<string, DtcgToken>;
}

export interface ResolvedTokenResult {
  valid: boolean;
  resolved: Record<string, string | number>;
  errors: string[];
}

export function resolveDesignTokens(tokenSet: DesignTokenSet): ResolvedTokenResult {
  const resolved: Record<string, string | number> = {};
  const errors: string[] = [];

  function resolveKey(key: string, stack: Set<string>): string | number | null {
    if (key in resolved) return resolved[key];
    const entry = tokenSet.tokens[key];
    if (!entry) {
      errors.push(`Missing token reference: '${key}'`);
      return null;
    }
    if (typeof entry.$value === 'string' && entry.$value.startsWith('{') && entry.$value.endsWith('}')) {
      const refKey = entry.$value.slice(1, -1).trim();
      if (stack.has(refKey)) {
        errors.push(`Circular token reference detected: ${Array.from(stack).join(' -> ')} -> ${refKey}`);
        return null;
      }
      stack.add(key);
      const targetVal = resolveKey(refKey, stack);
      stack.delete(key);
      if (targetVal !== null) {
        resolved[key] = targetVal;
      }
      return targetVal;
    }
    resolved[key] = entry.$value;
    return entry.$value;
  }

  for (const key of Object.keys(tokenSet.tokens)) {
    resolveKey(key, new Set<string>());
  }

  return { valid: errors.length === 0, resolved, errors };
}

function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    throw new Error(`Invalid 6-digit hex color: '${hex}'`);
  }
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((v) => {
    const srgb = v / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Computes exact WCAG 2.2 relative-luminance contrast ratio between two 6-digit hex colors.
 */
export function calculateContrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(parseHexColor(fgHex));
  const l2 = relativeLuminance(parseHexColor(bgHex));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export function generateCssCustomProperties(resolved: Record<string, string | number>): string {
  const lines = Object.entries(resolved)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `  --${k.replace(/\./g, '-')}: ${v};`);
  return `:root {\n${lines.join('\n')}\n}`;
}

export async function computeDesignArtifactHash(payload: unknown): Promise<string> {
  const raw = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(raw);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
