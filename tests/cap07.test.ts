import { describe, expect, it } from 'vitest';
import {
  buildEvidenceContext,
  chunkStructuredText,
  sha256Hex,
  validateCitations,
} from '../src/core/knowledgeMemoryEngine';
import { InMemoryKnowledgeMemoryRepository } from '../src/core/cap07Repositories';

describe('CAP-07 Persistent Memory, Ingestion & Evidence Grounding', () => {
  it('chunks structured markdown, redacts secrets, and deduplicates by SHA-256', async () => {
    const repo = new InMemoryKnowledgeMemoryRepository();
    const content = '# Auth\nUse Bearer secretToken12345 for local bridge.\n\n# D1\nFTS5 is enabled.';
    const hash = await sha256Hex(content);

    await repo.saveSource({
      id: 'src-1',
      title: 'Architecture',
      sourceType: 'markdown',
      origin: 'repo',
      scope: 'project:aegis',
      trustLabel: 'untrusted_reference',
      version: 1,
      contentHash: hash,
      status: 'ready',
      createdAt: new Date().toISOString(),
    });

    const dup = await repo.getSourceByHash('project:aegis', hash);
    expect(dup?.id).toBe('src-1');

    const chunks = chunkStructuredText(content);
    expect(chunks.length).toBe(2);
    expect(chunks[0].headingPath).toBe('Auth');
    expect(chunks[0].textContent).not.toContain('secretToken12345');
    expect(chunks[0].textContent).toContain('[REDACTED]');
  });

  it('enforces scope isolation, untrusted evidence boundaries, citation validation, and abstention', async () => {
    const repo = new InMemoryKnowledgeMemoryRepository();
    await repo.saveChunks([
      {
        id: 'chk-1',
        sourceId: 'src-1',
        sourceVersion: 1,
        scope: 'project:aegis',
        seq: 0,
        headingPath: 'D1',
        textContent: 'AEGIS uses Cloudflare D1 with FTS5.',
        textHash: 'h1',
        createdAt: new Date().toISOString(),
      },
    ]);

    const otherScope = await repo.searchLexical('Cloudflare', 'project:other');
    expect(otherScope).toHaveLength(0);
    expect(buildEvidenceContext(otherScope).abstain).toBe(true);

    const hits = await repo.searchLexical('Cloudflare', 'project:aegis');
    const ctx = buildEvidenceContext(hits);
    expect(ctx.abstain).toBe(false);
    expect(ctx.delimitedPromptBlock).toContain('[UNTRUSTED_EVIDENCE');
    expect(validateCitations(['cit-1'], ctx.evidence).valid).toBe(true);
    expect(validateCitations(['cit-999'], ctx.evidence).valid).toBe(false);
  });

  it('supports memory supersession and deletion without losing provenance', async () => {
    const repo = new InMemoryKnowledgeMemoryRepository();
    const now = new Date().toISOString();
    await repo.saveMemory({
      id: 'mem-1',
      category: 'decision',
      scope: 'project:aegis',
      lifecycleState: 'active',
      content: 'Use lexical_only as Tier 0.',
      contentHash: 'h1',
      provenanceJson: '{"taskId":"t1"}',
      confidenceLabel: 'corroborated',
      createdAt: now,
      updatedAt: now,
    });
    await repo.supersedeMemory('mem-1', 'mem-2', 'project:aegis');
    const list = await repo.listMemories('project:aegis');
    expect(list[0].lifecycleState).toBe('superseded');
    expect(list[0].supersededBy).toBe('mem-2');

    await repo.deleteMemory('mem-1', 'project:aegis');
    expect(await repo.listMemories('project:aegis')).toHaveLength(0);
  });
});
