/**
 * D1 Repositories for Voice, Contacts, Places, and Telephony (VOICE-01)
 */

export interface VoiceSessionRecord {
  id: string;
  userId: string;
  languagePreference: 'en-IN' | 'te-IN' | 'hi-IN';
  state: 'active' | 'paused' | 'closed';
  createdAt: string;
  updatedAt: string;
}

export interface VoiceContactAliasRecord {
  id: string;
  userId: string;
  aliasLabel: string;
  contactName: string;
  phoneE164: string;
  verified: boolean;
  createdAt: string;
}

export interface PlaceSearchRunRecord {
  id: string;
  userId: string;
  queryText: string;
  intentType: string;
  resolvedLocation?: string;
  resultCount: number;
  selectedPlaceId?: string;
  createdAt: string;
}

export interface VoiceCallRecord {
  id: string;
  taskId?: string;
  recipientPhone: string;
  recipientType: 'personal' | 'business';
  purpose: string;
  approvedMessage?: string;
  status: 'awaiting_user_confirmation' | 'dialing' | 'in_progress' | 'completed' | 'failed' | 'rejected';
  callSid?: string;
  provider: string;
  consentToken?: string;
  durationSeconds?: number;
  recordingEnabled: boolean;
  summary?: string;
  createdAt: string;
  updatedAt: string;
}

export class D1VoiceRepository {
  constructor(private db: any) {}

  public async createSession(session: Omit<VoiceSessionRecord, 'createdAt' | 'updatedAt'>): Promise<VoiceSessionRecord> {
    const now = new Date().toISOString();
    const record: VoiceSessionRecord = {
      ...session,
      createdAt: now,
      updatedAt: now,
    };

    await this.db
      .prepare(
        `INSERT INTO voice_sessions (id, user_id, language_preference, state, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(record.id, record.userId, record.languagePreference, record.state, record.createdAt, record.updatedAt)
      .run();

    return record;
  }

  public async getSession(id: string): Promise<VoiceSessionRecord | null> {
    const row = await this.db
      .prepare(`SELECT id, user_id as userId, language_preference as languagePreference, state, created_at as createdAt, updated_at as updatedAt FROM voice_sessions WHERE id = ?`)
      .bind(id)
      .first();

    return row || null;
  }

  public async saveContactAlias(contact: Omit<VoiceContactAliasRecord, 'createdAt'>): Promise<VoiceContactAliasRecord> {
    const now = new Date().toISOString();
    const record: VoiceContactAliasRecord = {
      ...contact,
      createdAt: now,
    };

    await this.db
      .prepare(
        `INSERT OR REPLACE INTO voice_contact_aliases (id, user_id, alias_label, contact_name, phone_e164, verified, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(record.id, record.userId, record.aliasLabel.toLowerCase(), record.contactName, record.phoneE164, record.verified ? 1 : 0, record.createdAt)
      .run();

    return record;
  }

  public async getContactByAlias(userId: string, aliasLabel: string): Promise<VoiceContactAliasRecord | null> {
    const row = await this.db
      .prepare(
        `SELECT id, user_id as userId, alias_label as aliasLabel, contact_name as contactName, phone_e164 as phoneE164, verified, created_at as createdAt
         FROM voice_contact_aliases WHERE user_id = ? AND alias_label = ?`
      )
      .bind(userId, aliasLabel.toLowerCase())
      .first();

    if (!row) return null;
    return {
      ...row,
      verified: Boolean(row.verified),
    };
  }

  public async recordPlaceSearchRun(run: Omit<PlaceSearchRunRecord, 'createdAt'>): Promise<PlaceSearchRunRecord> {
    const now = new Date().toISOString();
    const record: PlaceSearchRunRecord = {
      ...run,
      createdAt: now,
    };

    await this.db
      .prepare(
        `INSERT INTO place_search_runs (id, user_id, query_text, intent_type, resolved_location, result_count, selected_place_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(record.id, record.userId, record.queryText, record.intentType, record.resolvedLocation || null, record.resultCount, record.selectedPlaceId || null, record.createdAt)
      .run();

    return record;
  }

  public async createVoiceCall(call: Omit<VoiceCallRecord, 'createdAt' | 'updatedAt'>): Promise<VoiceCallRecord> {
    const now = new Date().toISOString();
    const record: VoiceCallRecord = {
      ...call,
      createdAt: now,
      updatedAt: now,
    };

    await this.db
      .prepare(
        `INSERT INTO voice_calls (id, task_id, recipient_phone, recipient_type, purpose, approved_message, status, call_sid, provider, consent_token, duration_seconds, recording_enabled, summary, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        record.id,
        record.taskId || null,
        record.recipientPhone,
        record.recipientType,
        record.purpose,
        record.approvedMessage || null,
        record.status,
        record.callSid || null,
        record.provider,
        record.consentToken || null,
        record.durationSeconds || 0,
        record.recordingEnabled ? 1 : 0,
        record.summary || null,
        record.createdAt,
        record.updatedAt
      )
      .run();

    return record;
  }

  public async getVoiceCall(id: string): Promise<VoiceCallRecord | null> {
    const row = await this.db
      .prepare(
        `SELECT id, task_id as taskId, recipient_phone as recipientPhone, recipient_type as recipientType,
                purpose, approved_message as approvedMessage, status, call_sid as callSid,
                provider, consent_token as consentToken, duration_seconds as durationSeconds,
                recording_enabled as recordingEnabled, summary, created_at as createdAt, updated_at as updatedAt
         FROM voice_calls WHERE id = ?`
      )
      .bind(id)
      .first();

    if (!row) return null;
    return {
      ...row,
      recordingEnabled: Boolean(row.recordingEnabled),
    };
  }
}
