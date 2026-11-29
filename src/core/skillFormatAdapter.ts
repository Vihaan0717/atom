export type SkillCompatibility =
  | 'PORTABLE'
  | 'ADAPTABLE'
  | 'CLAUDE_SPECIFIC'
  | 'OPENCLAW_SPECIFIC'
  | 'PARTIALLY_COMPATIBLE'
  | 'UNSUPPORTED';

export type SkillExecutionType =
  | 'INSTRUCTION_ONLY'
  | 'TOOL_BACKED'
  | 'SCRIPT_REQUIRED'
  | 'EXTERNAL_SERVICE_REQUIRED'
  | 'UNSUPPORTED';

export interface ParsedSkillPackage {
  name: string;
  description: string;
  license?: string;
  compatibility: SkillCompatibility;
  executionType: SkillExecutionType;
  instructions: string;
  hasOpenClawMetadata: boolean;
}

export class SkillFormatAdapter {
  parse(rawSkillMd: string, hasScripts = false): ParsedSkillPackage {
    const fmMatch = rawSkillMd.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
    const frontmatter = fmMatch ? fmMatch[1] : '';
    const instructions = fmMatch ? fmMatch[2].trim() : rawSkillMd.trim();

    const nameMatch = frontmatter.match(/^name:\s*(.+)$/m);
    const descMatch = frontmatter.match(/^description:\s*(.+)$/m);
    const licMatch = frontmatter.match(/^license:\s*(.+)$/m);

    const hasOpenClawMetadata = /metadata\.openclaw|openclaw:/i.test(frontmatter);
    const isClaudeSpecific = /claude-code|anthropic/i.test(frontmatter);

    const compatibility: SkillCompatibility = hasOpenClawMetadata
      ? 'OPENCLAW_SPECIFIC'
      : isClaudeSpecific
        ? 'CLAUDE_SPECIFIC'
        : 'PORTABLE';

    const executionType: SkillExecutionType = hasScripts ? 'SCRIPT_REQUIRED' : 'INSTRUCTION_ONLY';

    return {
      name: nameMatch ? nameMatch[1].trim() : 'unnamed-skill',
      description: descMatch ? descMatch[1].trim() : 'Imported skill',
      license: licMatch ? licMatch[1].trim() : undefined,
      compatibility,
      executionType,
      instructions,
      hasOpenClawMetadata,
    };
  }
}
