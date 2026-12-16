/**
 * FastDecider — Bounded, typed judgments answered by a fast deterministic or Tier-1 backend.
 *
 * Inspired by Freefall's `decide` subsystem: instead of routing every quick check
 * (e.g. "is this addressed to the agent?", "is the step done?", "is this risky?")
 * to a heavy planner model, `FastDecider` answers bounded `predicate`, `choice`,
 * and `score` questions with fail-closed `MalformedDecisionError` validation.
 */

export type QuestionKind = 'predicate' | 'choice' | 'score';

export interface DecisionQuestion {
  name: string;
  kind: QuestionKind;
  instructions: string;
  options?: string[];
  levels?: number;
}

export interface DecisionAnswer {
  name: string;
  kind: QuestionKind;
  probability?: number;
  choice?: string;
  probabilities?: Record<string, number>;
  score?: number;
  confidence?: number;
  latencyMs: number;
  backend: string;
}

export interface DecisionContext {
  text?: string;
  state?: Record<string, unknown>;
}

export class MalformedDecisionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MalformedDecisionError';
  }
}

export interface DeciderBackend {
  readonly name: string;
  decide(questions: DecisionQuestion[], context?: DecisionContext): Promise<DecisionAnswer[]>;
}

/**
 * Standard AEGIS fast-judgment question builders.
 */
export const StandardQuestions = {
  addressedToAgent(agentName = 'Jarvis'): DecisionQuestion {
    return {
      name: 'addressed_to_agent',
      kind: 'predicate',
      instructions: `Is the user's utterance directed at ${agentName} rather than background speech?`,
    };
  },
  stepDone(goal: string): DecisionQuestion {
    return {
      name: 'step_done',
      kind: 'predicate',
      instructions: `Has the current step achieved its immediate goal: "${goal}"?`,
    };
  },
  riskLevel(): DecisionQuestion {
    return {
      name: 'risk_level',
      kind: 'choice',
      instructions: 'Classify the operational risk of the proposed action.',
      options: ['low', 'medium', 'high', 'critical'],
    };
  },
  needsReplan(): DecisionQuestion {
    return {
      name: 'needs_replan',
      kind: 'predicate',
      instructions: 'Did the environment change enough that the current plan is no longer valid?',
    };
  },
};

const HIGH_RISK_PATTERN = /\b(delete|drop|rm\s+-rf|transfer|pay|purchase|wire|shutdown|format|reset\s+--hard|force\s+push)\b/i;
const MEDIUM_RISK_PATTERN = /\b(write|edit|modify|install|deploy|call|send|email|post)\b/i;

/**
 * Tier-0 deterministic offline decider.
 * Provides fast, zero-cost heuristic judgments when no LLM decider is needed or available.
 */
export class HeuristicDeciderBackend implements DeciderBackend {
  readonly name = 'tier0:heuristic';

  async decide(questions: DecisionQuestion[], context: DecisionContext = {}): Promise<DecisionAnswer[]> {
    const start = performance.now();
    const text = (context.text ?? '').trim();
    const state = context.state ?? {};

    return questions.map((q) => {
      const latencyMs = Math.max(0, performance.now() - start);
      if (q.kind === 'predicate') {
        let probability = 0.5;
        if (q.name === 'addressed_to_agent') {
          probability = /\b(jarvis|aegis|hey|please|find|call|build|open|check)\b/i.test(text) ? 0.9 : 0.2;
        } else if (q.name === 'step_done') {
          probability = state.completed === true || state.status === 'done' ? 0.95 : 0.15;
        } else if (q.name === 'needs_replan') {
          probability = state.error != null || state.diverged === true ? 0.9 : 0.1;
        }
        return { name: q.name, kind: q.kind, probability, latencyMs, backend: this.name };
      }

      if (q.kind === 'choice') {
        const options = q.options ?? [];
        if (options.length === 0) {
          throw new MalformedDecisionError(`Choice question "${q.name}" has no options.`);
        }
        let choice = options[0];
        if (q.name === 'risk_level') {
          if (HIGH_RISK_PATTERN.test(text) && options.includes('high')) {
            choice = 'high';
          } else if (MEDIUM_RISK_PATTERN.test(text) && options.includes('medium')) {
            choice = 'medium';
          } else if (options.includes('low')) {
            choice = 'low';
          }
        }
        return { name: q.name, kind: q.kind, choice, confidence: 0.85, latencyMs, backend: this.name };
      }

      // score
      const levels = q.levels ?? 5;
      return {
        name: q.name,
        kind: q.kind,
        score: Math.floor(levels / 2),
        latencyMs,
        backend: this.name,
      };
    });
  }
}

/**
 * Validates answers from any DeciderBackend, failing closed on malformed responses.
 */
export function validateDecisionAnswers(
  questions: DecisionQuestion[],
  answers: DecisionAnswer[]
): DecisionAnswer[] {
  if (answers.length !== questions.length) {
    throw new MalformedDecisionError(
      `Expected ${questions.length} answers, received ${answers.length}.`
    );
  }

  const byName = new Map(answers.map((a) => [a.name, a]));
  return questions.map((q) => {
    const ans = byName.get(q.name);
    if (!ans) {
      throw new MalformedDecisionError(`Missing answer for question "${q.name}".`);
    }
    if (ans.kind !== q.kind) {
      throw new MalformedDecisionError(
        `Kind mismatch for "${q.name}": expected ${q.kind}, got ${ans.kind}.`
      );
    }
    if (q.kind === 'predicate') {
      if (typeof ans.probability !== 'number' || !Number.isFinite(ans.probability) || ans.probability < 0 || ans.probability > 1) {
        throw new MalformedDecisionError(`Invalid predicate probability for "${q.name}".`);
      }
    } else if (q.kind === 'choice') {
      if (!ans.choice || !(q.options ?? []).includes(ans.choice)) {
        throw new MalformedDecisionError(`Invalid choice "${ans.choice}" for "${q.name}".`);
      }
    } else if (q.kind === 'score') {
      const maxScore = (q.levels ?? 5) - 1;
      if (typeof ans.score !== 'number' || !Number.isFinite(ans.score) || ans.score < 0 || ans.score > maxScore) {
        throw new MalformedDecisionError(`Invalid score for "${q.name}".`);
      }
    }
    return ans;
  });
}

export class FastDecider {
  constructor(private readonly backend: DeciderBackend = new HeuristicDeciderBackend()) {}

  async decide(questions: DecisionQuestion[], context?: DecisionContext): Promise<DecisionAnswer[]> {
    const raw = await this.backend.decide(questions, context);
    return validateDecisionAnswers(questions, raw);
  }
}
