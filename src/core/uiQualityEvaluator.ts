import { calculateContrastRatio } from './designSystem';

export type FindingSeverity = 'blocker' | 'high' | 'medium' | 'low' | 'informational';
export type FindingStatus = 'open' | 'fixed' | 'not_reproducible' | 'accepted_risk';

export interface UiQualityFinding {
  id: string;
  ruleId: string;
  category: 'accessibility' | 'responsive' | 'console' | 'network' | 'motion' | 'contrast';
  severity: FindingSeverity;
  url: string;
  selector?: string;
  viewport: string;
  observed: string;
  expected: string;
  confidence: 'high' | 'medium' | 'low';
  deterministic: boolean;
  suggestedFix: string;
  status: FindingStatus;
}

export interface HeuristicReviewItem {
  dimension: string;
  estimate: 'strong' | 'adequate' | 'weak' | 'insufficient_evidence';
  explanation: string;
  isReviewerEstimate: true;
}

export interface UiQualityReport {
  runId: string;
  url: string;
  viewport: string;
  passed: boolean;
  findings: UiQualityFinding[];
  heuristicReview: HeuristicReviewItem[];
  createdAt: string;
}

export interface EvaluationInput {
  runId: string;
  url: string;
  viewport: string;
  overflowX: boolean;
  innerWidth: number;
  scrollWidth: number;
  consoleErrors: string[];
  networkErrors: string[];
  contrastPairs?: Array<{ name: string; fgHex: string; bgHex: string; minRatio?: number }>;
  reducedMotionVerified?: boolean;
}

export function evaluateBrowserObservation(input: EvaluationInput): UiQualityReport {
  const findings: UiQualityFinding[] = [];

  if (input.overflowX || input.scrollWidth > input.innerWidth) {
    findings.push({
      id: `fnd-overflow-${input.viewport}`,
      ruleId: 'LAYOUT_NO_HORIZONTAL_OVERFLOW',
      category: 'responsive',
      severity: 'high',
      url: input.url,
      selector: 'document.documentElement',
      viewport: input.viewport,
      observed: `scrollWidth=${input.scrollWidth} > innerWidth=${input.innerWidth}`,
      expected: `scrollWidth <= ${input.innerWidth}`,
      confidence: 'high',
      deterministic: true,
      suggestedFix: 'Constrain grid/flex tracks with minmax(0, 1fr) and max-width: 100%.',
      status: 'open',
    });
  }

  for (let i = 0; i < input.consoleErrors.length; i++) {
    findings.push({
      id: `fnd-console-${input.viewport}-${i}`,
      ruleId: 'RUNTIME_ZERO_CONSOLE_ERRORS',
      category: 'console',
      severity: 'high',
      url: input.url,
      viewport: input.viewport,
      observed: input.consoleErrors[i],
      expected: '0 console/page errors',
      confidence: 'high',
      deterministic: true,
      suggestedFix: 'Resolve the runtime console/page error.',
      status: 'open',
    });
  }

  for (let i = 0; i < input.networkErrors.length; i++) {
    findings.push({
      id: `fnd-network-${input.viewport}-${i}`,
      ruleId: 'RUNTIME_ZERO_FAILED_REQUESTS',
      category: 'network',
      severity: 'high',
      url: input.url,
      viewport: input.viewport,
      observed: input.networkErrors[i],
      expected: 'All same-origin/asset requests return < 400',
      confidence: 'high',
      deterministic: true,
      suggestedFix: 'Fix broken asset or API route.',
      status: 'open',
    });
  }

  for (const pair of input.contrastPairs ?? []) {
    const ratio = calculateContrastRatio(pair.fgHex, pair.bgHex);
    const minRatio = pair.minRatio ?? 4.5;
    if (ratio < minRatio) {
      findings.push({
        id: `fnd-contrast-${pair.name.replace(/[^a-zA-Z0-9_-]/g, '-')}`,
        ruleId: 'WCAG_2_2_AA_CONTRAST',
        category: 'contrast',
        severity: 'high',
        url: input.url,
        selector: pair.name,
        viewport: input.viewport,
        observed: `contrast=${ratio}:1 (${pair.fgHex} on ${pair.bgHex})`,
        expected: `contrast >= ${minRatio}:1`,
        confidence: 'high',
        deterministic: true,
        suggestedFix: `Adjust ${pair.name} foreground/background tokens to achieve >= ${minRatio}:1.`,
        status: 'open',
      });
    }
  }

  if (input.reducedMotionVerified === false) {
    findings.push({
      id: `fnd-motion-${input.viewport}`,
      ruleId: 'WCAG_PREFERS_REDUCED_MOTION',
      category: 'motion',
      severity: 'medium',
      url: input.url,
      viewport: input.viewport,
      observed: 'prefers-reduced-motion media rule not verified',
      expected: 'Non-essential motion disabled under prefers-reduced-motion: reduce',
      confidence: 'high',
      deterministic: true,
      suggestedFix: 'Add @media (prefers-reduced-motion: reduce) to disable transitions/animations.',
      status: 'open',
    });
  }

  const hasBlocking = findings.some((f) => f.severity === 'blocker' || f.severity === 'high');

  return {
    runId: input.runId,
    url: input.url,
    viewport: input.viewport,
    passed: !hasBlocking && findings.length === 0,
    findings,
    heuristicReview: [
      {
        dimension: 'visual_hierarchy',
        estimate: 'insufficient_evidence',
        explanation: 'Deterministic DOM/contrast checks completed; human/multimodal review required for aesthetic judgement.',
        isReviewerEstimate: true,
      },
    ],
    createdAt: new Date().toISOString(),
  };
}

export interface BoundedCorrectionResult {
  iterations: number;
  status: 'succeeded' | 'stopped_no_progress' | 'max_iterations_reached';
  finalReport: UiQualityReport;
}

export async function runBoundedCorrectionLoop(options: {
  maxIterations?: number;
  evaluate: (iteration: number) => Promise<UiQualityReport>;
  applyFix: (findings: UiQualityFinding[], iteration: number) => Promise<void>;
}): Promise<BoundedCorrectionResult> {
  const maxIterations = options.maxIterations ?? 2;
  let prevSignature = '';

  for (let i = 1; i <= maxIterations; i++) {
    const report = await options.evaluate(i);
    if (report.passed) {
      return { iterations: i, status: 'succeeded', finalReport: report };
    }
    const signature = report.findings.map((f) => `${f.ruleId}:${f.observed}`).sort().join('|');
    if (i > 1 && signature === prevSignature) {
      return { iterations: i, status: 'stopped_no_progress', finalReport: report };
    }
    prevSignature = signature;
    if (i < maxIterations) {
      await options.applyFix(report.findings, i);
    } else {
      return { iterations: i, status: 'max_iterations_reached', finalReport: report };
    }
  }

  const finalReport = await options.evaluate(maxIterations);
  return {
    iterations: maxIterations,
    status: finalReport.passed ? 'succeeded' : 'max_iterations_reached',
    finalReport,
  };
}
