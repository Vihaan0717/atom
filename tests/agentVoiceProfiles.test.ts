import { describe, expect, it } from 'vitest';
import { getAllAgents } from '../src/core/agentRegistry';
import {
  formatAgentPersonaPrompt,
  getAgentVoiceProfile,
  getAllAgentVoiceProfiles,
} from '../src/core/agentVoiceProfiles';
import { MockSpeechProvider, VoiceSessionManager } from '../src/core/voiceSessionManager';

describe('Agent Voice Profiles & Personas', () => {
  it('assigns a distinct voice profile, tone, POV, and personality to every registered agent', () => {
    const agents = getAllAgents();
    const profiles = getAllAgentVoiceProfiles();

    expect(profiles.length).toBe(agents.length);

    const tones = new Set<string>();
    const speakers = new Set<string>();
    const genders = new Set<string>();

    for (const agent of agents) {
      const profile = getAgentVoiceProfile(agent.id);
      expect(profile).toBeDefined();
      expect(profile.agentId).toBe(agent.id);
      expect(profile.displayName).toBe(agent.name);
      expect(profile.pitch).toBeGreaterThanOrEqual(0.5);
      expect(profile.pitch).toBeLessThanOrEqual(2.0);
      expect(profile.rate).toBeGreaterThanOrEqual(0.5);
      expect(profile.rate).toBeLessThanOrEqual(2.0);
      expect(profile.pov.trim().length).toBeGreaterThan(20);
      expect(profile.personality.trim().length).toBeGreaterThan(20);
      expect(profile.signatureStyle.trim().length).toBeGreaterThan(10);

      tones.add(profile.tone);
      speakers.add(profile.ttsSpeakerHint);
      genders.add(profile.gender);
    }

    expect(tones.size).toBe(agents.length);
    expect(speakers.size).toBe(agents.length);
    expect(genders.has('male')).toBe(true);
    expect(genders.has('female')).toBe(true);
    expect(genders.has('neutral')).toBe(true);
  });

  it('formats a persona prompt containing POV, personality, and voice metadata', () => {
    const prompt = formatAgentPersonaPrompt('auditor');
    expect(prompt).toContain('Agent: Auditor (auditor)');
    expect(prompt).toContain('Voice: male, skeptical-precise');
    expect(prompt).toContain('POV:');
    expect(prompt).toContain('Personality:');
    expect(prompt).toContain('Delivery:');
  });

  it('passes the selected agent voice profile into VoiceSessionManager.speakResponse', async () => {
    const speech = new MockSpeechProvider();
    const session = new VoiceSessionManager(speech, speech);

    const jarvisResult = await session.speakResponse('Good morning. Priorities are ready.', 'en-IN', 'jarvis');
    expect(jarvisResult.speakerHint).toBe('arvind');
    expect(jarvisResult.voiceProfile?.gender).toBe('male');
    expect(jarvisResult.voiceProfile?.tone).toBe('calm-authoritative');

    const researchResult = await session.speakResponse('I found three primary sources.', 'en-IN', 'research');
    expect(researchResult.speakerHint).toBe('pavithra');
    expect(researchResult.voiceProfile?.gender).toBe('female');
    expect(researchResult.voiceProfile?.tone).toBe('curious-analytical');

    const defaultResult = await session.speakResponse('Neutral fallback.', 'en-IN');
    expect(defaultResult.speakerHint).toBeUndefined();
    expect(defaultResult.voiceProfile).toBeUndefined();
  });
});
