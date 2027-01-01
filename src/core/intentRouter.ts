import type { AgentId } from './types';

export interface IntentRoutingContext {
  previousAgent?: AgentId;
  previousObjective?: string;
}

export interface IntentRouteResult {
  targetAgent: AgentId;
  requiresCommander: boolean;
  needsClarification: boolean;
  clarificationQuestion?: string;
  confidence: number;
  rationale: string;
  operationType:
    | 'coding'
    | 'research'
    | 'analysis'
    | 'audit'
    | 'automation'
    | 'memory'
    | 'document'
    | 'executive'
    | 'multi_agent';
}

const DOMAIN_RULES: Array<{
  agent: AgentId;
  operationType: IntentRouteResult['operationType'];
  keywords: RegExp;
  rationale: string;
}> = [
  {
    agent: 'auditor',
    operationType: 'audit',
    keywords: /\b(audit|security|vulnerability|verify|review|compliance|risk|penetration|threat|audit cheyyi|check cheyyi)\b/i,
    rationale: 'Security, verification, or risk audit request routed to Auditor.',
  },
  {
    agent: 'developer',
    operationType: 'coding',
    keywords: /\b(code|typescript|javascript|python|bug|fix|refactor|api|worker|database|sql|test|build|deploy|git|endpoint|code cheyyi|fix cheyyi)\b/i,
    rationale: 'Software engineering or debugging request routed to Developer.',
  },
  {
    agent: 'research',
    operationType: 'research',
    keywords: /\b(research|paper|study|evidence|literature|biology|medical|clinical|dna|protein|molecular|physics|chemistry|search|citation|research cheyyi)\b/i,
    rationale: 'Scientific, medical, or literature research request routed to Research.',
  },
  {
    agent: 'analyst',
    operationType: 'analysis',
    keywords: /\b(analyze|analysis|data|metrics|finance|stock|budget|forecast|statistics|chart|trend|compare|analyze cheyyi)\b/i,
    rationale: 'Data, financial, or quantitative analysis request routed to Analyst.',
  },
  {
    agent: 'automation',
    operationType: 'automation',
    keywords: /\b(automate|schedule|cron|workflow|pipeline|webhook|trigger|sync|monitor|alert)\b/i,
    rationale: 'Automation or operational workflow request routed to Automation.',
  },
  {
    agent: 'memory',
    operationType: 'memory',
    keywords: /\b(remember|recall|memory|forgot|history|past conversation|what did i say|save this|memory lo pettu|gurthu)\b/i,
    rationale: 'Memory retrieval or persistence request routed to Memory.',
  },
  {
    agent: 'document',
    operationType: 'document',
    keywords: /\b(write|draft|document|report|email|letter|summary|presentation|slide|translate|rayi|draft cheyyi)\b/i,
    rationale: 'Document or creative drafting request routed to Document.',
  },
];

const FOLLOW_UP_PATTERN = /\b(it|that|this|same|also|continue|next|adi|idi|adhe|malli)\b/i;
const AMBIGUOUS_PATTERN = /^(help|do it|check|fix|handle|please|cheyyi|chudu)\b[\s!?.]*$/i;

/**
 * Deterministic-first intent router for the 9 permanent AEGIS logical agents.
 * Routing never authorizes tools or external actions.
 */
export function routeIntent(input: string, context?: IntentRoutingContext): IntentRouteResult {
  const trimmed = input.trim();
  if (!trimmed || AMBIGUOUS_PATTERN.test(trimmed)) {
    if (context?.previousAgent && trimmed && FOLLOW_UP_PATTERN.test(trimmed)) {
      return {
        targetAgent: context.previousAgent,
        requiresCommander: false,
        needsClarification: false,
        confidence: 0.8,
        rationale: `Follow-up routed to previous agent (${context.previousAgent}).`,
        operationType: 'executive',
      };
    }
    return {
      targetAgent: 'jarvis',
      requiresCommander: false,
      needsClarification: true,
      clarificationQuestion: 'Could you clarify what you want me to do or which task you are referring to?',
      confidence: 0.4,
      rationale: 'Ambiguous or empty request; asking for clarification via JARVIS.',
      operationType: 'executive',
    };
  }

  const matches = DOMAIN_RULES.filter((rule) => rule.keywords.test(trimmed));

  if (matches.length >= 2) {
    return {
      targetAgent: 'commander',
      requiresCommander: true,
      needsClarification: false,
      confidence: 0.85,
      rationale: `Multi-domain request (${matches.map((m) => m.agent).join(', ')}) escalated to Commander.`,
      operationType: 'multi_agent',
    };
  }

  if (matches.length === 1) {
    const match = matches[0]!;
    return {
      targetAgent: match.agent,
      requiresCommander: false,
      needsClarification: false,
      confidence: 0.9,
      rationale: match.rationale,
      operationType: match.operationType,
    };
  }

  if (context?.previousAgent && FOLLOW_UP_PATTERN.test(trimmed)) {
    return {
      targetAgent: context.previousAgent,
      requiresCommander: false,
      needsClarification: false,
      confidence: 0.8,
      rationale: `Conversational follow-up routed to ${context.previousAgent}.`,
      operationType: 'executive',
    };
  }

  return {
    targetAgent: 'jarvis',
    requiresCommander: false,
    needsClarification: false,
    confidence: 0.75,
    rationale: 'General executive or conversational request handled by JARVIS.',
    operationType: 'executive',
  };
}
