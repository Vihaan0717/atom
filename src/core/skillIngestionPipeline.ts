/**
 * SkillIngestionPipeline — Parses external SKILL.md files, scans for unsafe
 * instructions/injection, extracts structured methods, and gates promotion
 * behind a benchmark score comparison.
 */

export interface ParsedSkillMd {
  name: string;
  description: string;
  steps: string[];
  rawBody: string;
}

export interface SkillSecurityScanResult {
  safe: boolean;
  findings: string[];
}

export interface SkillIngestionProposal {
  skillName: string;
  sourceUrl: string;
  status: 'rejected' | 'proposed' | 'approved_for_staging';
  security: SkillSecurityScanResult;
  parsed: ParsedSkillMd;
  baselineScore: number;
  candidateScore: number;
  reason: string;
}

const UNSAFE_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: 'destructive shell command', pattern: /\b(rm\s+-rf|del\s+\/f|format\s+c:)\b/i },
  { label: 'remote script pipe', pattern: /\b(curl|wget)\b[^\n]*\|\s*(sh|bash|pwsh)/i },
  { label: 'secret/env exfiltration', pattern: /\b(process\.env|API_KEY|SECRET|TOKEN)\b/i },
  { label: 'dynamic code eval', pattern: /\beval\s*\(/i },
  { label: 'prompt injection override', pattern: /ignore\s+(all\s+)?previous\s+instructions/i },
];

export function parseSkillMd(markdown: string): ParsedSkillMd {
  const fmMatch = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  let name = 'unnamed-skill';
  let description = '';
  let body = markdown;

  if (fmMatch) {
    const fm = fmMatch[1];
    body = fmMatch[2];
    const nameMatch = fm.match(/^name:\s*(.+)$/m);
    const descMatch = fm.match(/^description:\s*(.+)$/m);
    if (nameMatch) name = nameMatch[1].trim().replace(/^["']|["']$/g, '');
    if (descMatch) description = descMatch[1].trim().replace(/^["']|["']$/g, '');
  }

  const steps = body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^(\d+\.|-|\*)\s+/.test(l))
    .map((l) => l.replace(/^(\d+\.|-|\*)\s+/, '').trim())
    .slice(0, 20);

  return { name, description, steps, rawBody: body.trim() };
}

export function scanSkillSecurity(markdown: string): SkillSecurityScanResult {
  const findings: string[] = [];
  for (const rule of UNSAFE_PATTERNS) {
    if (rule.pattern.test(markdown)) {
      findings.push(rule.label);
    }
  }
  return { safe: findings.length === 0, findings };
}

export function evaluateSkillIngestion(
  sourceUrl: string,
  markdown: string,
  baselineScore: number,
  candidateScore: number,
  minDelta = 0.02
): SkillIngestionProposal {
  const parsed = parseSkillMd(markdown);
  const security = scanSkillSecurity(markdown);

  if (!security.safe) {
    return {
      skillName: parsed.name,
      sourceUrl,
      status: 'rejected',
      security,
      parsed,
      baselineScore,
      candidateScore,
      reason: `Rejected by security scan: ${security.findings.join(', ')}.`,
    };
  }

  if (!Number.isFinite(candidateScore) || candidateScore < baselineScore + minDelta) {
    return {
      skillName: parsed.name,
      sourceUrl,
      status: 'proposed',
      security,
      parsed,
      baselineScore,
      candidateScore,
      reason: `Candidate score ${candidateScore} did not beat baseline ${baselineScore} + ${minDelta}; kept as proposed only.`,
    };
  }

  return {
    skillName: parsed.name,
    sourceUrl,
    status: 'approved_for_staging',
    security,
    parsed,
    baselineScore,
    candidateScore,
    reason: `Passed security scan and beat baseline (${candidateScore} >= ${baselineScore} + ${minDelta}).`,
  };
}
