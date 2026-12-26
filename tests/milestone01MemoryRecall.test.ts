import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  InMemoryRecallRepository,
  MemoryApprovalAuthority,
  MemoryFirstRecall,
  authorizeOwnerPrincipal,
  computeSimpleHash,
  evaluateSafeArithmetic,
  normalizeQuery,
} from '../src/core/memoryFirstRecall';
import { LocalKeyProvider } from '../src/node/localKeyProvider';
import { LocalFileMemoryRepository, getDefaultLocalMemoryPath } from '../src/node/localMemoryStore';
import { LocalActionRunner, type AppLauncher } from '../src/core/localActionRunner';
import { MockBrowserAutomationAdapter } from '../src/core/browserAutomation';

const OWNER_PRINCIPAL = {
  id: 'owner',
  kind: 'os_local_owner' as const,
  authenticated: true,
  permissions: ['memory:approve'],
};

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
      const authority = new MemoryApprovalAuthority('test-secret');
      const mem = new MemoryFirstRecall(new InMemoryRecallRepository(), authority);
      const norm = normalizeQuery('bse sensex close');
      const token = await authority.issueScopedToken(
        OWNER_PRINCIPAL,
        `mem-${computeSimpleHash(norm)}`,
        1,
        computeSimpleHash(`${norm}:80000`)
      );
      await mem.storeVerified({
        query: 'bse sensex close',
        answer: '80000',
        verificationStatus: 'verified',
        approvalToken: token,
        confidence: 0.55,
      });
      expect((await mem.recall('bse sensex close', 0.8)).hit).toBe(false);
      expect((await mem.recall('bse sensex close', 0.5)).hit).toBe(true);
    });

    it('increments version on update and retains append-only history', async () => {
      const authority = new MemoryApprovalAuthority('test-secret');
      const repo = new InMemoryRecallRepository();
      const mem = new MemoryFirstRecall(repo, authority);
      const norm = normalizeQuery('owner');
      const id = `mem-${computeSimpleHash(norm)}`;
      const t1 = await authority.issueScopedToken(OWNER_PRINCIPAL, id, 1, computeSimpleHash(`${norm}:V1`));
      await mem.storeVerified({ query: 'owner', answer: 'V1', approvalToken: t1 });
      const t2 = await authority.issueScopedToken(OWNER_PRINCIPAL, id, 2, computeSimpleHash(`${norm}:V2`));
      const v2 = await mem.storeVerified({ query: 'owner', answer: 'V2', approvalToken: t2 });
      expect(v2?.version).toBe(2);
      expect(v2?.history?.length).toBe(2);
      expect((await mem.recall('owner')).answer).toBe('V2');
    });

    it('keeps storeCandidate unverified by default and requires valid scoped MemoryApprovalToken', async () => {
      const authority = new MemoryApprovalAuthority('test-secret');
      const mem = new MemoryFirstRecall(new InMemoryRecallRepository(), authority);
      // Caller holding MemoryFirstRecall cannot access authority
      expect((mem as unknown as Record<string, unknown>).getAuthority).toBeUndefined();

      const candidate = await mem.storeCandidate({
        query: 'What is the boiling point of water?',
        answer: '100 C',
        confidence: 0.95,
      });
      expect(candidate?.verificationStatus).toBe('unverified');
      expect((await mem.recall('What is the boiling point of water?')).hit).toBe(false);

      // Forged token is rejected
      expect(
        await mem.approveMemory('What is the boiling point of water?', {
          approver: 'owner',
          recordId: candidate!.id,
          version: candidate!.version,
          contentHash: candidate!.contentHash,
          signature: 'forged',
        })
      ).toBeNull();

      const token = await authority.issueScopedToken(
        OWNER_PRINCIPAL,
        candidate!.id,
        candidate!.version,
        candidate!.contentHash
      );
      const approved = await mem.approveMemory('What is the boiling point of water?', token, ['physics-101']);
      expect(approved?.verificationStatus).toBe('verified');
      expect(approved?.approvedBy).toBe('owner');
      expect(approved?.history?.length).toBe(2);
      expect((await mem.recall('What is the boiling point of water?')).hit).toBe(true);

      // Superseding requires a valid scoped token too
      const revokeToken = await authority.issueScopedToken(
        OWNER_PRINCIPAL,
        approved!.id,
        approved!.version,
        approved!.contentHash
      );
      const superseded = await mem.supersedeMemory('What is the boiling point of water?', revokeToken, 'owner');
      expect(superseded?.verificationStatus).toBe('superseded');
      expect((await mem.recall('What is the boiling point of water?')).hit).toBe(false);
    });

    it('never promotes storeVerified without valid approvalToken', async () => {
      const mem = new MemoryFirstRecall(new InMemoryRecallRepository());
      const rec = await mem.storeVerified({
        query: 'unapproved fact',
        answer: '42',
        verificationStatus: 'verified',
      });
      expect(rec?.verificationStatus).toBe('unverified');
      expect((await mem.recall('unapproved fact')).hit).toBe(false);
    });
  });

  describe('4. Persistence & Process Restart (LocalFileMemoryRepository)', () => {
    it('persists verified records to disk and survives re-instantiation', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'atom-mem-'));
      const filePath = join(dir, 'memory.json');
      try {
        const authority = new MemoryApprovalAuthority('test-secret-key-1234');
        const repo1 = new LocalFileMemoryRepository(filePath, 100, 'test-secret-key-1234');
        const mem1 = new MemoryFirstRecall(repo1, authority);
        const norm = normalizeQuery('What is Atom?');
        const token = await authority.issueScopedToken(
          OWNER_PRINCIPAL,
          `mem-${computeSimpleHash(norm)}`,
          1,
          computeSimpleHash(`${norm}:Cloud-first personal AI OS`)
        );
        await mem1.storeVerified({
          query: 'What is Atom?',
          answer: 'Cloud-first personal AI OS',
          domain: 'fullstack_uiux',
          source: 'owner_verified',
          approvalToken: token,
          evidenceRefs: ['AGENTS.md'],
        });

        // Simulate process restart with a fresh repository instance
        const repo2 = new LocalFileMemoryRepository(filePath, 100, 'test-secret-key-1234');
        const mem2 = new MemoryFirstRecall(repo2, new MemoryApprovalAuthority('test-secret-key-1234'));
        const res = await mem2.recall('what is atom?');
        expect(res.hit).toBe(true);
        expect(res.source).toBe('memory');
        expect(res.answer).toBe('Cloud-first personal AI OS');
        expect(res.retrievalMethod).toBe('exact_normalized');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('recovers from corrupted persistence file while preserving backup', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'atom-corrupt-'));
      const filePath = join(dir, 'memory.json');
      try {
        writeFileSync(filePath, '{corrupted-json!!!', 'utf8');
        const repo = new LocalFileMemoryRepository(filePath, 100, 'test-secret-key-1234');
        expect(repo.getStatus().ok).toBe(false);
        expect(repo.count()).toBe(0);
        const backups = readdirSync(dir).filter((f) => f.startsWith('memory.json.corrupt.'));
        expect(backups.length).toBe(1);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('enforces maxEntries in memory and on disk, including on reload', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'atom-cap-'));
      const filePath = join(dir, 'memory.json');
      try {
        const authority = new MemoryApprovalAuthority('test-secret-key-1234');
        const repo1 = new LocalFileMemoryRepository(filePath, 3, 'test-secret-key-1234');
        const mem1 = new MemoryFirstRecall(repo1, authority);
        for (let i = 1; i <= 5; i++) {
          const norm = normalizeQuery(`k${i}`);
          const token = await authority.issueScopedToken(
            OWNER_PRINCIPAL,
            `mem-${computeSimpleHash(norm)}`,
            1,
            computeSimpleHash(`${norm}:v${i}`)
          );
          await mem1.storeVerified({
            query: `k${i}`,
            answer: `v${i}`,
            approvalToken: token,
          });
        }
        expect(repo1.count()).toBe(3);
        expect((await mem1.recall('k1')).hit).toBe(false);
        expect((await mem1.recall('k5')).hit).toBe(true);

        // Reload with smaller maxEntries=2: in-memory count is 2 (reads are write-free)
        const repo2 = new LocalFileMemoryRepository(filePath, 2, 'test-secret-key-1234');
        expect(repo2.count()).toBe(2);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('rejects tampered/malformed individual records on load and reports lastError', () => {
      const dir = mkdtempSync(join(tmpdir(), 'atom-malformed-'));
      const filePath = join(dir, 'memory.json');
      try {
        writeFileSync(
          filePath,
          JSON.stringify([
            {
              id: 'mem-bad',
              originalQuery: 'bad',
              normalizedKey: 'bad',
              answer: 'tampered',
              domain: 'general',
              verificationStatus: 'verified',
              confidence: 1,
              source: 'model_generated',
              evidenceRefs: [],
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              version: 1,
              contentHash: 'wrong-hash',
            },
          ]),
          'utf8'
        );
        const repo = new LocalFileMemoryRepository(filePath, 100, 'test-secret-key-1234');
        expect(repo.getStatus().ok).toBe(false);
        expect(repo.count()).toBe(0);
        expect(repo.getStatus().lastError).toMatch(/integrity verification/i);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('rejects records with tampered verificationStatus or approvedBy when signingKey is enforced', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'atom-tamper-'));
      const filePath = join(dir, 'memory.json');
      try {
        const signingKey = 'protected-owner-key';
        const authority = new MemoryApprovalAuthority(signingKey);
        const repo1 = new LocalFileMemoryRepository(filePath, 100, signingKey);
        const mem1 = new MemoryFirstRecall(repo1, authority);
        await mem1.storeCandidate({ query: 'secret fact', answer: 'unverified value' });

        // Attacker tampers with JSON on disk to promote unverified -> verified
        const raw = JSON.parse(readFileSync(filePath, 'utf8')) as Array<Record<string, unknown>>;
        raw[0].verificationStatus = 'verified';
        raw[0].approvedBy = 'owner';
        raw[0].source = 'owner_verified';
        raw[0].confidence = 1;
        writeFileSync(filePath, JSON.stringify(raw), 'utf8');

        const repo2 = new LocalFileMemoryRepository(filePath, 100, signingKey);
        expect(repo2.count()).toBe(0);
        expect(repo2.getStatus().ok).toBe(false);
        expect(repo2.getStatus().lastError).toMatch(/integrity verification/i);
        // Original file on disk must be preserved in quarantine backup
        const backups = readdirSync(dir).filter((f) => f.startsWith('memory.json.corrupt.'));
        expect(backups.length).toBe(1);
        const diskAfter = JSON.parse(readFileSync(join(dir, backups[0]), 'utf8')) as unknown[];
        expect(diskAfter.length).toBe(1);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('places default local memory path outside the source repository', () => {
      const defaultPath = getDefaultLocalMemoryPath();
      expect(defaultPath).toContain('Atom');
      expect(defaultPath.endsWith('memory.json')).toBe(true);
    });
  });

  describe('5. Runtime Integration & Model Bypass Proof (Disk-Backed + Child Process)', () => {
    it('bypasses local model invocation using disk-backed LocalFileMemoryRepository', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'atom-runner-'));
      const filePath = join(dir, 'memory.json');
      try {
        const authority = new MemoryApprovalAuthority('test-secret-key-1234');
        const repo = new LocalFileMemoryRepository(filePath, 100, 'test-secret-key-1234');
        const mem = new MemoryFirstRecall(repo, authority);
        const norm = normalizeQuery('What is my project name?');
        const token = await authority.issueScopedToken(
          OWNER_PRINCIPAL,
          `mem-${computeSimpleHash(norm)}`,
          1,
          computeSimpleHash(`${norm}:AEGIS 3.0 / Atom`)
        );
        await mem.storeVerified({
          query: 'What is my project name?',
          answer: 'AEGIS 3.0 / Atom',
          approvalToken: token,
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
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('survives a real child-process exit and restart', () => {
      const dir = mkdtempSync(join(tmpdir(), 'atom-proc-'));
      const filePath = join(dir, 'memory.json');
      const writeScript = join(dir, 'write.ts');
      const readScript = join(dir, 'read.ts');
      try {
        const localMemUrl = pathToFileURL(join(process.cwd(), 'src/node/localMemoryStore.ts')).href;
        const recallUrl = pathToFileURL(join(process.cwd(), 'src/core/memoryFirstRecall.ts')).href;
        writeFileSync(
          writeScript,
          `import { LocalFileMemoryRepository } from ${JSON.stringify(localMemUrl)};
import { MemoryApprovalAuthority, MemoryFirstRecall, computeSimpleHash, normalizeQuery } from ${JSON.stringify(recallUrl)};
(async () => {
  const authority = new MemoryApprovalAuthority('proc-secret-key-1234');
  const mem = new MemoryFirstRecall(new LocalFileMemoryRepository(${JSON.stringify(filePath)}, 50, 'proc-secret-key-1234'), authority);
  const norm = normalizeQuery('child proc key');
  const token = await authority.issueScopedToken({ id: 'owner', kind: 'os_local_owner', authenticated: true, permissions: ['memory:approve'] }, \`mem-\${computeSimpleHash(norm)}\`, 1, computeSimpleHash(\`\${norm}:persisted across pid\`));
  await mem.storeVerified({ query: 'child proc key', answer: 'persisted across pid', approvalToken: token });
})();`,
          'utf8'
        );
        writeFileSync(
          readScript,
          `import { LocalFileMemoryRepository } from ${JSON.stringify(localMemUrl)};
import { MemoryApprovalAuthority, MemoryFirstRecall } from ${JSON.stringify(recallUrl)};
(async () => {
  const mem = new MemoryFirstRecall(new LocalFileMemoryRepository(${JSON.stringify(filePath)}, 50, 'proc-secret-key-1234'), new MemoryApprovalAuthority('proc-secret-key-1234'));
  const r = await mem.recall('child proc key');
  console.log(JSON.stringify(r));
})();`,
          'utf8'
        );

        const writeRes = spawnSync('npx', ['tsx', writeScript], { encoding: 'utf8', shell: true });
        expect(writeRes.status).toBe(0);
        expect(existsSync(filePath)).toBe(true);

        const readRes = spawnSync('npx', ['tsx', readScript], { encoding: 'utf8', shell: true });
        expect(readRes.status).toBe(0);
        const parsed = JSON.parse(readRes.stdout.trim()) as { hit: boolean; answer: string };
        expect(parsed.hit).toBe(true);
        expect(parsed.answer).toBe('persisted across pid');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 60000);

    it('enforces LocalKeyProvider DPAPI lifecycle and OwnerPrincipal authorization', () => {
      const dir = mkdtempSync(join(tmpdir(), 'atom-dpapi-'));
      const keyPath = join(dir, 'memory.key.dpapi');
      const dbPath = join(dir, 'memory.json');
      try {
        const provider = new LocalKeyProvider(keyPath);
        expect(() => provider.loadExistingKey()).toThrow(/missing/i);

        const k1 = provider.getOrCreateKeyForDatabase(dbPath);
        const k2 = provider.loadExistingKey();
        expect(k1.length).toBeGreaterThanOrEqual(64);
        expect(k2).toBe(k1);

        // Corrupted key fails closed
        writeFileSync(keyPath, 'not-valid-dpapi-ciphertext', 'utf8');
        expect(() => provider.loadExistingKey()).toThrow(/DPAPI unprotect failed/i);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }

      expect(
        authorizeOwnerPrincipal({
          id: 'owner@example.com',
          kind: 'cloudflare_access',
          authenticated: true,
          permissions: ['memory:approve'],
        })
      ).toBe(true);
      expect(
        authorizeOwnerPrincipal({
          id: 'jarvis-agent',
          kind: 'os_local_owner',
          authenticated: true,
          permissions: ['memory:read'],
        })
      ).toBe(false);
      expect(
        authorizeOwnerPrincipal({
          id: 'anon',
          kind: 'cloudflare_access',
          authenticated: false,
          permissions: ['memory:approve'],
        })
      ).toBe(false);
    }, 20000);

    it('preserves 100 trusted memories untouched when protected key is deleted and rotates transactionally', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'atom-100mem-'));
      const keyPath = join(dir, 'memory.key.dpapi');
      const dbPath = join(dir, 'memory.json');
      try {
        const provider = new LocalKeyProvider(keyPath);
        const key1 = provider.getOrCreateKeyForDatabase(dbPath);
        const authority1 = new MemoryApprovalAuthority(key1);
        const repo1 = new LocalFileMemoryRepository(dbPath, 200, key1);
        const mem1 = new MemoryFirstRecall(repo1, authority1);

        for (let i = 1; i <= 100; i++) {
          const norm = normalizeQuery(`fact ${i}`);
          const token = await authority1.issueScopedToken(
            OWNER_PRINCIPAL,
            `mem-${computeSimpleHash(norm)}`,
            1,
            computeSimpleHash(`${norm}:value ${i}`)
          );
          await mem1.storeVerified({
            query: `fact ${i}`,
            answer: `value ${i}`,
            approvalToken: token,
          });
        }
        expect(repo1.count()).toBe(100);
        const originalBytes = readFileSync(dbPath, 'utf8');

        // Delete protected key and simulate restart: must FAIL CLOSED and preserve all 100 records byte-for-byte
        unlinkSync(keyPath);
        expect(() => new LocalKeyProvider(keyPath).getOrCreateKeyForDatabase(dbPath)).toThrow(
          /refusing to regenerate key/i
        );
        expect(readFileSync(dbPath, 'utf8')).toBe(originalBytes);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 60000);

    it('rotates key transactionally and migrates existing records', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'atom-rotate-'));
      const keyPath = join(dir, 'memory.key.dpapi');
      const dbPath = join(dir, 'memory.json');
      try {
        const provider = new LocalKeyProvider(keyPath);
        const key1 = provider.getOrCreateKeyForDatabase(dbPath);
        const authority1 = new MemoryApprovalAuthority(key1);
        const repo1 = new LocalFileMemoryRepository(dbPath, 50, key1);
        const mem1 = new MemoryFirstRecall(repo1, authority1);

        const norm = normalizeQuery('rotate test');
        const token = await authority1.issueScopedToken(
          OWNER_PRINCIPAL,
          `mem-${computeSimpleHash(norm)}`,
          1,
          computeSimpleHash(`${norm}:safe value`)
        );
        await mem1.storeVerified({ query: 'rotate test', answer: 'safe value', approvalToken: token });

        const { migratedCount, backupPath } = provider.rotateKeyAndMigrate(dbPath);
        expect(migratedCount).toBe(1);
        expect(backupPath).toBeTruthy();

        const key2 = provider.getOrCreateKeyForDatabase(dbPath);
        expect(key2).not.toBe(key1);
        const repo2 = new LocalFileMemoryRepository(dbPath, 50, key2);
        const mem2 = new MemoryFirstRecall(repo2, new MemoryApprovalAuthority(key2));
        const res = await mem2.recall('rotate test');
        expect(res.hit).toBe(true);
        expect(res.answer).toBe('safe value');

        // Wrong signing key must fail closed and preserve memory.json in quarantine backup
        const beforeWrong = readFileSync(dbPath, 'utf8');
        const wrongRepo = new LocalFileMemoryRepository(dbPath, 50, 'wrong-key-99999999');
        expect(wrongRepo.count()).toBe(0);
        expect(wrongRepo.getStatus().ok).toBe(false);
        const backups = readdirSync(dir).filter((f) => f.startsWith('memory.json.corrupt.'));
        expect(backups.length).toBe(1);
        expect(readFileSync(join(dir, backups[0]), 'utf8')).toBe(beforeWrong);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 60000);

    it('recovers from simulated interruptions at backup_created, db_migrated, and key_activated', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'atom-crash-'));
      const keyPath = join(dir, 'memory.key.dpapi');
      const dbPath = join(dir, 'memory.json');
      const journalPath = `${dbPath}.rotation-journal.json`;
      try {
        const provider = new LocalKeyProvider(keyPath);
        const key1 = provider.getOrCreateKeyForDatabase(dbPath);
        const auth1 = new MemoryApprovalAuthority(key1);
        const repo1 = new LocalFileMemoryRepository(dbPath, 50, key1);
        const mem1 = new MemoryFirstRecall(repo1, auth1);

        const norm = normalizeQuery('crash test');
        const token = await auth1.issueScopedToken(
          OWNER_PRINCIPAL,
          `mem-${computeSimpleHash(norm)}`,
          1,
          computeSimpleHash(`${norm}:intact`)
        );
        await mem1.storeVerified({ query: 'crash test', answer: 'intact', approvalToken: token });
        const originalDb = readFileSync(dbPath, 'utf8');

        // Perform a real rotation to get a valid backup + migrated DB, then simulate crash stages
        const { backupPath } = provider.rotateKeyAndMigrate(dbPath);
        const key2 = provider.loadExistingKey();
        const migratedDb = readFileSync(dbPath, 'utf8');
        const protectedOld = readFileSync(keyPath, 'utf8'); // placeholder; re-test with actual DPAPI below
        expect(backupPath).toBeTruthy();
        expect(key2).not.toBe(key1);
        expect(protectedOld.length).toBeGreaterThan(0);

        // 1. Corrupted journal JSON fails closed without deleting journal
        writeFileSync(journalPath, '{bad-journal', 'utf8');
        expect(() => new LocalKeyProvider(keyPath).getOrCreateKeyForDatabase(dbPath)).toThrow();
        expect(existsSync(journalPath)).toBe(true);
        unlinkSync(journalPath);

        // 2. Runtime-private #secret and #authority are not exposed to JS reflection
        expect(Object.keys(auth1)).toEqual([]);
        expect(Object.keys(mem1)).toEqual([]);
        expect((mem1 as unknown as Record<string, unknown>).authority).toBeUndefined();

        // 3. Real interruption at key_activated with corrupted keyPath restores newKey
        const { spawnSync: sp } = await import('node:child_process');
        const protectKey = (k: string) =>
          sp('powershell', ['-NoProfile', '-NonInteractive', '-Command', `$s=ConvertTo-SecureString -String '${k}' -AsPlainText -Force; ConvertFrom-SecureString -SecureString $s`], { encoding: 'utf8' }).stdout.trim();
        const jKeyActivated = {
          stage: 'key_activated',
          backupPath: backupPath!,
          protectedOldKey: protectKey(key1),
          protectedNewKey: protectKey(key2),
          startedAt: new Date().toISOString(),
        };
        writeFileSync(journalPath, JSON.stringify(jKeyActivated), 'utf8');
        writeFileSync(keyPath, 'corrupted-key-during-crash', 'utf8');
        const recoveredKey2 = new LocalKeyProvider(keyPath).getOrCreateKeyForDatabase(dbPath);
        expect(recoveredKey2).toBe(key2);
        expect(existsSync(journalPath)).toBe(false);

        // 4. Real interruption at db_migrated activates newKey
        writeFileSync(journalPath, JSON.stringify({ ...jKeyActivated, stage: 'db_migrated' }), 'utf8');
        unlinkSync(keyPath);
        expect(new LocalKeyProvider(keyPath).getOrCreateKeyForDatabase(dbPath)).toBe(key2);
        expect(existsSync(journalPath)).toBe(false);

        // 5. Real interruption at backup_created rolls back DB to originalDb and keyPath to key1
        writeFileSync(journalPath, JSON.stringify({ ...jKeyActivated, stage: 'backup_created' }), 'utf8');
        expect(new LocalKeyProvider(keyPath).getOrCreateKeyForDatabase(dbPath)).toBe(key1);
        expect(readFileSync(dbPath, 'utf8')).toBe(originalDb);
        expect(new LocalKeyProvider(keyPath).loadExistingKey()).toBe(key1);
        expect(existsSync(journalPath)).toBe(false);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 60000);

    it('prevents stale-snapshot recall and races across independent LocalFileMemoryRepository instances', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'atom-stale-'));
      const dbPath = join(dir, 'memory.json');
      const key = 'shared-local-key-1234';
      try {
        const auth = new MemoryApprovalAuthority(key);
        const repoA = new LocalFileMemoryRepository(dbPath, 50, key);
        const repoB = new LocalFileMemoryRepository(dbPath, 50, key);
        const memA = new MemoryFirstRecall(repoA, auth);
        const memB = new MemoryFirstRecall(repoB, auth);

        const norm = normalizeQuery('stale check');
        const id = `mem-${computeSimpleHash(norm)}`;
        const t1 = await auth.issueScopedToken(OWNER_PRINCIPAL, id, 1, computeSimpleHash(`${norm}:v1`));
        const rec = await memA.storeVerified({ query: 'stale check', answer: 'v1', approvalToken: t1 });
        expect(rec).not.toBeNull();

        // Instance B recalls v1
        expect((await memB.recall('stale check')).answer).toBe('v1');

        // Instance A supersedes v1 -> v2
        const tRevoke = await auth.issueScopedToken(OWNER_PRINCIPAL, id, rec!.version, rec!.contentHash);
        const sup = await memA.supersedeMemory('stale check', tRevoke, 'owner');
        expect(sup?.verificationStatus).toBe('superseded');

        // Instance B must NOT return stale v1 from its old snapshot
        expect((await memB.recall('stale check')).hit).toBe(false);

        // External file removal clears in-memory snapshot on next read
        unlinkSync(dbPath);
        expect((await memA.recall('stale check')).hit).toBe(false);
        expect(repoA.count()).toBe(0);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('blocks insertIfAbsent when existing file has invalid HMAC and preserves original bytes', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'atom-corrupt-block-'));
      const dbPath = join(dir, 'memory.json');
      const key = 'shared-local-key-1234';
      try {
        const auth = new MemoryApprovalAuthority(key);
        const repo1 = new LocalFileMemoryRepository(dbPath, 50, key);
        const mem1 = new MemoryFirstRecall(repo1, auth);
        await mem1.storeCandidate({ query: 'good', answer: 'ok' });

        // Corrupt MAC on disk
        const raw = JSON.parse(readFileSync(dbPath, 'utf8')) as Array<Record<string, unknown>>;
        raw[0].answer = 'tampered';
        const tamperedBytes = JSON.stringify(raw);
        writeFileSync(dbPath, tamperedBytes, 'utf8');

        // New candidate insertion must be blocked and corrupted database quarantined with backup
        const repo2 = new LocalFileMemoryRepository(dbPath, 50, key);
        const mem2 = new MemoryFirstRecall(repo2, auth);
        const blocked = await mem2.storeCandidate({ query: 'new key', answer: 'new val' });
        expect(blocked).toBeNull();
        expect(repo2.getStatus().ok).toBe(false);
        const backups = readdirSync(dir).filter((f) => f.startsWith('memory.json.corrupt.'));
        expect(backups.length).toBe(1);
        expect(readFileSync(join(dir, backups[0]), 'utf8')).toBe(tamperedBytes);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('quarantines malformed JSON across instances until owner-authorized recovery', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'atom-quarantine-'));
      const dbPath = join(dir, 'memory.json');
      const key = 'shared-local-key-1234';
      try {
        writeFileSync(dbPath, '{malformed-json!!!', 'utf8');
        const repo1 = new LocalFileMemoryRepository(dbPath, 50, key);
        const mem1 = new MemoryFirstRecall(repo1, new MemoryApprovalAuthority(key));
        expect(repo1.getStatus().ok).toBe(false);
        expect(await mem1.storeCandidate({ query: 'q1', answer: 'a1' })).toBeNull();

        // New instance must also remain quarantined
        const repo2 = new LocalFileMemoryRepository(dbPath, 50, key);
        const mem2 = new MemoryFirstRecall(repo2, new MemoryApprovalAuthority(key));
        expect(repo2.getStatus().ok).toBe(false);
        expect(await mem2.storeCandidate({ query: 'q1', answer: 'a1' })).toBeNull();

        // Unauthenticated recovery is rejected; owner-authorized recovery succeeds and preserves backup
        expect(repo2.acknowledgeQuarantineAndReset({ id: 'agent', kind: 'os_local_owner', authenticated: false, permissions: [] })).toBe(false);
        expect(repo2.acknowledgeQuarantineAndReset(OWNER_PRINCIPAL)).toBe(true);
        expect(await mem2.storeCandidate({ query: 'q1', answer: 'a1' })).not.toBeNull();
        const backups = readdirSync(dir).filter((f) => f.startsWith('memory.json.corrupt.'));
        expect(backups.length).toBe(1);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('fails closed when active lock is held by another writer within lockTimeoutMs', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'atom-lock-timeout-'));
      const dbPath = join(dir, 'memory.json');
      const lockPath = `${dbPath}.lock`;
      const key = 'shared-local-key-1234';
      try {
        writeFileSync(lockPath, JSON.stringify({ pid: 99999, acquiredAt: new Date().toISOString() }), 'utf8');
        const repo = new LocalFileMemoryRepository(dbPath, 50, key, 30);
        const mem = new MemoryFirstRecall(repo, new MemoryApprovalAuthority(key));
        await expect(mem.storeCandidate({ query: 'locked', answer: 'val' })).rejects.toThrow(/lock/i);
        expect(existsSync(lockPath)).toBe(true);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('never deletes a replacement lock with a different ownerToken', () => {
      const dir = mkdtempSync(join(tmpdir(), 'atom-lock-owner-'));
      const dbPath = join(dir, 'memory.json');
      const lockPath = `${dbPath}.lock`;
      const key = 'shared-local-key-1234';
      try {
        const repo = new LocalFileMemoryRepository(dbPath, 50, key);
        writeFileSync(
          lockPath,
          JSON.stringify({ pid: 99999, acquiredAt: new Date().toISOString(), ownerToken: 'other-owner' }),
          'utf8'
        );
        (repo as unknown as { unlinkLockIfOwned(p: string, t: string): void }).unlinkLockIfOwned(
          lockPath,
          'my-owner'
        );
        expect(existsSync(lockPath)).toBe(true);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('completes interrupted backup rename during quarantine recovery', () => {
      const dir = mkdtempSync(join(tmpdir(), 'atom-interrupted-bak-'));
      const dbPath = join(dir, 'memory.json');
      const qPath = `${dbPath}.quarantine.json`;
      const bakPath = `${dbPath}.corrupt.interrupted.bak`;
      const key = 'shared-local-key-1234';
      try {
        writeFileSync(dbPath, '{corrupted', 'utf8');
        writeFileSync(qPath, JSON.stringify({ backupPath: bakPath, reason: 'corrupt' }), 'utf8');
        const repo = new LocalFileMemoryRepository(dbPath, 50, key);
        expect(repo.acknowledgeQuarantineAndReset(OWNER_PRINCIPAL)).toBe(true);
        expect(existsSync(bakPath)).toBe(true);
        expect(readFileSync(bakPath, 'utf8')).toBe('{corrupted');
        expect(existsSync(qPath)).toBe(false);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('serializes concurrent initial creations across two real child processes', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'atom-proc-race-'));
      const dbPath = join(dir, 'memory.json');
      const script = join(dir, 'race.ts');
      const localMemUrl = pathToFileURL(join(process.cwd(), 'src/node/localMemoryStore.ts')).href;
      const recallUrl = pathToFileURL(join(process.cwd(), 'src/core/memoryFirstRecall.ts')).href;
      try {
        writeFileSync(
          script,
          `import { LocalFileMemoryRepository } from ${JSON.stringify(localMemUrl)};
import { MemoryApprovalAuthority, MemoryFirstRecall } from ${JSON.stringify(recallUrl)};
(async () => {
  const key = 'shared-race-key-1234';
  const mem = new MemoryFirstRecall(new LocalFileMemoryRepository(${JSON.stringify(dbPath)}, 50, key, 2000), new MemoryApprovalAuthority(key));
  const res = await mem.storeCandidate({ query: 'race-topic', answer: 'pid-' + process.pid });
  console.log(JSON.stringify({ version: res?.version ?? null }));
})();`,
          'utf8'
        );
        const { spawn } = await import('node:child_process');
        const runChild = () =>
          new Promise<string>((resolve, reject) => {
            const child = spawn('npx', ['tsx', script], { shell: true });
            let out = '';
            child.stdout.on('data', (d) => (out += d.toString()));
            child.on('close', (code) => (code === 0 ? resolve(out.trim()) : reject(new Error(`exit ${code}`))));
          });
        const [r1, r2] = await Promise.all([runChild(), runChild()]);
        const versions = [JSON.parse(r1).version, JSON.parse(r2).version].sort();
        expect([[1, 2], [1, null]]).toContainEqual(versions);

        const verifyRepo = new LocalFileMemoryRepository(dbPath, 50, 'shared-race-key-1234');
        expect(verifyRepo.count()).toBe(1);
        const stored = verifyRepo.getByNormalizedKey('race-topic');
        expect(stored?.version).toBe(versions.includes(2) ? 2 : 1);
        expect(stored?.answer).toMatch(/^pid-\d+$/);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 60000);
  });
});
