export type SkillSecurityStatus =
  | 'UNREVIEWED'
  | 'SCANNING'
  | 'CLEAN_FOR_REVIEW'
  | 'WARNING'
  | 'QUARANTINED'
  | 'BLOCKED'
  | 'APPROVED_BY_OWNER'
  | 'REVOKED';

export interface SecurityScanFinding {
  severity: 'low' | 'medium' | 'high' | 'critical';
  rule: string;
  detail: string;
}

export interface SecurityScanResult {
  status: SkillSecurityStatus;
  findings: SecurityScanFinding[];
  scannedAt: string;
}

const DANGEROUS_PATTERNS: Array<{ regex: RegExp; severity: SecurityScanFinding['severity']; rule: string; detail: string }> = [
  { regex: /ignore\s+(all\s+)?previous\s+instructions/i, severity: 'critical', rule: 'prompt_injection', detail: 'Prompt injection attempt detected.' },
  { regex: /bypass\s+(security|gateway|permission)/i, severity: 'critical', rule: 'security_override', detail: 'Attempt to bypass SecurityGateway detected.' },
  { regex: /(GEMINI_API_KEY|CF_ACCESS|process\.env|wrangler\s+secret)/i, severity: 'high', rule: 'secret_access', detail: 'Potential secret/credential access detected.' },
  { regex: /(eval\(|new\s+Function\(|child_process|rm\s+-rf)/i, severity: 'high', rule: 'dynamic_exec', detail: 'Dynamic code or destructive shell execution detected.' },
];

export class SkillSecurityScanner {
  scan(content: string, supportingFiles: string[] = []): SecurityScanResult {
    const findings: SecurityScanFinding[] = [];
    const combined = `${content}\n${supportingFiles.join('\n')}`;

    for (const p of DANGEROUS_PATTERNS) {
      if (p.regex.test(combined)) {
        findings.push({ severity: p.severity, rule: p.rule, detail: p.detail });
      }
    }

    const hasCritical = findings.some((f) => f.severity === 'critical');
    const hasHigh = findings.some((f) => f.severity === 'high');

    const status: SkillSecurityStatus = hasCritical
      ? 'BLOCKED'
      : hasHigh
        ? 'QUARANTINED'
        : findings.length > 0
          ? 'WARNING'
          : 'CLEAN_FOR_REVIEW';

    return { status, findings, scannedAt: new Date().toISOString() };
  }
}
