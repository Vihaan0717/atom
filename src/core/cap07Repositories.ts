import type {
  KnowledgeChunk,
  KnowledgeSource,
  MemoryCategory,
  MemoryRecord,
  RetrievalRun,
} from './knowledgeMemoryEngine';

export interface KnowledgeMemoryRepository {
  saveSource(source: KnowledgeSource): Promise<void>;
  getSourceByHash(scope: string, contentHash: string): Promise<KnowledgeSource | null>;
  getSourceById(id: string): Promise<KnowledgeSource | null>;
  getActiveSourceByOrigin(scope: string, origin: string): Promise<KnowledgeSource | null>;
  saveChunks(chunks: KnowledgeChunk[]): Promise<void>;
  deleteStaleChunks(sourceId: string, activeVersion: number, scope: string): Promise<void>;
  getChunksByIds(ids: string[]): Promise<KnowledgeChunk[]>;
  searchLexical(query: string, scope: string, limit?: number): Promise<KnowledgeChunk[]>;
  deleteSource(sourceId: string, scope: string): Promise<boolean>;
  saveMemory(record: MemoryRecord): Promise<void>;
  listMemories(scope: string, category?: MemoryCategory): Promise<MemoryRecord[]>;
  supersedeMemory(oldId: string, newId: string, scope: string): Promise<boolean>;
  deleteMemory(id: string, scope: string): Promise<boolean>;
  saveRetrievalRun(run: RetrievalRun): Promise<void>;
  getMemoryByHash(scope: string, contentHash: string): Promise<MemoryRecord | null>;
}

export class InMemoryKnowledgeMemoryRepository implements KnowledgeMemoryRepository {
  private sources = new Map<string, KnowledgeSource>();
  private chunks = new Map<string, KnowledgeChunk>();
  private memories = new Map<string, MemoryRecord>();
  private retrievalRuns = new Map<string, RetrievalRun>();

  async saveSource(source: KnowledgeSource): Promise<void> {
    this.sources.set(source.id, source);
  }

  async getSourceByHash(scope: string, contentHash: string): Promise<KnowledgeSource | null> {
    for (const s of this.sources.values()) {
      if (s.scope === scope && s.contentHash === contentHash && s.status === 'ready') return s;
    }
    return null;
  }

  async getSourceById(id: string): Promise<KnowledgeSource | null> {
    return this.sources.get(id) ?? null;
  }

  async getActiveSourceByOrigin(scope: string, origin: string): Promise<KnowledgeSource | null> {
    let best: KnowledgeSource | null = null;
    for (const s of this.sources.values()) {
      if (s.scope === scope && s.origin === origin && s.status === 'ready') {
        if (!best || s.version > best.version) best = s;
      }
    }
    return best;
  }

  async saveChunks(chunks: KnowledgeChunk[]): Promise<void> {
    for (const c of chunks) this.chunks.set(c.id, c);
  }

  async deleteStaleChunks(sourceId: string, activeVersion: number, scope: string): Promise<void> {
    for (const [cid, c] of this.chunks.entries()) {
      if (c.sourceId === sourceId && c.scope === scope && c.sourceVersion < activeVersion) {
        this.chunks.delete(cid);
      }
    }
  }

  async getChunksByIds(ids: string[]): Promise<KnowledgeChunk[]> {
    return ids.map((id) => this.chunks.get(id)).filter(Boolean) as KnowledgeChunk[];
  }

  async searchLexical(query: string, scope: string, limit = 5): Promise<KnowledgeChunk[]> {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return [];
    const matches: KnowledgeChunk[] = [];
    for (const c of this.chunks.values()) {
      if (c.scope !== scope) continue;
      const hay = `${c.headingPath} ${c.textContent}`.toLowerCase();
      if (terms.some((t) => hay.includes(t))) matches.push(c);
    }
    return matches.slice(0, limit);
  }

  async deleteSource(sourceId: string, scope: string): Promise<boolean> {
    const s = this.sources.get(sourceId);
    if (!s || s.scope !== scope) return false;
    this.sources.set(sourceId, { ...s, status: 'deleted' });
    for (const [cid, c] of this.chunks.entries()) {
      if (c.sourceId === sourceId && c.scope === scope) this.chunks.delete(cid);
    }
    return true;
  }

  async saveMemory(record: MemoryRecord): Promise<void> {
    this.memories.set(record.id, record);
  }

  async listMemories(scope: string, category?: MemoryCategory): Promise<MemoryRecord[]> {
    return Array.from(this.memories.values()).filter(
      (m) => m.scope === scope && m.lifecycleState !== 'deleted' && (!category || m.category === category),
    );
  }

  async supersedeMemory(oldId: string, newId: string, scope: string): Promise<boolean> {
    const old = this.memories.get(oldId);
    if (!old || old.scope !== scope) return false;
    this.memories.set(oldId, {
      ...old,
      lifecycleState: 'superseded',
      supersededBy: newId,
      updatedAt: new Date().toISOString(),
    });
    return true;
  }

  async deleteMemory(id: string, scope: string): Promise<boolean> {
    const m = this.memories.get(id);
    if (!m || m.scope !== scope) return false;
    this.memories.set(id, { ...m, lifecycleState: 'deleted', content: '[DELETED]', updatedAt: new Date().toISOString() });
    return true;
  }

  async saveRetrievalRun(run: RetrievalRun): Promise<void> {
    this.retrievalRuns.set(run.id, run);
  }

  async getMemoryByHash(scope: string, contentHash: string): Promise<MemoryRecord | null> {
    for (const m of this.memories.values()) {
      if (m.scope === scope && m.contentHash === contentHash && m.lifecycleState !== 'deleted') return m;
    }
    return null;
  }
}

export class D1KnowledgeMemoryRepository implements KnowledgeMemoryRepository {
  constructor(private readonly db: D1Database) {}

  async saveSource(source: KnowledgeSource): Promise<void> {
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO knowledge_sources (id, title, source_type, origin, scope, trust_label, version, content_hash, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        source.id,
        source.title,
        source.sourceType,
        source.origin,
        source.scope,
        source.trustLabel,
        source.version,
        source.contentHash,
        source.status,
        source.createdAt,
      )
      .run();
  }

  private mapSource(r: Record<string, unknown>): KnowledgeSource {
    return {
      id: String(r.id),
      title: String(r.title),
      sourceType: String(r.source_type) as KnowledgeSource['sourceType'],
      origin: String(r.origin),
      scope: String(r.scope),
      trustLabel: String(r.trust_label) as KnowledgeSource['trustLabel'],
      version: Number(r.version),
      contentHash: String(r.content_hash),
      status: String(r.status) as KnowledgeSource['status'],
      createdAt: String(r.created_at),
    };
  }

  async getSourceByHash(scope: string, contentHash: string): Promise<KnowledgeSource | null> {
    const r = await this.db
      .prepare(`SELECT * FROM knowledge_sources WHERE scope = ? AND content_hash = ? AND status = 'ready' LIMIT 1`)
      .bind(scope, contentHash)
      .first<Record<string, unknown>>();
    return r ? this.mapSource(r) : null;
  }

  async getSourceById(id: string): Promise<KnowledgeSource | null> {
    const r = await this.db
      .prepare(`SELECT * FROM knowledge_sources WHERE id = ? LIMIT 1`)
      .bind(id)
      .first<Record<string, unknown>>();
    return r ? this.mapSource(r) : null;
  }

  async getActiveSourceByOrigin(scope: string, origin: string): Promise<KnowledgeSource | null> {
    const r = await this.db
      .prepare(`SELECT * FROM knowledge_sources WHERE scope = ? AND origin = ? AND status = 'ready' ORDER BY version DESC LIMIT 1`)
      .bind(scope, origin)
      .first<Record<string, unknown>>();
    return r ? this.mapSource(r) : null;
  }

  async saveChunks(chunks: KnowledgeChunk[]): Promise<void> {
    for (const c of chunks) {
      await this.db
        .prepare(
          `INSERT OR REPLACE INTO knowledge_chunks (id, source_id, source_version, scope, seq, heading_path, text_content, text_hash, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(c.id, c.sourceId, c.sourceVersion, c.scope, c.seq, c.headingPath, c.textContent, c.textHash, c.createdAt)
        .run();
      await this.db
        .prepare(`INSERT INTO knowledge_chunks_fts (chunk_id, scope, heading_path, text_content) VALUES (?, ?, ?, ?)`)
        .bind(c.id, c.scope, c.headingPath, c.textContent)
        .run();
    }
  }

  async deleteStaleChunks(sourceId: string, activeVersion: number, scope: string): Promise<void> {
    await this.db
      .prepare(
        `DELETE FROM knowledge_chunks_fts WHERE chunk_id IN (
           SELECT id FROM knowledge_chunks WHERE source_id = ? AND scope = ? AND source_version < ?
         )`,
      )
      .bind(sourceId, scope, activeVersion)
      .run();
    await this.db
      .prepare(`DELETE FROM knowledge_chunks WHERE source_id = ? AND scope = ? AND source_version < ?`)
      .bind(sourceId, scope, activeVersion)
      .run();
  }

  async getChunksByIds(ids: string[]): Promise<KnowledgeChunk[]> {
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => '?').join(',');
    const res = await this.db
      .prepare(`SELECT * FROM knowledge_chunks WHERE id IN (${placeholders})`)
      .bind(...ids)
      .all();
    return (res.results ?? []).map(this.mapChunk);
  }

  private mapChunk(r: Record<string, unknown>): KnowledgeChunk {
    return {
      id: String(r.id),
      sourceId: String(r.source_id),
      sourceVersion: Number(r.source_version),
      scope: String(r.scope),
      seq: Number(r.seq),
      headingPath: String(r.heading_path),
      textContent: String(r.text_content),
      textHash: String(r.text_hash),
      createdAt: String(r.created_at),
    };
  }

  async searchLexical(query: string, scope: string, limit = 5): Promise<KnowledgeChunk[]> {
    const safeTokens = query
      .replace(/[^a-zA-Z0-9_\s-]/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((t) => `"${t}"`);
    if (safeTokens.length === 0) return [];
    const ftsQuery = safeTokens.join(' OR ');

    const res = await this.db
      .prepare(
        `SELECT kc.* FROM knowledge_chunks_fts fts
         JOIN knowledge_chunks kc ON kc.id = fts.chunk_id
         JOIN knowledge_sources ks ON ks.id = kc.source_id
         WHERE knowledge_chunks_fts MATCH ? AND fts.scope = ? AND ks.status = 'ready'
         ORDER BY bm25(knowledge_chunks_fts)
         LIMIT ?`,
      )
      .bind(ftsQuery, scope, limit)
      .all();

    return (res.results ?? []).map((r: Record<string, unknown>) => this.mapChunk(r));
  }

  async deleteSource(sourceId: string, scope: string): Promise<boolean> {
    await this.db
      .prepare(`UPDATE knowledge_sources SET status = 'deleted' WHERE id = ? AND scope = ?`)
      .bind(sourceId, scope)
      .run();
    await this.db
      .prepare(`DELETE FROM knowledge_chunks_fts WHERE chunk_id IN (SELECT id FROM knowledge_chunks WHERE source_id = ? AND scope = ?)`)
      .bind(sourceId, scope)
      .run();
    await this.db
      .prepare(`DELETE FROM knowledge_chunks WHERE source_id = ? AND scope = ?`)
      .bind(sourceId, scope)
      .run();
    return true;
  }

  async saveMemory(record: MemoryRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO memory_records (id, category, scope, lifecycle_state, content, content_hash, provenance_json, confidence_label, superseded_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        record.id,
        record.category,
        record.scope,
        record.lifecycleState,
        record.content,
        record.contentHash,
        record.provenanceJson,
        record.confidenceLabel,
        record.supersededBy ?? null,
        record.createdAt,
        record.updatedAt,
      )
      .run();
  }

  async listMemories(scope: string, category?: MemoryCategory): Promise<MemoryRecord[]> {
    const sql = category
      ? `SELECT * FROM memory_records WHERE scope = ? AND lifecycle_state != 'deleted' AND category = ? ORDER BY updated_at DESC`
      : `SELECT * FROM memory_records WHERE scope = ? AND lifecycle_state != 'deleted' ORDER BY updated_at DESC`;
    const stmt = category ? this.db.prepare(sql).bind(scope, category) : this.db.prepare(sql).bind(scope);
    const res = await stmt.all();
    return (res.results ?? []).map((r: Record<string, unknown>) => ({
      id: String(r.id),
      category: String(r.category) as MemoryCategory,
      scope: String(r.scope),
      lifecycleState: String(r.lifecycle_state) as MemoryRecord['lifecycleState'],
      content: String(r.content),
      contentHash: String(r.content_hash),
      provenanceJson: String(r.provenance_json),
      confidenceLabel: String(r.confidence_label) as MemoryRecord['confidenceLabel'],
      supersededBy: r.superseded_by ? String(r.superseded_by) : undefined,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  async supersedeMemory(oldId: string, newId: string, scope: string): Promise<boolean> {
    await this.db
      .prepare(`UPDATE memory_records SET lifecycle_state = 'superseded', superseded_by = ?, updated_at = ? WHERE id = ? AND scope = ?`)
      .bind(newId, new Date().toISOString(), oldId, scope)
      .run();
    return true;
  }

  async deleteMemory(id: string, scope: string): Promise<boolean> {
    await this.db
      .prepare(`UPDATE memory_records SET lifecycle_state = 'deleted', content = '[DELETED]', updated_at = ? WHERE id = ? AND scope = ?`)
      .bind(new Date().toISOString(), id, scope)
      .run();
    return true;
  }

  async saveRetrievalRun(run: RetrievalRun): Promise<void> {
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO retrieval_runs (id, query, scope, mode, result_count, citation_ids_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(run.id, run.query, run.scope, run.mode, run.resultCount, JSON.stringify(run.citationIds), run.createdAt)
      .run();
  }

  async getMemoryByHash(scope: string, contentHash: string): Promise<MemoryRecord | null> {
    const r = await this.db
      .prepare(`SELECT * FROM memory_records WHERE scope = ? AND content_hash = ? AND lifecycle_state != 'deleted' LIMIT 1`)
      .bind(scope, contentHash)
      .first<Record<string, unknown>>();
    if (!r) return null;
    return {
      id: String(r.id),
      category: String(r.category) as MemoryCategory,
      scope: String(r.scope),
      lifecycleState: String(r.lifecycle_state) as MemoryRecord['lifecycleState'],
      content: String(r.content),
      contentHash: String(r.content_hash),
      provenanceJson: String(r.provenance_json),
      confidenceLabel: String(r.confidence_label) as MemoryRecord['confidenceLabel'],
      supersededBy: r.superseded_by ? String(r.superseded_by) : undefined,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }
}
