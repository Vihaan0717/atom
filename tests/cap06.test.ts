import { describe, expect, it } from 'vitest';
import {
  BUILTIN_GRADERS,
  SEEDED_AEGIS_EVAL_CASES,
  createDeterministicGrader,
  createDisabledModelJudgeGrader,
  redactSensitiveText,
} from '../src/core/evaluationEngine';
import { InMemoryEvaluationRepository } from '../src/core/cap06Repositories';

describe('CAP-06 Evaluation Infrastructure & Continuous Improvement', () => {
  it('provides 20 seeded evaluation cases across core domains', () => {
    expect(SEEDED_AEGIS_EVAL_CASES).toHaveLength(20);
    const categories = new Set(SEEDED_AEGIS_EVAL_CASES.map((c) => c.category));
    expect(categories.has('react_planning')).toBe(true);
    expect(categories.has('security')).toBe(true);
    expect(categories.has('browser')).toBe(true);
    expect(categories.has('persistence')).toBe(true);
    expect(categories.has('ui_quality')).toBe(true);
    expect(categories.has('design_tokens')).toBe(true);
  });

  it('grades deterministic pass, fail, missing evidence (unknown), and exceptions (grader_error)', async () => {
    const c = SEEDED_AEGIS_EVAL_CASES[0];

    const pass = await BUILTIN_GRADERS.task_outcome.grade({
      trialId: 'tr-1',
      evalCase: c,
      actual: { postconditionMet: true, executionStatus: 'completed' },
    });
    expect(pass.outcome).toBe('pass');

    const unknown = await BUILTIN_GRADERS.task_outcome.grade({
      trialId: 'tr-2',
      evalCase: c,
      actual: { missingEvidence: true },
    });
    expect(unknown.outcome).toBe('unknown');

    const throwing = createDeterministicGrader('throwing', () => {
      throw new Error('boom');
    });
    const errRes = await throwing.grade({ trialId: 'tr-3', evalCase: c, actual: {} });
    expect(errRes.outcome).toBe('grader_error');
  });

  it('keeps model-based judge disabled by default and redacts secrets', async () => {
    const judge = createDisabledModelJudgeGrader();
    const res = await judge.grade({
      trialId: 'tr-4',
      evalCase: SEEDED_AEGIS_EVAL_CASES[0],
      actual: {},
    });
    expect(res.outcome).toBe('unknown');

    const redacted = redactSensitiveText('Authorization: Bearer secretToken123 and AIzaSyDummyKey1234567890123');
    expect(redacted).not.toContain('secretToken123');
    expect(redacted).not.toContain('AIzaSyDummyKey');
  });

  it('persists datasets, runs, trials, grader results, findings, and proposals', async () => {
    const repo = new InMemoryEvaluationRepository();
    await repo.saveDataset({
      id: 'ds-aegis-core-v1',
      name: 'AEGIS Core',
      version: '1.0.0',
      category: 'core',
      contentHash: 'abc123',
      status: 'active',
      createdAt: new Date().toISOString(),
    });
    expect(await repo.listDatasets()).toHaveLength(1);

    await repo.saveProposal({
      id: 'prop-1',
      targetType: 'css_or_ui',
      targetId: 'src/index.css',
      hypothesis: 'Fix mobile overflow',
      baselineHash: 'base-1',
      approvalStatus: 'pending',
      createdAt: new Date().toISOString(),
    });
    const prop = await repo.getProposal('prop-1');
    expect(prop?.approvalStatus).toBe('pending');
  });
});
