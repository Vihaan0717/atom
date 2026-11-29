export type PublicationClass =
  | 'PEER_REVIEWED_CONFIRMED'
  | 'PREPRINT'
  | 'TECHNICAL_REPORT'
  | 'CONFERENCE_PUBLICATION'
  | 'UNKNOWN';

export type AnalysisMode = 'ABSTRACT_ONLY_ANALYSIS' | 'FULL_TEXT_ANALYSIS' | 'METADATA_ONLY';

export interface CanonicalPaperRecord {
  paperId: string;
  doi?: string;
  arxivId?: string;
  title: string;
  authors: string[];
  publicationDate?: string;
  abstract?: string;
  sourceUrl: string;
  provider: 'openalex' | 'crossref' | 'arxiv';
  publicationClass: PublicationClass;
  analysisMode: AnalysisMode;
  retrievedAt: string;
}

export interface ResearchProviderAdapter {
  readonly name: 'openalex' | 'crossref' | 'arxiv';
  search(query: string, limit?: number): Promise<CanonicalPaperRecord[]>;
}

export class OpenAlexAdapter implements ResearchProviderAdapter {
  readonly name = 'openalex' as const;

  async search(query: string, limit = 5): Promise<CanonicalPaperRecord[]> {
    const url = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=${limit}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`OpenAlex HTTP ${res.status}`);
    const data = (await res.json()) as {
      results?: Array<{
        id: string;
        doi?: string;
        title?: string;
        publication_date?: string;
        type?: string;
        authorships?: Array<{ author?: { display_name?: string } }>;
      }>;
    };
    const now = new Date().toISOString();
    return (data.results ?? []).map((w) => ({
      paperId: w.id,
      doi: w.doi?.replace(/^https?:\/\/doi\.org\//i, ''),
      title: w.title ?? 'Untitled',
      authors: (w.authorships ?? []).map((a) => a.author?.display_name ?? 'Unknown').slice(0, 5),
      publicationDate: w.publication_date,
      sourceUrl: w.id,
      provider: 'openalex',
      publicationClass: w.type === 'article' ? 'PEER_REVIEWED_CONFIRMED' : 'UNKNOWN',
      analysisMode: 'METADATA_ONLY',
      retrievedAt: now,
    }));
  }
}

export class CrossrefAdapter implements ResearchProviderAdapter {
  readonly name = 'crossref' as const;

  async search(query: string, limit = 5): Promise<CanonicalPaperRecord[]> {
    const url = `https://api.crossref.org/works?query=${encodeURIComponent(query)}&rows=${limit}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'AEGIS-3.0/1.0 (mailto:aegis@local)' },
    });
    if (!res.ok) throw new Error(`Crossref HTTP ${res.status}`);
    const data = (await res.json()) as {
      message?: { items?: Array<{ DOI?: string; title?: string[]; URL?: string; type?: string }> };
    };
    const now = new Date().toISOString();
    return (data.message?.items ?? []).map((item) => ({
      paperId: item.DOI ?? `crossref:${crypto.randomUUID()}`,
      doi: item.DOI,
      title: item.title?.[0] ?? 'Untitled',
      authors: [],
      sourceUrl: item.URL ?? `https://doi.org/${item.DOI ?? ''}`,
      provider: 'crossref',
      publicationClass: item.type === 'journal-article' ? 'PEER_REVIEWED_CONFIRMED' : 'UNKNOWN',
      analysisMode: 'METADATA_ONLY',
      retrievedAt: now,
    }));
  }
}

export class ProviderRateLimiter {
  private lastRequestAt = new Map<string, number>();

  constructor(private readonly minIntervalMs: Record<string, number> = { arxiv: 3000, openalex: 250, crossref: 250 }) {}

  async waitTurn(provider: string): Promise<void> {
    const minMs = this.minIntervalMs[provider] ?? 250;
    const last = this.lastRequestAt.get(provider) ?? 0;
    const elapsed = Date.now() - last;
    if (elapsed < minMs) {
      await new Promise((r) => setTimeout(r, minMs - elapsed));
    }
    this.lastRequestAt.set(provider, Date.now());
  }
}

export function parseArxivAtomXml(xml: string): CanonicalPaperRecord[] {
  const entries = xml.split('<entry>').slice(1);
  const now = new Date().toISOString();
  return entries.map((entry) => {
    const getTag = (tag: string) => {
      const m = entry.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
      return m ? m[1].trim().replace(/\s+/g, ' ') : '';
    };
    const idUrl = getTag('id');
    const arxivId = idUrl.split('/abs/').pop() ?? idUrl;
    const title = getTag('title') || 'Untitled';
    const abstract = getTag('summary');
    const published = getTag('published');
    return {
      paperId: `arxiv:${arxivId}`,
      arxivId,
      title,
      authors: [],
      publicationDate: published || undefined,
      abstract: abstract || undefined,
      sourceUrl: idUrl,
      provider: 'arxiv',
      publicationClass: 'PREPRINT',
      analysisMode: abstract ? 'ABSTRACT_ONLY_ANALYSIS' : 'METADATA_ONLY',
      retrievedAt: now,
    };
  });
}

export class ArxivAdapter implements ResearchProviderAdapter {
  readonly name = 'arxiv' as const;
  constructor(private readonly limiter = new ProviderRateLimiter()) {}

  async search(query: string, limit = 5): Promise<CanonicalPaperRecord[]> {
    await this.limiter.waitTurn('arxiv');
    const url = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(query)}&start=0&max_results=${limit}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`arXiv HTTP ${res.status}`);
    const xml = await res.text();
    return parseArxivAtomXml(xml);
  }
}

export function deduplicatePapers(papers: CanonicalPaperRecord[]): CanonicalPaperRecord[] {
  const seenDois = new Set<string>();
  const seenTitles = new Set<string>();
  const result: CanonicalPaperRecord[] = [];

  for (const p of papers) {
    const normDoi = p.doi?.trim().toLowerCase();
    const normTitle = p.title.trim().toLowerCase().replace(/\s+/g, ' ');
    if (normDoi && seenDois.has(normDoi)) continue;
    if (seenTitles.has(normTitle)) continue;

    if (normDoi) seenDois.add(normDoi);
    seenTitles.add(normTitle);
    result.push(p);
  }
  return result;
}
