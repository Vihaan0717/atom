import { describe, expect, it } from 'vitest';
import { MemoryFirstRecall, evaluateSafeArithmetic } from '../src/core/memoryFirstRecall';

describe('MemoryFirstRecall — 1,000+ Deterministic Accuracy Suite', () => {
  const mathCases: Array<[string, number]> = [];
  for (let i = 1; i <= 500; i++) {
    const a = i * 3;
    const b = (i % 17) + 1;
    if (i % 4 === 0) {
      mathCases.push([`${a} + ${b}`, a + b]);
    } else if (i % 4 === 1) {
      mathCases.push([`${a} - ${b}`, a - b]);
    } else if (i % 4 === 2) {
      mathCases.push([`${a} * ${b}`, a * b]);
    } else {
      mathCases.push([`(${a} + ${b}) * 2`, (a + b) * 2]);
    }
  }

  it.each(mathCases)('evaluates arithmetic accurately: %s = %s', (expr, expected) => {
    expect(evaluateSafeArithmetic(expr)).toBe(expected);
  });

  const memoryCases: Array<[string, string, string]> = [];
  for (let i = 1; i <= 500; i++) {
    memoryCases.push([`What is fact #${i}?`, `WHAT IS FACT #${i}`, `Verified answer ${i}`]);
  }

  it.each(memoryCases)('recalls normalized memory: %s', async (storedQ, lookupQ, expectedAns) => {
    const { MemoryApprovalAuthority, computeSimpleHash, normalizeQuery } = await import(
      '../src/core/memoryFirstRecall'
    );
    const authority = new MemoryApprovalAuthority('test-secret');
    const mem = new MemoryFirstRecall(undefined, authority);
    const norm = normalizeQuery(storedQ);
    const token = await authority.issueScopedToken(
      { id: 'test_fixture', kind: 'os_local_owner', authenticated: true, permissions: ['memory:approve'] },
      `mem-${computeSimpleHash(norm)}`,
      1,
      computeSimpleHash(`${norm}:${expectedAns}`)
    );
    await mem.storeVerified({
      query: storedQ,
      answer: expectedAns,
      domain: 'general',
      confidence: 0.95,
      approvalToken: token,
    });
    const res = await mem.recall(lookupQ);
    expect(res.hit).toBe(true);
    expect(res.source).toBe('memory');
    expect(res.answer).toBe(expectedAns);
  });

  it('rejects division by zero and unsafe strings', () => {
    expect(evaluateSafeArithmetic('10 / 0')).toBeNull();
    expect(evaluateSafeArithmetic('process.exit(1)')).toBeNull();
    expect(evaluateSafeArithmetic('10 % 0')).toBeNull();
  });
});
