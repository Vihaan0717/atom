import { redactSensitiveText } from './evaluationEngine';

export type MemoryCategory = 'working' | 'episodic' | 'semantic' | 'procedural' | 'decision' | 'failure' | 'preference';
export type MemoryLifecycleState = 'candidate' | 'validated' | 'active' | 'superseded' | 'archived' | 'deleted';

// ─── Retrieval mode ───────────────────────────────────────────────────────────
export type RetrievalMode = 'lexical_only' | 'dense_only' | 'hybrid' | 'hybrid_reranked';

// ─── Retrieval result ─────────────────────────────────────────────────────────
export interface RetrievalResult {
  chunks: KnowledgeChunk[];
  mode: RetrievalMode;
  degraded: boolean;
  degradationReason?: string;
  providerIds: string[];
  retrievalRunId: string;
}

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

// ─── Chunk-level status ───────────────────────────────────────────────────────
// Chunks whose source_version < current active version are considered stale.
// We rely on the join filter WHERE ks.status='ready' to exclude deleted sources.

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
  mode: RetrievalMode;
  resultCount: number;
  citationIds: string[];
  createdAt: string;
}

// ─── Embedding & Vector interfaces ────────────────────────────────────────────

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

// ─── NullEmbeddingProvider ────────────────────────────────────────────────────
// Used when no Vectorize/AI binding is provisioned. Always throws BLOCKED_CONFIGURATION.
export class NullEmbeddingProvider implements EmbeddingProvider {
  readonly modelId = 'null';
  readonly dimensions = 0;
  async embed(_texts: string[]): Promise<number[][]> {
    throw new Error('BLOCKED_CONFIGURATION: No embedding provider is configured.');
  }
}

// ─── VectorSearchStore interface ──────────────────────────────────────────────
export interface VectorSearchStore {
  upsertChunks(chunks: KnowledgeChunk[], vectors: number[][]): Promise<void>;
  queryByVector(vector: number[], scope: string, topK: number): Promise<Array<{ chunkId: string; score: number }>>;
  deleteChunksByIds(ids: string[]): Promise<void>;
}

// ─── NullVectorSearchStore ────────────────────────────────────────────────────
export class NullVectorSearchStore implements VectorSearchStore {
  async upsertChunks(_chunks: KnowledgeChunk[], _vectors: number[][]): Promise<void> {
    throw new Error('BLOCKED_CONFIGURATION: No vector index is configured.');
  }
  async queryByVector(_vector: number[], _scope: string, _topK: number): Promise<Array<{ chunkId: string; score: number }>> {
    throw new Error('BLOCKED_CONFIGURATION: No vector index is configured.');
  }
  async deleteChunksByIds(_ids: string[]): Promise<void> {
    throw new Error('BLOCKED_CONFIGURATION: No vector index is configured.');
  }
}

// ─── Lexical search interface ─────────────────────────────────────────────────
export interface LexicalSearchProvider {
  searchLexical(query: string, scope: string, limit?: number): Promise<KnowledgeChunk[]>;
}

// ─── RRF fusion ───────────────────────────────────────────────────────────────
// Reciprocal Rank Fusion: score = Σ 1 / (k + rank_i), k=60 is the standard default.
export function rrfFuse(
  lexicalChunks: KnowledgeChunk[],
  denseResults: Array<{ chunkId: string; score: number }>,
  allChunks: Map<string, KnowledgeChunk>,
  k = 60,
): KnowledgeChunk[] {
  const scores = new Map<string, number>();

  for (let i = 0; i < lexicalChunks.length; i++) {
    const id = lexicalChunks[i].id;
    scores.set(id, (scores.get(id) ?? 0) + 1 / (k + i + 1));
  }
  for (let i = 0; i < denseResults.length; i++) {
    const id = denseResults[i].chunkId;
    scores.set(id, (scores.get(id) ?? 0) + 1 / (k + i + 1));
  }

  const sortedIds = [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);

  return sortedIds.map((id) => allChunks.get(id)).filter(Boolean) as KnowledgeChunk[];
}

// ─── HybridRetrievalService ───────────────────────────────────────────────────
export interface HybridRetrievalOptions {
  query: string;
  scope: string;
  limit?: number;
  memoryEnabled?: boolean;
  timeoutMs?: number;
}

export class HybridRetrievalService {
  constructor(
    private readonly lexical: LexicalSearchProvider,
    private readonly embedding?: EmbeddingProvider,
    private readonly vectorStore?: VectorSearchStore,
    private readonly chunkLoader?: (ids: string[]) => Promise<KnowledgeChunk[]>,
  ) {}

  get isVectorAvailable(): boolean {
    return !!(
      this.embedding &&
      !(this.embedding instanceof NullEmbeddingProvider) &&
      this.vectorStore &&
      !(this.vectorStore instanceof NullVectorSearchStore)
    );
  }

  async retrieve(opts: HybridRetrievalOptions): Promise<RetrievalResult> {
    const limit = opts.limit ?? 5;
    const retrievalRunId = `rr-${crypto.randomUUID()}`;

    if (opts.memoryEnabled === false) {
      return {
        chunks: [],
        mode: 'lexical_only',
        degraded: false,
        providerIds: [],
        retrievalRunId,
      };
    }

    // Lexical search always runs
    let lexicalChunks: KnowledgeChunk[] = [];
    try {
      lexicalChunks = await this.lexical.searchLexical(opts.query, opts.scope, limit);
    } catch (err) {
      return {
        chunks: [],
        mode: 'lexical_only',
        degraded: true,
        degradationReason: `Lexical search failed: ${(err as Error).message}`,
        providerIds: [],
        retrievalRunId,
      };
    }

    if (!this.isVectorAvailable) {
      return {
        chunks: lexicalChunks,
        mode: 'lexical_only',
        degraded: false,
        providerIds: ['fts5-bm25'],
        retrievalRunId,
      };
    }

    // Dense search with timeout fallback
    let denseResults: Array<{ chunkId: string; score: number }> = [];
    let degraded = false;
    let degradationReason: string | undefined;

    try {
      const timeoutMs = opts.timeoutMs ?? 3000;
      const densePromise = (async () => {
        const vectors = await this.embedding!.embed([opts.query]);
        return this.vectorStore!.queryByVector(vectors[0], opts.scope, limit);
      })();

      const raceResult = await Promise.race([
        densePromise,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
      ]);

      if (raceResult === null) {
        degraded = true;
        degradationReason = 'Dense retrieval timed out; falling back to lexical only.';
      } else {
        denseResults = raceResult;
      }
    } catch (err) {
      degraded = true;
      degradationReason = `Dense retrieval failed: ${(err as Error).message}`;
    }

    if (degraded || denseResults.length === 0) {
      return {
        chunks: lexicalChunks,
        mode: 'lexical_only',
        degraded,
        degradationReason,
        providerIds: ['fts5-bm25'],
        retrievalRunId,
      };
    }

    // Build chunk map for RRF
    const chunkMap = new Map<string, KnowledgeChunk>(lexicalChunks.map((c) => [c.id, c]));
    if (this.chunkLoader) {
      const denseIds = denseResults.map((r) => r.chunkId).filter((id) => !chunkMap.has(id));
      if (denseIds.length > 0) {
        const loaded = await this.chunkLoader(denseIds);
        for (const c of loaded) chunkMap.set(c.id, c);
      }
    }

    const fused = rrfFuse(lexicalChunks, denseResults, chunkMap).slice(0, limit);
    return {
      chunks: fused,
      mode: 'hybrid',
      degraded: false,
      providerIds: ['fts5-bm25', this.embedding!.modelId],
      retrievalRunId,
    };
  }
}

// ─── Token-budget evidence builder ───────────────────────────────────────────
export function buildBudgetedEvidenceContext(
  chunks: KnowledgeChunk[],
  maxChars = 2000,
): ReturnType<typeof buildEvidenceContext> {
  let budget = maxChars;
  const selected: KnowledgeChunk[] = [];
  for (const c of chunks) {
    if (c.textContent.length <= budget) {
      selected.push(c);
      budget -= c.textContent.length;
    }
    if (budget <= 0) break;
  }
  return buildEvidenceContext(selected);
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
