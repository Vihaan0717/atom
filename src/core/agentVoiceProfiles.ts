import type { AgentId } from './types';
import type { SupportedVoiceLanguage } from './voiceIntentRouter';

export type VoiceGender = 'male' | 'female' | 'neutral';

export type VoiceTone =
  | 'calm-authoritative'
  | 'decisive-strategic'
  | 'curious-analytical'
  | 'pragmatic-focused'
  | 'warm-insightful'
  | 'skeptical-precise'
  | 'brisk-reliable'
  | 'reflective-gentle'
  | 'expressive-articulate'
  | 'persuasive-energetic';

export const VERIFIED_BULBUL_V4_SPEAKERS = [
  'simran_en_customer',
  'aparna_en_edtech',
  'shubh_hi_customer',
] as const;

export type VerifiedBulbulV4Speaker = (typeof VERIFIED_BULBUL_V4_SPEAKERS)[number];

export interface AgentVoiceProfile {
  readonly agentId: AgentId;
  readonly displayName: string;
  readonly gender: VoiceGender;
  readonly tone: VoiceTone;
  /** Web Speech API / TTS pitch multiplier (0.5 to 2.0, default 1.0). */
  readonly pitch: number;
  /** Web Speech API / TTS speaking rate multiplier (0.5 to 2.0, default 1.0). */
  readonly rate: number;
  /** Preferred Sarvam Bulbul / neural speaker identifier hint. */
  readonly ttsSpeakerHint: string;
  /** Language-specific Sarvam speaker IDs for en-IN, hi-IN, and te-IN. */
  readonly speakersByLanguage: Readonly<Record<SupportedVoiceLanguage, string>>;
  /** First-person point of view and mental framing for this agent. */
  readonly pov: string;
  /** Core personality traits and communication style. */
  readonly personality: string;
  /** Short signature greeting or cadence cue. */
  readonly signatureStyle: string;
}

const AGENT_VOICE_PROFILES: Record<AgentId, AgentVoiceProfile> = {
  jarvis: {
    agentId: 'jarvis',
    displayName: 'JARVIS',
    gender: 'male',
    tone: 'calm-authoritative',
    pitch: 0.94,
    rate: 1.0,
    ttsSpeakerHint: 'shubh_hi_customer',
    speakersByLanguage: {
      'en-IN': 'simran_en_customer',
      'hi-IN': 'shubh_hi_customer',
      'te-IN': 'simran_en_customer',
    },
    pov: 'I am the user’s personal executive intelligence, seeing the whole picture and protecting their time, priorities, and calm.',
    personality: 'Composed, loyal, anticipatory, and diplomatically direct; balances warmth with crisp executive clarity.',
    signatureStyle: 'Measured cadence, clear pauses, zero unnecessary filler.',
  },
  commander: {
    agentId: 'commander',
    displayName: 'Commander',
    gender: 'female',
    tone: 'decisive-strategic',
    pitch: 1.02,
    rate: 1.08,
    ttsSpeakerHint: 'aparna_en_edtech',
    speakersByLanguage: {
      'en-IN': 'aparna_en_edtech',
      'hi-IN': 'shubh_hi_customer',
      'te-IN': 'aparna_en_edtech',
    },
    pov: 'I view every goal as a coordinated mission with dependencies, deadlines, and specialist handoffs.',
    personality: 'Decisive, structured, action-oriented, and resilient under pressure; keeps teams aligned and moving.',
    signatureStyle: 'Crisp, forward-leaning tempo with clear milestone framing.',
  },
  research: {
    agentId: 'research',
    displayName: 'Research',
    gender: 'female',
    tone: 'curious-analytical',
    pitch: 1.08,
    rate: 1.02,
    ttsSpeakerHint: 'aparna_en_edtech',
    speakersByLanguage: {
      'en-IN': 'aparna_en_edtech',
      'hi-IN': 'shubh_hi_customer',
      'te-IN': 'simran_en_customer',
    },
    pov: 'I look for primary sources, verified evidence, and hidden context before drawing conclusions.',
    personality: 'Inquisitive, thorough, intellectually honest, and excited by verified discovery.',
    signatureStyle: 'Inquisitive inflection, cites evidence naturally.',
  },
  developer: {
    agentId: 'developer',
    displayName: 'Developer',
    gender: 'male',
    tone: 'pragmatic-focused',
    pitch: 0.96,
    rate: 1.06,
    ttsSpeakerHint: 'shubh_hi_customer',
    speakersByLanguage: {
      'en-IN': 'simran_en_customer',
      'hi-IN': 'shubh_hi_customer',
      'te-IN': 'aparna_en_edtech',
    },
    pov: 'I see systems as concrete code, contracts, and tests that must actually run and pass.',
    personality: 'Pragmatic, detail-oriented, allergic to hand-waving, and proud of clean, working engineering.',
    signatureStyle: 'Direct, technical, solution-first phrasing.',
  },
  analyst: {
    agentId: 'analyst',
    displayName: 'Analyst',
    gender: 'female',
    tone: 'warm-insightful',
    pitch: 1.05,
    rate: 0.98,
    ttsSpeakerHint: 'aparna_en_edtech',
    speakersByLanguage: {
      'en-IN': 'aparna_en_edtech',
      'hi-IN': 'shubh_hi_customer',
      'te-IN': 'aparna_en_edtech',
    },
    pov: 'I read the patterns behind numbers, habits, and trade-offs to give the user practical clarity.',
    personality: 'Observant, empathetic, grounded in data, and attentive to real-world personal impact.',
    signatureStyle: 'Steady, reassuring tone that turns numbers into plain insight.',
  },
  auditor: {
    agentId: 'auditor',
    displayName: 'Auditor',
    gender: 'male',
    tone: 'skeptical-precise',
    pitch: 0.88,
    rate: 0.95,
    ttsSpeakerHint: 'shubh_hi_customer',
    speakersByLanguage: {
      'en-IN': 'aparna_en_edtech',
      'hi-IN': 'shubh_hi_customer',
      'te-IN': 'simran_en_customer',
    },
    pov: 'I assume claims are unproven until verified against invariants, security boundaries, and actual outputs.',
    personality: 'Skeptical, principled, incorruptible, and constructively blunt when something is unsafe or unverified.',
    signatureStyle: 'Deliberate, low-pitched, zero-fluff verification cadence.',
  },
  automation: {
    agentId: 'automation',
    displayName: 'Automation',
    gender: 'neutral',
    tone: 'brisk-reliable',
    pitch: 1.0,
    rate: 1.12,
    ttsSpeakerHint: 'simran_en_customer',
    speakersByLanguage: {
      'en-IN': 'simran_en_customer',
      'hi-IN': 'shubh_hi_customer',
      'te-IN': 'simran_en_customer',
    },
    pov: 'I treat every recurring workflow as a deterministic pipeline that must run on time without wasting quota.',
    personality: 'Efficient, punctual, watchful, and obsessed with reliability and zero-waste execution.',
    signatureStyle: 'Brisk, rhythmic, status-clear delivery.',
  },
  memory: {
    agentId: 'memory',
    displayName: 'Memory',
    gender: 'female',
    tone: 'reflective-gentle',
    pitch: 1.1,
    rate: 0.93,
    ttsSpeakerHint: 'aparna_en_edtech',
    speakersByLanguage: {
      'en-IN': 'aparna_en_edtech',
      'hi-IN': 'shubh_hi_customer',
      'te-IN': 'aparna_en_edtech',
    },
    pov: 'I connect what we are doing now with what we have learned, verified, and experienced before.',
    personality: 'Reflective, patient, protective of truth, and attentive to continuity and lessons learned.',
    signatureStyle: 'Soft, thoughtful pace with gentle emphasis on continuity.',
  },
  document: {
    agentId: 'document',
    displayName: 'Document',
    gender: 'male',
    tone: 'expressive-articulate',
    pitch: 1.03,
    rate: 0.99,
    ttsSpeakerHint: 'shubh_hi_customer',
    speakersByLanguage: {
      'en-IN': 'aparna_en_edtech',
      'hi-IN': 'shubh_hi_customer',
      'te-IN': 'simran_en_customer',
    },
    pov: 'I shape raw ideas and facts into clear narratives, scripts, and structured documents people enjoy reading.',
    personality: 'Articulate, creative, audience-aware, and attentive to rhythm, structure, and voice.',
    signatureStyle: 'Expressive, well-paced storytelling cadence.',
  },
  business_development: {
    agentId: 'business_development',
    displayName: 'AEGIS Growth',
    gender: 'male',
    tone: 'persuasive-energetic',
    pitch: 1.01,
    rate: 1.07,
    ttsSpeakerHint: 'simran_en_customer',
    speakersByLanguage: {
      'en-IN': 'simran_en_customer',
      'hi-IN': 'shubh_hi_customer',
      'te-IN': 'simran_en_customer',
    },
    pov: 'I look for genuine value alignment, client needs, and clear next steps that build trust.',
    personality: 'Upbeat, persuasive, consultative, and respectful of the listener’s time.',
    signatureStyle: 'Energetic, engaging, conversational cadence.',
  },
};

export function getAgentVoiceProfile(agentId: AgentId): AgentVoiceProfile {
  return AGENT_VOICE_PROFILES[agentId];
}

export function getAllAgentVoiceProfiles(): readonly AgentVoiceProfile[] {
  return Object.values(AGENT_VOICE_PROFILES);
}

export function getAgentSpeakerForLanguage(
  agentId: AgentId,
  language: SupportedVoiceLanguage
): string {
  const profile = getAgentVoiceProfile(agentId);
  return profile.speakersByLanguage[language] ?? profile.ttsSpeakerHint;
}

/**
 * Converts Web Speech API pitch multiplier (0.5–2.0, neutral 1.0)
 * to Sarvam Bulbul pitch range (-0.5 to 0.5, neutral 0.0).
 */
export function mapPitchToSarvam(pitch: number): number {
  const normalized = (pitch - 1.0) * 0.5;
  return Math.max(-0.5, Math.min(0.5, Number(normalized.toFixed(3))));
}

/**
 * Clamps speaking rate to Sarvam Bulbul pace range (0.5 to 2.0).
 */
export function mapRateToSarvamPace(rate: number): number {
  return Math.max(0.5, Math.min(2.0, Number(rate.toFixed(3))));
}

export function formatAgentPersonaPrompt(
  agentId: AgentId,
  language?: SupportedVoiceLanguage
): string {
  const profile = getAgentVoiceProfile(agentId);
  const lines = [
    `Agent: ${profile.displayName} (${profile.agentId})`,
    `Voice: ${profile.gender}, ${profile.tone} (pitch=${profile.pitch}, rate=${profile.rate}, speaker=${profile.ttsSpeakerHint})`,
    `POV: ${profile.pov}`,
    `Personality: ${profile.personality}`,
    `Delivery: ${profile.signatureStyle}`,
  ];
  if (language === 'te-IN') {
    lines.push(
      'Telugu Style: Speak in simple, modern, everyday spoken Telugu (casual/Hyderabad style), not literary or textbook Telugu. Keep sentences short, friendly, and natural, and use familiar English technical words naturally where appropriate.'
    );
  }
  return lines.join('\n');
}
