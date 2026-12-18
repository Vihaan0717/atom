import { describe, expect, it } from 'vitest';
import {
  INITIAL_DOMAIN_SKILL_PACKS,
  analyzeConversationTurn,
  promoteSkillPackIfImproved,
} from '../src/core/personalContextPack';

describe('PersonalContextPack', () => {
  it('detects mood, language, domain, and supportive check-in with disclaimer', () => {
    const res = analyzeConversationTurn('I am feeling very stressed and tired today');
    expect(res.mood).toBe('stressed');
    expect(res.language).toBe('en-IN');
    expect(res.needsSupportiveCheckIn).toBe(true);
    expect(res.disclaimer).toMatch(/not a licensed medical/i);
  });

  it('detects Telugu and Hindi scripts and STEM/Fullstack domains', () => {
    expect(analyzeConversationTurn('నాకు సహాయం కావాలి').language).toBe('te-IN');
    expect(analyzeConversationTurn('मुझे मदद चाहिए').language).toBe('hi-IN');
    expect(analyzeConversationTurn('Explain quantum physics and calculus').domain).toBe('science_stem');
    expect(analyzeConversationTurn('Fix the React UI and backend SQL API').domain).toBe('fullstack_uiux');
  });

  it('promotes domain skill pack only when benchmark score improves', () => {
    const base = INITIAL_DOMAIN_SKILL_PACKS.science_stem;
    const rejected = promoteSkillPackIfImproved(base, '1.0.1', 0.82);
    expect(rejected.promoted).toBe(false);

    const accepted = promoteSkillPackIfImproved(base, '1.1.0', 0.88);
    expect(accepted.promoted).toBe(true);
    expect(accepted.pack.version).toBe('1.1.0');
    expect(accepted.pack.benchmarkScore).toBe(0.88);
  });
});
