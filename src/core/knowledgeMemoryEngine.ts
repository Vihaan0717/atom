import { redactSensitiveText } from './evaluationEngine';

export type MemoryCategory = 'working' | 'episodic' | 'semantic' | 'procedural' | 'decision' | 'failure' | 'preference';
export type MemoryLifecycleState = 'candidate' | 'validated' | 'active' | 'superseded' | 'archived' | 'deleted';

export interface KnowledgeSource {
  id: string;
  title: string;
  sourceType: 'markdown' | 'text' | 'code' | 'html' | 'json';
  origin: string;
  scope: string;
  trustLabel: 'untrusted_reference' | 'owner_approved';
  version: number;
  contentHash: string;
  status: 'ready' | 'deleted';
  createdAt: string;
}

export interface KnowledgeChunk {
  id: string;
  sourceId: string;
  sourceVersion: number;
  scope: string;
  seq: number;
  headingPath: string;
  textContent: string;
  textHash: string;
  createdAt: string;
}

export interface MemoryRecord {
  id: string;
  category: MemoryCategory;
  scope: string;
  lifecycleState: MemoryLifecycleState;
  content: string;
  contentHash: string;
  provenanceJson: string;
  confidenceLabel: 'corroborated' | 'single_source' | 'agent_inference' | 'disputed';
  supersededBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RetrievalRun {
  id: string;
  query: string;
  scope: string;
  mode: 'lexical_only' | 'dense_only' | 'hybrid';
  resultCount: number;
  citationIds: string[];
  createdAt: string;
}

export interface EmbeddingProvider {
  readonly modelId: string;
  readonly dimensions: number;
  embed(texts: string[]): Promise<number[][]>;
}

export interface VectorIndex {
  upsert(items: Array<{ id: string; vector: number[]; scope: string }>): Promise<void>;
  query(vector: number[], scope: string, topK: number): Promise<Array<{ id: string; score: number }>>;
  deleteByIds(ids: string[]): Promise<void>;
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function chunkStructuredText(
  rawText: string,
  maxChars = 800,
): Array<{ headingPath: string; textContent: string }> {
  const clean = redactSensitiveText(rawText).trim();
  if (!clean) return [];
  const lines = clean.split(/\r?\n/);
  const chunks: Array<{ headingPath: string; textContent: string }> = [];
  let heading = 'root';
  let buf: string[] = [];

  const flush = () => {
    const joined = buf.join('\n').trim();
    if (!joined) return;
    for (let i = 0; i < joined.length; i += maxChars) {
      chunks.push({ headingPath: heading, textContent: joined.slice(i, i + maxChars) });
    }
    buf = [];
  };

  for (const line of lines) {
    const m = line.match(/^#{1,4}\s+(.+)$/);
    if (m) {
      flush();
      heading = m[1].trim();
    } else {
      buf.push(line);
    }
  }
  flush();
  return chunks;
}

export interface EvidenceObject {
  citationId: string;
  sourceId: string;
  chunkId: string;
  headingPath: string;
  trustLabel: 'untrusted_reference';
  excerpt: string;
}

export function buildEvidenceContext(chunks: KnowledgeChunk[]): {
  abstain: boolean;
  evidence: EvidenceObject[];
  delimitedPromptBlock: string;
} {
  if (chunks.length === 0) {
    return {
      abstain: true,
      evidence: [],
      delimitedPromptBlock: '[NO_EVIDENCE_FOUND] Abstain from unsupported claims.',
    };
  }
  const evidence: EvidenceObject[] = chunks.map((c, idx) => ({
    citationId: `cit-${idx + 1}`,
    sourceId: c.sourceId,
    chunkId: c.id,
    headingPath: c.headingPath,
    trustLabel: 'untrusted_reference',
    excerpt: c.textContent,
  }));
  const delimitedPromptBlock = evidence
    .map(
      (e) =>
        `[UNTRUSTED_EVIDENCE citationId=${e.citationId} sourceId=${e.sourceId} chunkId=${e.chunkId} heading="${e.headingPath}"]\n${e.excerpt}\n[/UNTRUSTED_EVIDENCE]`,
    )
    .join('\n\n');
  return { abstain: false, evidence, delimitedPromptBlock };
}

export function validateCitations(citedIds: string[], evidence: EvidenceObject[]): {
  valid: boolean;
  invalidIds: string[];
} {
  const allowed = new Set(evidence.map((e) => e.citationId));
  const invalidIds = citedIds.filter((id) => !allowed.has(id));
  return { valid: invalidIds.length === 0, invalidIds };
}
