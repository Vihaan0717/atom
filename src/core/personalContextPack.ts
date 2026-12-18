/**
 * PersonalContextPack — Mood/intent analysis, multilingual detection (en-IN/hi-IN/te-IN),
 * and benchmark-gated domain skill packs for cloud-first D1 persistence.
 */

export type MoodState = 'calm' | 'focused' | 'stressed' | 'tired' | 'motivated' | 'neutral';
export type SupportedLanguage = 'en-IN' | 'hi-IN' | 'te-IN';
export type DomainCategory =
  | 'wellbeing'
  | 'science_stem'
  | 'fullstack_uiux'
  | 'communication_grammar'
  | 'psychology_philosophy'
  | 'general';

export interface ConversationTurnAnalysis {
  mood: MoodState;
  language: SupportedLanguage;
  domain: DomainCategory;
  needsSupportiveCheckIn: boolean;
  compactSummary: string;
  disclaimer?: string;
}

export interface DomainSkillPack {
  id: DomainCategory;
  title: string;
  version: string;
  benchmarkScore: number;
  topics: string[];
}

export const INITIAL_DOMAIN_SKILL_PACKS: Record<Exclude<DomainCategory, 'general'>, DomainSkillPack> = {
  wellbeing: {
    id: 'wellbeing',
    title: 'Supportive Companion & Habit Monitor',
    version: '1.0.0',
    benchmarkScore: 0.8,
    topics: ['mood tracking', 'sleep/break reminders', 'stress check-ins'],
  },
  science_stem: {
    id: 'science_stem',
    title: 'Physics, Math, Biology, Chemistry & Data Analysis',
    version: '1.0.0',
    benchmarkScore: 0.82,
    topics: ['physics', 'mathematics', 'biology', 'chemistry', 'data analysis'],
  },
  fullstack_uiux: {
    id: 'fullstack_uiux',
    title: 'Full-Stack, Backend & UI/UX Engineering',
    version: '1.0.0',
    benchmarkScore: 0.85,
    topics: ['typescript', 'backend apis', 'd1/sqlite', 'ui/ux design'],
  },
  communication_grammar: {
    id: 'communication_grammar',
    title: 'Hindi, English & Telugu Communication & Grammar',
    version: '1.0.0',
    benchmarkScore: 0.81,
    topics: ['en-IN', 'hi-IN', 'te-IN', 'grammar', 'clarity'],
  },
  psychology_philosophy: {
    id: 'psychology_philosophy',
    title: 'Psychology & Philosophy',
    version: '1.0.0',
    benchmarkScore: 0.79,
    topics: ['cognitive habits', 'reflection', 'philosophy'],
  },
};

export function detectLanguage(text: string): SupportedLanguage {
  if (/[\u0C00-\u0C7F]/.test(text)) return 'te-IN';
  if (/[\u0900-\u097F]/.test(text)) return 'hi-IN';
  return 'en-IN';
}

export function detectMood(text: string): MoodState {
  const lower = text.toLowerCase();
  if (/\b(stressed|anxious|overwhelmed|panic|worried|sad)\b/.test(lower)) return 'stressed';
  if (/\b(tired|exhausted|sleepy|burnout|drained)\b/.test(lower)) return 'tired';
  if (/\b(excited|motivated|ready|lets go|let's go|pumped)\b/.test(lower)) return 'motivated';
  if (/\b(focus|focused|deep work|studying|building)\b/.test(lower)) return 'focused';
  if (/\b(calm|relaxed|peaceful|good|fine)\b/.test(lower)) return 'calm';
  return 'neutral';
}

export function detectDomain(text: string): DomainCategory {
  const lower = text.toLowerCase();
  if (/\b(physics|math|calculus|algebra|biology|chemistry|molecule|data|statistics)\b/.test(lower)) {
    return 'science_stem';
  }
  if (/\b(api|backend|frontend|react|typescript|database|ui|ux|css|sql)\b/.test(lower)) {
    return 'fullstack_uiux';
  }
  if (/\b(grammar|telugu|hindi|english|pronunciation|translate|communication)\b/.test(lower)) {
    return 'communication_grammar';
  }
  if (/\b(psychology|philosophy|mindset|stoic|habit|behavior)\b/.test(lower)) {
    return 'psychology_philosophy';
  }
  if (/\b(mood|health|stress|sleep|tired|mental|feeling)\b/.test(lower)) {
    return 'wellbeing';
  }
  return 'general';
}

export function analyzeConversationTurn(text: string): ConversationTurnAnalysis {
  const mood = detectMood(text);
  const language = detectLanguage(text);
  const domain = detectDomain(text);
  const needsSupportiveCheckIn = mood === 'stressed' || mood === 'tired';

  return {
    mood,
    language,
    domain,
    needsSupportiveCheckIn,
    compactSummary: `lang=${language} | mood=${mood} | domain=${domain}`,
    ...(needsSupportiveCheckIn
      ? {
          disclaimer:
            'Supportive check-in only: AEGIS is an AI assistant, not a licensed medical or mental health professional.',
        }
      : {}),
  };
}

/**
 * Benchmark-gated skill pack promotion: only accepts a new version if its
 * benchmark score improves by at least `minDelta` (default 0.02).
 */
export function promoteSkillPackIfImproved(
  current: DomainSkillPack,
  candidateVersion: string,
  candidateScore: number,
  minDelta = 0.02
): { promoted: boolean; pack: DomainSkillPack; reason: string } {
  if (!Number.isFinite(candidateScore) || candidateScore < 0 || candidateScore > 1) {
    return { promoted: false, pack: current, reason: 'Invalid benchmark score.' };
  }
  if (candidateScore < current.benchmarkScore + minDelta) {
    return {
      promoted: false,
      pack: current,
      reason: `Candidate score ${candidateScore} did not beat ${current.benchmarkScore} + ${minDelta}.`,
    };
  }
  return {
    promoted: true,
    pack: { ...current, version: candidateVersion, benchmarkScore: candidateScore },
    reason: `Promoted ${current.id} to ${candidateVersion} (${candidateScore}).`,
  };
}
