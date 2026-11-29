import type { SecurityGateway } from './securityGateway';

export interface CalendarEvent {
  id: string;
  title: string;
  startIso: string;
  endIso: string;
  timezone: string;
  isAllDay?: boolean;
  status: 'confirmed' | 'cancelled';
}

export interface CalendarSyncResult {
  syncedCount: number;
  deletedCount: number;
  nextSyncToken: string;
  recoveredFrom410: boolean;
}

/**
 * Encrypts/decrypts OAuth refresh tokens using AES-GCM.
 */
export async function encryptToken(plaintext: string, secretKeyHex: string): Promise<string> {
  const keyBytes = new TextEncoder().encode(secretKeyHex.padEnd(32, '0').slice(0, 32));
  const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  const combined = new Uint8Array(iv.length + cipher.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(cipher), iv.length);
  return btoa(String.fromCharCode(...combined));
}

export async function decryptToken(ciphertextB64: string, secretKeyHex: string): Promise<string> {
  const raw = Uint8Array.from(atob(ciphertextB64), (c) => c.charCodeAt(0));
  const iv = raw.slice(0, 12);
  const data = raw.slice(12);
  const keyBytes = new TextEncoder().encode(secretKeyHex.padEnd(32, '0').slice(0, 32));
  const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
  return new TextDecoder().decode(plain);
}

/**
 * Calendar Intelligence (Analyst + Automation).
 * Supports OAuth state validation, incremental sync, HTTP 410 recovery, and conflict detection.
 */
export class CalendarService {
  private events: CalendarEvent[] = [];
  private nextSyncToken: string | null = null;
  private connected = false;
  private oauthStates = new Set<string>();

  constructor(private readonly gateway: SecurityGateway) {}

  createOAuthState(): string {
    const state = crypto.randomUUID();
    this.oauthStates.add(state);
    return state;
  }

  validateOAuthState(state: string): boolean {
    if (!this.oauthStates.has(state)) return false;
    this.oauthStates.delete(state);
    return true;
  }

  connectMock(): void {
    this.connected = true;
  }

  disconnect(): void {
    this.connected = false;
    this.nextSyncToken = null;
  }

  isConnected(): boolean {
    return this.connected;
  }

  syncEvents(incoming: CalendarEvent[], newSyncToken: string, simulate410 = false): CalendarSyncResult {
    const perm = this.gateway.checkPermission('analyst', 'calendar:read', 'calendar.sync');
    if (!perm.allowed) throw new Error(perm.reason);

    let recoveredFrom410 = false;
    if (simulate410) {
      this.nextSyncToken = null;
      this.events = [];
      recoveredFrom410 = true;
    }

    let syncedCount = 0;
    let deletedCount = 0;

    for (const ev of incoming) {
      if (ev.status === 'cancelled') {
        const before = this.events.length;
        this.events = this.events.filter((e) => e.id !== ev.id);
        if (this.events.length < before) deletedCount++;
      } else {
        const idx = this.events.findIndex((e) => e.id === ev.id);
        if (idx >= 0) {
          this.events[idx] = ev;
        } else {
          this.events.push(ev);
        }
        syncedCount++;
      }
    }

    this.nextSyncToken = newSyncToken;
    return { syncedCount, deletedCount, nextSyncToken: newSyncToken, recoveredFrom410 };
  }

  listEvents(): CalendarEvent[] {
    return [...this.events].sort((a, b) => a.startIso.localeCompare(b.startIso));
  }

  detectConflicts(): Array<[CalendarEvent, CalendarEvent]> {
    const sorted = this.listEvents();
    const conflicts: Array<[CalendarEvent, CalendarEvent]> = [];
    for (let i = 0; i < sorted.length - 1; i++) {
      if (sorted[i].endIso > sorted[i + 1].startIso) {
        conflicts.push([sorted[i], sorted[i + 1]]);
      }
    }
    return conflicts;
  }
}
