import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  InMemoryRecallRepository,
  MemoryFirstRecall,
  computeSimpleHash,
  evaluateSafeArithmetic,
  normalizeQuery,
} from '../src/core/memoryFirstRecall';
import { LocalFileMemoryRepository } from '../src/node/localMemoryStore';
import { LocalActionRunner, type AppLauncher } from '../src/core/localActionRunner';
import { MockBrowserAutomationAdapter } from '../src/core/browserAutomation';

describe('Milestone 01 — Durable Memory-First Recall (Independent Validation)', () => {
  describe('1. Safe Arithmetic Evaluator (diverse & adversarial cases)', () => {
    const validCases: Array<[string, number]> = [
      ['2 + 3', 5],
      ['10 - 4', 6],
      ['6 * 7', 42],
      ['15 / 4', 3.75],
      ['17 % 5', 2],
      ['2 + 3 * 4', 14],
      ['(2 + 3) * 4', 20],
      ['((10 - 2) * (3 + 1)) / 4', 8],
      ['-5 + 12', 7],
      ['-(3 + 4) * 2', -14],
      ['0.5 + 0.25', 0.75],
      ['100 * 0.18', 18],
      ['calculate 45 + 55', 100],
      ['compute (1200 - 200) / 10', 100],
      ['what is 99 % 10', 9],
      ['-0', 0],
    ];

    it.each(validCases)('evaluates %s -> %s', (expr, expected) => {
      expect(evaluateSafeArithmetic(expr)).toBeCloseTo(expected, 6);
    });

    const invalidCases: string[] = [
      '',
      '   ',
      '10 / 0',
      '10 % 0',
      '1 / (5 - 5)',
      '2 + * 3',
      '(2 + 3',
      '2 + 3)',
      '1.2.3 + 4',
      'process.exit(1)',
      'eval("2+2")',
      'require("fs")',
      'SELECT * FROM users;',
      'NaN + 1',
      'Infinity - 1',
      '1'.repeat(600),
      '2 \u00A0 + 3',
    ];

    it.each(invalidCases)('rejects invalid/unsafe expression: %j', (expr) => {
      expect(evaluateSafeArithmetic(expr)).toBeNull();
    });
  });

  describe('2. Normalization & Hashing', () => {
    it('normalizes punctuation, case, and extra spaces', () => {
      expect(normalizeQuery('  What   is   AEGIS?!  ')).toBe('what is aegis');
      expect(normalizeQuery('Telangana: Hyderabad (500081)')).toBe('telangana hyderabad (500081)');
    });

    it('produces deterministic content hashes', () => {
      expect(computeSimpleHash('a:b')).toBe(computeSimpleHash('a:b'));
      expect(computeSimpleHash('a:b')).not.toBe(computeSimpleHash('a:c'));
    });
  });

  describe('3. Verification Status & Confidence Governance', () => {
    it('never returns unverified or superseded records as verified hits', async () => {
      const mem = new MemoryFirstRecall(new InMemoryRecallRepository());
      await mem.storeVerified({
        query: 'capital of France',
        answer: 'Lyon',
        verificationStatus: 'unverified',
        confidence: 0.99,
      });
      expect((await mem.recall('capital of France')).hit).toBe(false);

      await mem.storeVerified({
        query: 'capital of France',
        answer: 'Paris',
        verificationStatus: 'superseded',
        confidence: 0.99,
      });
      expect((await mem.recall('capital of France')).hit).toBe(false);
    });

    it('rejects low-confidence records below minConfidence', async () => {
      const mem = new MemoryFirstRecall(new InMemoryRecallRepository());
      await mem.storeVerified({
        query: 'bse sensex close',
        answer: '80000',
        verificationStatus: 'verified',
        confidence: 0.55,
      });
      expect((await mem.recall('bse sensex close', 0.8)).hit).toBe(false);
      expect((await mem.recall('bse sensex close', 0.5)).hit).toBe(true);
    });

    it('increments version on update', async () => {
      const repo = new InMemoryRecallRepository();
      const mem = new MemoryFirstRecall(repo);
      const v1 = await mem.storeVerified({ query: 'owner', answer: 'V1' });
      const v2 = await mem.storeVerified({ query: 'owner', answer: 'V2' });
      expect(v1?.version).toBe(1);
      expect(v2?.version).toBe(2);
      expect((await mem.recall('owner')).answer).toBe('V2');
    });
  });

  describe('4. Persistence & Process Restart (LocalFileMemoryRepository)', () => {
    it('persists verified records to disk and survives re-instantiation', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'atom-mem-'));
      const filePath = join(dir, 'memory.json');
      try {
        const repo1 = new LocalFileMemoryRepository(filePath, 100);
        const mem1 = new MemoryFirstRecall(repo1);
        await mem1.storeVerified({
          query: 'What is Atom?',
          answer: 'Cloud-first personal AI OS',
          domain: 'fullstack_uiux',
          source: 'owner_verified',
          evidenceRefs: ['AGENTS.md'],
        });

        // Simulate process restart with a fresh repository instance
        const repo2 = new LocalFileMemoryRepository(filePath, 100);
        const mem2 = new MemoryFirstRecall(repo2);
        const res = await mem2.recall('what is atom?');
        expect(res.hit).toBe(true);
        expect(res.source).toBe('memory');
        expect(res.answer).toBe('Cloud-first personal AI OS');
        expect(res.retrievalMethod).toBe('exact_normalized');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('recovers gracefully from corrupted persistence file', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'atom-corrupt-'));
      const filePath = join(dir, 'memory.json');
      try {
        writeFileSync(filePath, '{corrupted-json!!!', 'utf8');
        const repo = new LocalFileMemoryRepository(filePath, 100);
        expect(repo.count()).toBe(0);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  describe('5. Runtime Integration & Model Bypass Proof', () => {
    it('bypasses local model invocation on verified memory hit and deterministic math', async () => {
      const mem = new MemoryFirstRecall(new InMemoryRecallRepository());
      await mem.storeVerified({
        query: 'What is my project name?',
        answer: 'AEGIS 3.0 / Atom',
      });

      const browser = new MockBrowserAutomationAdapter();
      const launcher: AppLauncher = { launch: vi.fn(async (app) => `launched ${app}`) };
      const runner = new LocalActionRunner(
        browser,
        launcher,
        undefined,
        undefined,
        'http://127.0.0.1:11434/api/chat',
        'qwen3:1.7b',
        mem
      );

      const memRes = await runner.runInstruction('What is my project name?');
      expect(memRes.ok).toBe(true);
      expect(memRes.modelInvoked).toBe(false);
      expect(memRes.recall?.source).toBe('memory');
      expect(runner.modelInvocations).toBe(0);

      const mathRes = await runner.runInstruction('125 * 8');
      expect(mathRes.ok).toBe(true);
      expect(mathRes.modelInvoked).toBe(false);
      expect(mathRes.recall?.source).toBe('deterministic_math');
      expect(mathRes.executionDetail).toContain('1000');
      expect(runner.modelInvocations).toBe(0);
    });
  });
});
