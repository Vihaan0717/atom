/**
 * MemoryFirstRecall — Tier-0 exact/normalized memory recall + safe deterministic
 * arithmetic/accounting evaluator (no eval()).
 *
 * Ensures Atom recalls verified answers in <1ms and computes deterministic math
 * with 0% LLM hallucination before ever invoking a language model.
 */

export interface VerifiedMemoryEntry {
  normalizedQuery: string;
  answer: string;
  domain: string;
  confidence: number;
  verifiedAt: string;
}

export interface RecallResult {
  hit: boolean;
  source: 'memory' | 'deterministic_math' | 'none';
  answer?: string;
  confidence: number;
}

export function normalizeQuery(query: string): string {
  return query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s.+\-*/%()]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Safe recursive-descent arithmetic evaluator (+, -, *, /, %, parentheses).
 * Returns null if the input is not a valid arithmetic expression or divides by zero.
 */
export function evaluateSafeArithmetic(expr: string): number | null {
  const cleaned = expr.replace(/^(calculate|compute|what is|eval)\s+/i, '').trim();
  if (!cleaned || !/^[0-9+\-*/%().\s]+$/.test(cleaned)) {
    return null;
  }

  let pos = 0;
  const skipWs = () => {
    while (pos < cleaned.length && cleaned[pos] === ' ') pos++;
  };

  const parseExpr = (): number | null => {
    let left = parseTerm();
    if (left === null) return null;
    while (true) {
      skipWs();
      const op = cleaned[pos];
      if (op === '+' || op === '-') {
        pos++;
        const right = parseTerm();
        if (right === null) return null;
        left = op === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseTerm = (): number | null => {
    let left = parseFactor();
    if (left === null) return null;
    while (true) {
      skipWs();
      const op = cleaned[pos];
      if (op === '*' || op === '/' || op === '%') {
        pos++;
        const right = parseFactor();
        if (right === null) return null;
        if ((op === '/' || op === '%') && right === 0) return null;
        if (op === '*') left *= right;
        else if (op === '/') left /= right;
        else left %= right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseFactor = (): number | null => {
    skipWs();
    if (cleaned[pos] === '+') {
      pos++;
      return parseFactor();
    }
    if (cleaned[pos] === '-') {
      pos++;
      const val = parseFactor();
      return val === null ? null : -val;
    }
    if (cleaned[pos] === '(') {
      pos++;
      const val = parseExpr();
      skipWs();
      if (val === null || cleaned[pos] !== ')') return null;
      pos++;
      return val;
    }
    const start = pos;
    let dots = 0;
    while (pos < cleaned.length && ((cleaned[pos] >= '0' && cleaned[pos] <= '9') || cleaned[pos] === '.')) {
      if (cleaned[pos] === '.') dots++;
      if (dots > 1) return null;
      pos++;
    }
    if (pos === start) return null;
    const num = Number(cleaned.slice(start, pos));
    return Number.isFinite(num) ? num : null;
  };

  const result = parseExpr();
  skipWs();
  if (result === null || pos !== cleaned.length || !Number.isFinite(result)) {
    return null;
  }
  return Object.is(result, -0) ? 0 : result;
}

export class MemoryFirstRecall {
  private readonly store = new Map<string, VerifiedMemoryEntry>();

  remember(query: string, answer: string, domain = 'general', confidence = 1.0): void {
    const normalizedQuery = normalizeQuery(query);
    if (!normalizedQuery) return;
    this.store.set(normalizedQuery, {
      normalizedQuery,
      answer,
      domain,
      confidence: Math.max(0, Math.min(1, confidence)),
      verifiedAt: new Date().toISOString(),
    });
  }

  recall(query: string, minConfidence = 0.8): RecallResult {
    const normalized = normalizeQuery(query);
    const entry = this.store.get(normalized);
    if (entry && entry.confidence >= minConfidence) {
      return { hit: true, source: 'memory', answer: entry.answer, confidence: entry.confidence };
    }

    const mathResult = evaluateSafeArithmetic(query);
    if (mathResult !== null) {
      const formatted = Number.isInteger(mathResult) ? String(mathResult) : String(Number(mathResult.toFixed(6)));
      this.remember(query, formatted, 'science_stem', 1.0);
      return { hit: true, source: 'deterministic_math', answer: formatted, confidence: 1.0 };
    }

    return { hit: false, source: 'none', confidence: 0 };
  }

  get size(): number {
    return this.store.size;
  }
}
