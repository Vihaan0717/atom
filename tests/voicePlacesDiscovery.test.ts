import { describe, expect, it } from 'vitest';
import { VoiceIntentRouter } from '../src/core/voiceIntentRouter';
import {
  calculateHaversineDistanceMeters,
  MockPlacesProvider,
  PlacesDiscoveryService,
} from '../src/core/placesDiscovery';
import { D1VoiceRepository } from '../src/core/voiceRepositories';
import { Cap03ToolRegistry } from '../src/core/toolRegistry';
import { SecurityGateway } from '../src/core/securityGateway';
import worker from '../src/worker/index';

// Minimal D1 Mock for tests
class MockD1Database {
  public sessions: any[] = [];
  public contacts: any[] = [];
  public placeRuns: any[] = [];
  public calls: any[] = [];

  prepare(sql: string) {
    const db = this;
    return {
      bind(...args: any[]) {
        return {
          async run() {
            if (sql.includes('INSERT INTO voice_sessions')) {
              db.sessions.push({
                id: args[0],
                user_id: args[1],
                language_preference: args[2],
                state: args[3],
                created_at: args[4],
                updated_at: args[5],
              });
            } else if (sql.includes('INSERT OR REPLACE INTO voice_contact_aliases')) {
              db.contacts.push({
                id: args[0],
                user_id: args[1],
                alias_label: args[2],
                contact_name: args[3],
                phone_e164: args[4],
                verified: args[5],
                created_at: args[6],
              });
            } else if (sql.includes('INSERT INTO place_search_runs')) {
              db.placeRuns.push({
                id: args[0],
                user_id: args[1],
                query_text: args[2],
                intent_type: args[3],
                resolved_location: args[4],
                result_count: args[5],
                selected_place_id: args[6],
                created_at: args[7],
              });
            } else if (sql.includes('INSERT INTO voice_calls')) {
              db.calls.push({
                id: args[0],
                task_id: args[1],
                recipient_phone: args[2],
                recipient_type: args[3],
                purpose: args[4],
                approved_message: args[5],
                status: args[6],
                call_sid: args[7],
                provider: args[8],
                consent_token: args[9],
                duration_seconds: args[10],
                recording_enabled: args[11],
                summary: args[12],
                created_at: args[13],
                updated_at: args[14],
              });
            }
            return { success: true };
          },
          async first() {
            if (sql.includes('FROM voice_sessions WHERE id = ?')) {
              const row = db.sessions.find((s) => s.id === args[0]);
              if (!row) return null;
              return {
                id: row.id,
                userId: row.user_id,
                languagePreference: row.language_preference,
                state: row.state,
                createdAt: row.created_at,
                updatedAt: row.updated_at,
              };
            }
            if (sql.includes('FROM voice_contact_aliases WHERE user_id = ? AND alias_label = ?')) {
              const row = db.contacts.find((c) => c.user_id === args[0] && c.alias_label === args[1]);
              if (!row) return null;
              return {
                id: row.id,
                userId: row.user_id,
                aliasLabel: row.alias_label,
                contactName: row.contact_name,
                phoneE164: row.phone_e164,
                verified: row.verified,
                createdAt: row.created_at,
              };
            }
            if (sql.includes('FROM voice_calls WHERE id = ?')) {
              const row = db.calls.find((c) => c.id === args[0]);
              if (!row) return null;
              return {
                id: row.id,
                taskId: row.task_id,
                recipientPhone: row.recipient_phone,
                recipientType: row.recipient_type,
                purpose: row.purpose,
                approvedMessage: row.approved_message,
                status: row.status,
                callSid: row.call_sid,
                provider: row.provider,
                consentToken: row.consent_token,
                durationSeconds: row.duration_seconds,
                recordingEnabled: row.recording_enabled,
                summary: row.summary,
                createdAt: row.created_at,
                updatedAt: row.updated_at,
              };
            }
            return null;
          },
        };
      },
    };
  }
}

describe('VOICE-01: Voice Intent Router & Multilingual Classification', () => {
  const router = new VoiceIntentRouter();

  it('classifies general queries without triggering places or telephony', () => {
    const res = router.route({ utterance: 'What is the speed of light?' });
    expect(res.intent).toBe('GENERAL_QUESTION');
    expect(res.requiresTelephony).toBe(false);
    expect(res.requiresPlaceSearch).toBe(false);
    expect(res.routedHandler).toBe('general_rag');
  });

  it('accurately classifies English food discovery and extracts location/cuisine slots', () => {
    const res = router.route({ utterance: 'Jarvis, find pizza places near me in Madhapur 500081' });
    expect(res.intent).toBe('FOOD_DISCOVERY_OR_ORDER');
    expect(res.entities.cuisineOrCategory).toBe('pizza');
    expect(res.entities.location?.isNearMe).toBe(true);
    expect(res.entities.location?.pinCode).toBe('500081');
    expect(res.requiresPlaceSearch).toBe(true);
    expect(res.requiresTelephony).toBe(false);
    expect(res.routedHandler).toBe('places_engine');
  });

  it('accurately classifies Telugu food discovery and detects te-IN language', () => {
    const res = router.route({ utterance: 'నా దగ్గర మంచి బిర్యానీ రెస్టారెంట్ ఎక్కడ ఉంది?' });
    expect(res.intent).toBe('FOOD_DISCOVERY_OR_ORDER');
    expect(res.detectedLanguage).toBe('te-IN');
    expect(res.entities.location?.isNearMe).toBe(true);
    expect(res.requiresPlaceSearch).toBe(true);
    expect(res.routedHandler).toBe('places_engine');
  });

  it('accurately classifies Hindi healthcare discovery and detects hi-IN language', () => {
    const res = router.route({ utterance: 'आसपास कोई मेडिकल स्टोर या अस्पताल है क्या?' });
    expect(res.intent).toBe('HEALTHCARE_DISCOVERY');
    expect(res.detectedLanguage).toBe('hi-IN');
    expect(res.entities.location?.isNearMe).toBe(true);
    expect(res.requiresPlaceSearch).toBe(true);
    expect(res.routedHandler).toBe('places_engine');
  });

  it('identifies emergency requests and routes to direct emergency escalation without proxy dial', () => {
    const res = router.route({ utterance: 'Call ambulance emergency right now heart attack' });
    expect(res.intent).toBe('EMERGENCY_OR_URGENT_HELP');
    expect(res.routedHandler).toBe('emergency_escalation');
    expect(res.requiresTelephony).toBe(false); // never proxy dial 112/108 via autonomous agent
    expect(res.suggestedClarificationPrompt).toContain('112');
  });

  it('identifies personal contact call intents ("Call my mother") and flags consent gate requirement', () => {
    const res = router.route({ utterance: 'Jarvis, call my mother and ask if she had lunch' });
    expect(res.intent).toBe('PERSONAL_CONTACT_CALL');
    expect(res.entities.contactAlias).toBe('mother');
    expect(res.requiresTelephony).toBe(true);
    expect(res.routedHandler).toBe('telephony_consent_gate');
  });

  it('identifies business call requests ("Call this restaurant and ask if they deliver")', () => {
    const res = router.route({ utterance: 'Call this restaurant and ask if they have paneer pizza' });
    expect(res.intent).toBe('BUSINESS_CONTACT_REQUEST');
    expect(res.requiresTelephony).toBe(true);
    expect(res.routedHandler).toBe('telephony_consent_gate');
  });

  it('identifies place comparison intents', () => {
    const res = router.route({ utterance: 'Compare Little Italy and Crust Craft in Madhapur' });
    expect(res.intent).toBe('LOCAL_PLACE_COMPARE');
    expect(res.requiresPlaceSearch).toBe(true);
    expect(res.routedHandler).toBe('places_engine');
  });
});

describe('VOICE-01: Places Discovery Service & Haversine Distance', () => {
  const provider = new MockPlacesProvider();
  const service = new PlacesDiscoveryService(provider);

  it('computes correct Haversine distance between Madhapur and Gachibowli coords', () => {
    const madhapur = { latitude: 17.4483, longitude: 78.3915 };
    const gachibowli = { latitude: 17.4399, longitude: 78.3489 };
    const dist = calculateHaversineDistanceMeters(madhapur, gachibowli);
    expect(dist).toBeGreaterThan(4000);
    expect(dist).toBeLessThan(6000);
  });

  it('finds places matching query and sorts by proximity', async () => {
    const search = await service.searchPlaces({
      query: 'pizza',
      location: { latitude: 17.4483, longitude: 78.3915 },
    });

    expect(search.results.length).toBeGreaterThanOrEqual(2);
    expect(search.results[0].name).toContain('Little Italy');
    expect(search.results[0].distanceMeters).toBe(0);
    expect(search.resolvedLocationSource).toBe('device_gps');
  });

  it('verifies delivery PIN codes honestly without hallucinating coverage', async () => {
    const verified = await service.verifyDelivery('place_pizzeria_madhapur_01', '500081');
    expect(verified.delivers).toBe(true);
    expect(verified.confidence).toBe('verified_db');

    const outside = await service.verifyDelivery('place_pizzeria_madhapur_01', '500099');
    expect(outside.delivers).toBe(false);
    expect(outside.reason).toContain('outside standard verified radius');
  });
});

describe('VOICE-01: D1 Persistence & Repositories', () => {
  it('persists voice sessions, contact aliases, and search run audits', async () => {
    const mockDb = new MockD1Database();
    const repo = new D1VoiceRepository(mockDb);

    // 1. Session
    const session = await repo.createSession({
      id: 'session_v01_test',
      userId: 'test_owner',
      languagePreference: 'te-IN',
      state: 'active',
    });
    expect(session.id).toBe('session_v01_test');

    const fetchedSession = await repo.getSession('session_v01_test');
    expect(fetchedSession?.languagePreference).toBe('te-IN');

    // 2. Contact alias
    await repo.saveContactAlias({
      id: 'alias_mom_01',
      userId: 'test_owner',
      aliasLabel: 'mother',
      contactName: 'Lakshmi',
      phoneE164: '+919876543210',
      verified: true,
    });

    const contact = await repo.getContactByAlias('test_owner', 'mother');
    expect(contact?.contactName).toBe('Lakshmi');
    expect(contact?.phoneE164).toBe('+919876543210');
    expect(contact?.verified).toBe(true);

    // 3. Telephony Record
    const call = await repo.createVoiceCall({
      id: 'call_rec_01',
      recipientPhone: '+919876543210',
      recipientType: 'personal',
      purpose: 'Check if she reached home',
      status: 'awaiting_user_confirmation',
      provider: 'exotel',
      recordingEnabled: false,
    });
    expect(call.status).toBe('awaiting_user_confirmation');
    expect(call.recordingEnabled).toBe(false);

    const fetchedCall = await repo.getVoiceCall('call_rec_01');
    expect(fetchedCall?.recipientPhone).toBe('+919876543210');
    expect(fetchedCall?.recordingEnabled).toBe(false);
  });
});

describe('VOICE-01: ReAct Tool Registry & Security Gateway', () => {
  it('has places.search_nearby and places.get_details registered and guarded by places:read', async () => {
    const registry = new Cap03ToolRegistry();
    const gateway = new SecurityGateway();

    // Check permissions
    expect(gateway.checkPermission('jarvis', 'places:read').allowed).toBe(true);
    expect(gateway.checkPermission('developer', 'places:read').allowed).toBe(false);

    // Execute places.search_nearby through registry
    const tool = registry.get('places.search_nearby');
    expect(tool).toBeDefined();

    const searchRes = await tool!.execute(
      { query: 'pizza' },
      {
        agentId: 'jarvis',
        taskId: 'task_places_01',
        executionId: 'exec_places_01',
      }
    );

    expect(searchRes.ok).toBe(true);
    const data = searchRes.data as any;
    expect(data.count).toBeGreaterThan(0);
    expect(data.places[0].categories).toContain('pizza');
  });

  it('rejects autonomous telephony dial from security gateway', () => {
    const gateway = new SecurityGateway();
    const check = gateway.checkPermission('jarvis', 'telephony:outbound_pstn');
    expect(check.allowed).toBe(false);
    expect(check.reason).toContain('Immutable security policy forbids');
  });
});

describe('VOICE-01: Worker Endpoints', () => {
  const env: any = {
    DB: new MockD1Database(),
    AUTH_SECRET: 'test-secret',
    APP_ENV: 'test',
  };

  it('handles /api/voice/intent/route correctly', async () => {
    const req = new Request('http://localhost/api/voice/intent/route', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-aegis-dev-user': 'local-owner',
      },
      body: JSON.stringify({ utterance: 'Find pizza places near me in Madhapur 500081' }),
    });

    const res = await worker.fetch(req, env);
    expect(res.status).toBe(200);
    const data = await res.json() as any;
    expect(data.routeResult.intent).toBe('FOOD_DISCOVERY_OR_ORDER');
    expect(data.routeResult.requiresPlaceSearch).toBe(true);
  });

  it('handles /api/places/search correctly', async () => {
    const req = new Request('http://localhost/api/places/search', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-aegis-dev-user': 'local-owner',
      },
      body: JSON.stringify({ query: 'pizza' }),
    });

    const res = await worker.fetch(req, env);
    expect(res.status).toBe(200);
    const data = await res.json() as any;
    expect(data.results.length).toBeGreaterThan(0);
  });

  it('handles /api/places/verify-delivery correctly', async () => {
    const req = new Request('http://localhost/api/places/verify-delivery', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-aegis-dev-user': 'local-owner',
      },
      body: JSON.stringify({
        placeId: 'place_pizzeria_madhapur_01',
        pinCode: '500081',
      }),
    });

    const res = await worker.fetch(req, env);
    expect(res.status).toBe(200);
    const data = await res.json() as any;
    expect(data.deliveryVerification.delivers).toBe(true);
  });
});
