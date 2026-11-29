/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import { JarvisSkillRouter, computeSha256Hex } from '../src/core/jarvisSkillRouter';
import { SkillSecurityScanner } from '../src/core/skillSecurityScanner';

import reactToolVerifyMd from '../.agents/skills/react-tool-verify/SKILL.md?raw';
import visualUiCriticMd from '../.agents/skills/visual-ui-critic/SKILL.md?raw';
import coveCragVerificationMd from '../.agents/skills/cove-crag-verification/SKILL.md?raw';
import hybridMemoryReflexionMd from '../.agents/skills/hybrid-memory-reflexion/SKILL.md?raw';
import zeroCostCloudSandboxMd from '../.agents/skills/zero-cost-cloud-sandbox/SKILL.md?raw';

const CANDIDATE_SKILLS = [
  { name: 'react-tool-verify', content: reactToolVerifyMd },
  { name: 'visual-ui-critic', content: visualUiCriticMd },
  { name: 'cove-crag-verification', content: coveCragVerificationMd },
  { name: 'hybrid-memory-reflexion', content: hybridMemoryReflexionMd },
  { name: 'zero-cost-cloud-sandbox', content: zeroCostCloudSandboxMd },
];

describe('Candidate Research-Backed Skills Governance & Security Scan', () => {
  it('scans all 5 candidate SKILL.md packages as CLEAN_FOR_REVIEW and keeps them inactive before owner approval', async () => {
    const router = new JarvisSkillRouter();
    const scanner = new SkillSecurityScanner();

    for (const skill of CANDIDATE_SKILLS) {
      const scan = scanner.scan(skill.content);
      expect(scan.status).toBe('CLEAN_FOR_REVIEW');
      expect(scan.findings).toHaveLength(0);

      const imported = router.importSkill({
        sourceRegistry: 'custom',
        sourceUrl: `.agents/skills/${skill.name}/SKILL.md`,
        rawSkillMd: skill.content,
      });

      expect(imported.pkg.name).toBe(skill.name);
      expect(imported.securityStatus).toBe('CLEAN_FOR_REVIEW');
      expect(imported.installed).toBe(false);
      expect(imported.active).toBe(false);

      const sha = await computeSha256Hex(skill.content);
      expect(sha).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});
