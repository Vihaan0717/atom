export interface BrowserObservationRecord {
  id: string;
  sessionId: string;
  taskId: string;
  url: string;
  title: string;
  viewport: string;
  snapshotId: string;
  ariaSummary: string;
  consoleErrorCount: number;
  networkErrorCount: number;
  redacted: boolean;
  createdAt: string;
}

export interface BrowserFindingRecord {
  id: string;
  observationId: string;
  taskId: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  category: 'functional' | 'accessibility' | 'responsive' | 'visual' | 'console_network';
  description: string;
  expected: string;
  actual: string;
  status: 'open' | 'fixed' | 'verified';
  evidenceArtifactId?: string | null;
  createdAt: string;
}

export interface BrowserArtifactRecord {
  id: string;
  taskId: string;
  sessionId: string;
  objectKey: string;
  mimeType: string;
  byteSize: number;
  sha256: string;
  redacted: boolean;
  createdAt: string;
  expiresAt: string;
}

export interface BrowserObservationRepository {
  saveObservation(obs: BrowserObservationRecord): Promise<BrowserObservationRecord>;
  listObservationsByTask(taskId: string): Promise<BrowserObservationRecord[]>;
  saveFinding(finding: BrowserFindingRecord): Promise<BrowserFindingRecord>;
  updateFindingStatus(id: string, status: BrowserFindingRecord['status']): Promise<void>;
  listFindingsByTask(taskId: string): Promise<BrowserFindingRecord[]>;
  saveArtifact(artifact: BrowserArtifactRecord): Promise<BrowserArtifactRecord>;
  getArtifact(id: string): Promise<BrowserArtifactRecord | null>;
}

export class D1BrowserObservationRepository implements BrowserObservationRepository {
  constructor(private readonly db: D1Database) {}

  async saveObservation(obs: BrowserObservationRecord): Promise<BrowserObservationRecord> {
    await this.db
      .prepare(
        `INSERT INTO browser_observations (
          id, session_id, task_id, url, title, viewport, snapshot_id, aria_summary,
          console_error_count, network_error_count, redacted, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        obs.id,
        obs.sessionId,
        obs.taskId,
        obs.url,
        obs.title,
        obs.viewport,
        obs.snapshotId,
        obs.ariaSummary,
        obs.consoleErrorCount,
        obs.networkErrorCount,
        obs.redacted ? 1 : 0,
        obs.createdAt,
      )
      .run();
    return obs;
  }

  async listObservationsByTask(taskId: string): Promise<BrowserObservationRecord[]> {
    const { results } = await this.db
      .prepare(`SELECT * FROM browser_observations WHERE task_id = ? ORDER BY created_at DESC`)
      .bind(taskId)
      .all<Record<string, unknown>>();
    return (results ?? []).map((r) => ({
      id: String(r.id),
      sessionId: String(r.session_id),
      taskId: String(r.task_id),
      url: String(r.url),
      title: String(r.title),
      viewport: String(r.viewport),
      snapshotId: String(r.snapshot_id),
      ariaSummary: String(r.aria_summary),
      consoleErrorCount: Number(r.console_error_count ?? 0),
      networkErrorCount: Number(r.network_error_count ?? 0),
      redacted: Number(r.redacted) === 1,
      createdAt: String(r.created_at),
    }));
  }

  async saveFinding(finding: BrowserFindingRecord): Promise<BrowserFindingRecord> {
    await this.db
      .prepare(
        `INSERT INTO browser_findings (
          id, observation_id, task_id, severity, category, description,
          expected, actual, status, evidence_artifact_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        finding.id,
        finding.observationId,
        finding.taskId,
        finding.severity,
        finding.category,
        finding.description,
        finding.expected,
        finding.actual,
        finding.status,
        finding.evidenceArtifactId ?? null,
        finding.createdAt,
      )
      .run();
    return finding;
  }

  async updateFindingStatus(id: string, status: BrowserFindingRecord['status']): Promise<void> {
    await this.db.prepare(`UPDATE browser_findings SET status = ? WHERE id = ?`).bind(status, id).run();
  }

  async listFindingsByTask(taskId: string): Promise<BrowserFindingRecord[]> {
    const { results } = await this.db
      .prepare(`SELECT * FROM browser_findings WHERE task_id = ? ORDER BY created_at DESC`)
      .bind(taskId)
      .all<Record<string, unknown>>();
    return (results ?? []).map((r) => ({
      id: String(r.id),
      observationId: String(r.observation_id),
      taskId: String(r.task_id),
      severity: r.severity as BrowserFindingRecord['severity'],
      category: r.category as BrowserFindingRecord['category'],
      description: String(r.description),
      expected: String(r.expected),
      actual: String(r.actual),
      status: r.status as BrowserFindingRecord['status'],
      evidenceArtifactId: r.evidence_artifact_id ? String(r.evidence_artifact_id) : null,
      createdAt: String(r.created_at),
    }));
  }

  async saveArtifact(artifact: BrowserArtifactRecord): Promise<BrowserArtifactRecord> {
    await this.db
      .prepare(
        `INSERT INTO browser_artifacts (
          id, task_id, session_id, object_key, mime_type, byte_size, sha256, redacted, created_at, expires_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        artifact.id,
        artifact.taskId,
        artifact.sessionId,
        artifact.objectKey,
        artifact.mimeType,
        artifact.byteSize,
        artifact.sha256,
        artifact.redacted ? 1 : 0,
        artifact.createdAt,
        artifact.expiresAt,
      )
      .run();
    return artifact;
  }

  async getArtifact(id: string): Promise<BrowserArtifactRecord | null> {
    const r = await this.db
      .prepare(`SELECT * FROM browser_artifacts WHERE id = ?`)
      .bind(id)
      .first<Record<string, unknown>>();
    if (!r) return null;
    return {
      id: String(r.id),
      taskId: String(r.task_id),
      sessionId: String(r.session_id),
      objectKey: String(r.object_key),
      mimeType: String(r.mime_type),
      byteSize: Number(r.byte_size),
      sha256: String(r.sha256),
      redacted: Number(r.redacted) === 1,
      createdAt: String(r.created_at),
      expiresAt: String(r.expires_at),
    };
  }
}

export class InMemoryBrowserObservationRepository implements BrowserObservationRepository {
  private observations: BrowserObservationRecord[] = [];
  private findings: BrowserFindingRecord[] = [];
  private artifacts = new Map<string, BrowserArtifactRecord>();

  async saveObservation(obs: BrowserObservationRecord): Promise<BrowserObservationRecord> {
    this.observations.unshift(obs);
    return obs;
  }
  async listObservationsByTask(taskId: string): Promise<BrowserObservationRecord[]> {
    return this.observations.filter((o) => o.taskId === taskId);
  }
  async saveFinding(finding: BrowserFindingRecord): Promise<BrowserFindingRecord> {
    this.findings.unshift(finding);
    return finding;
  }
  async updateFindingStatus(id: string, status: BrowserFindingRecord['status']): Promise<void> {
    const f = this.findings.find((i) => i.id === id);
    if (f) f.status = status;
  }
  async listFindingsByTask(taskId: string): Promise<BrowserFindingRecord[]> {
    return this.findings.filter((f) => f.taskId === taskId);
  }
  async saveArtifact(artifact: BrowserArtifactRecord): Promise<BrowserArtifactRecord> {
    this.artifacts.set(artifact.id, artifact);
    return artifact;
  }
  async getArtifact(id: string): Promise<BrowserArtifactRecord | null> {
    return this.artifacts.get(id) ?? null;
  }
}
