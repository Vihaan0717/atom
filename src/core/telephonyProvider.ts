/**
 * AEGIS VOICE-02 — Provider-Independent Telephony, Consent Gate & Call Workflows
 * Supports Exotel-compatible India-first outbound calling with mandatory owner approval,
 * truthful AI identity disclosure, and honest delivery/outcome reporting.
 */
import type { SupportedVoiceLanguage } from './voiceIntentRouter';
import type { PlacesDiscoveryService, PlaceResult } from './placesDiscovery';
import type { D1VoiceRepository } from './voiceRepositories';

export type CallStatus = 'awaiting_user_confirmation' | 'dialing' | 'ringing' | 'answered' | 'completed' | 'busy' | 'no_answer' | 'failed' | 'rejected';

export interface OutboundCallRequest {
  callId: string;
  recipientPhone: string;
  recipientName: string;
  recipientType: 'personal' | 'business';
  purpose: string;
  scriptedMessage: string;
  language: SupportedVoiceLanguage;
  consentToken: string;
  recordingEnabled: boolean; // DPDP 2025: default false
}

export interface OutboundCallResult {
  callId: string;
  callSid: string;
  status: CallStatus;
  connected: boolean;
  messageDelivered: boolean;
  durationSeconds: number;
  aiDisclosureSpoken: string;
  recipientReply?: string;
  errorReason?: string;
}

export interface TelephonyProvider {
  readonly providerId: string;
  placeAuthorizedCall(req: OutboundCallRequest): Promise<OutboundCallResult>;
}

/**
 * Single-use, short-lived, destination+message-bound Consent Token Manager.
 * Prevents replay, expiry, or repurposing a token for a different number or message.
 */
export class ConsentTokenManager {
  private tokens = new Map<string, {
    recipientPhone: string;
    scriptedMessage: string;
    expiresAtMs: number;
    used: boolean;
  }>();

  public issueToken(recipientPhone: string, scriptedMessage: string, ttlMs: number = 120_000): string {
    const token = `consent_${crypto.randomUUID()}`;
    this.tokens.set(token, {
      recipientPhone,
      scriptedMessage,
      expiresAtMs: Date.now() + ttlMs,
      used: false,
    });
    return token;
  }

  public consumeToken(token: string, recipientPhone: string, scriptedMessage: string): { valid: boolean; reason?: string } {
    const record = this.tokens.get(token);
    if (!record) return { valid: false, reason: 'Consent token not found.' };
    if (record.used) return { valid: false, reason: 'Consent token already consumed (replay denied).' };
    if (Date.now() > record.expiresAtMs) return { valid: false, reason: 'Consent token expired.' };
    if (record.recipientPhone !== recipientPhone || record.scriptedMessage !== scriptedMessage) {
      return { valid: false, reason: 'Consent token binding mismatch (phone or message altered).' };
    }
    record.used = true;
    return { valid: true };
  }
}

export class MockTelephonyProvider implements TelephonyProvider {
  readonly providerId = 'mock_exotel_compatible';
  private simulatedReply = 'Yes, we deliver to 500081 in 30 minutes. Medium paneer pizza is ₹349.';
  private simulatedConnected = true;

  public setSimulation(connected: boolean, reply?: string) {
    this.simulatedConnected = connected;
    if (reply !== undefined) this.simulatedReply = reply;
  }

  async placeAuthorizedCall(req: OutboundCallRequest): Promise<OutboundCallResult> {
    if (!req.consentToken || !req.consentToken.startsWith('consent_')) {
      throw new Error('SECURITY_BLOCK: Valid owner consentToken required before dialing.');
    }

    const aiDisclosureSpoken = `Hello, I am AEGIS, an automated AI assistant calling on behalf of the user.`;

    if (!this.simulatedConnected) {
      return {
        callId: req.callId,
        callSid: `mock_sid_${Date.now()}`,
        status: 'no_answer',
        connected: false,
        messageDelivered: false,
        durationSeconds: 0,
        aiDisclosureSpoken,
        errorReason: 'Recipient did not answer.',
      };
    }

    return {
      callId: req.callId,
      callSid: `mock_sid_${Date.now()}`,
      status: 'completed',
      connected: true,
      messageDelivered: true,
      durationSeconds: 28,
      aiDisclosureSpoken,
      recipientReply: this.simulatedReply,
    };
  }
}

export class PersonalContactCallWorkflow {
  constructor(
    private readonly telephony: TelephonyProvider,
    private readonly voiceRepo?: D1VoiceRepository
  ) {}

  public async prepareCallPreview(params: {
    userId: string;
    aliasLabel: string;
    message: string;
    language: SupportedVoiceLanguage;
  }): Promise<{
    callId: string;
    recipientName: string;
    recipientPhone: string;
    previewMessage: string;
    requiresApproval: true;
  }> {
    const contact = this.voiceRepo ? await this.voiceRepo.getContactByAlias(params.userId, params.aliasLabel) : null;
    if (!contact) {
      throw new Error(`Contact alias '${params.aliasLabel}' not found or not verified.`);
    }

    const callId = `call_${crypto.randomUUID()}`;
    if (this.voiceRepo) {
      await this.voiceRepo.createVoiceCall({
        id: callId,
        recipientPhone: contact.phoneE164,
        recipientType: 'personal',
        purpose: `Personal message relay to ${contact.contactName}`,
        approvedMessage: params.message,
        status: 'awaiting_user_confirmation',
        provider: this.telephony.providerId,
        recordingEnabled: false,
      });
    }

    return {
      callId,
      recipientName: contact.contactName,
      recipientPhone: contact.phoneE164,
      previewMessage: params.message,
      requiresApproval: true,
    };
  }

  public async executeApprovedCall(params: {
    callId: string;
    recipientName: string;
    recipientPhone: string;
    approvedMessage: string;
    language: SupportedVoiceLanguage;
    consentToken: string;
  }): Promise<OutboundCallResult> {
    return this.telephony.placeAuthorizedCall({
      callId: params.callId,
      recipientPhone: params.recipientPhone,
      recipientName: params.recipientName,
      recipientType: 'personal',
      purpose: 'Personal message relay',
      scriptedMessage: params.approvedMessage,
      language: params.language,
      consentToken: params.consentToken,
      recordingEnabled: false,
    });
  }
}

export class RestaurantEnquiryWorkflow {
  constructor(
    private readonly placesService: PlacesDiscoveryService,
    private readonly telephony: TelephonyProvider
  ) {}

  public async discoverRestaurants(query: string, pinCode?: string): Promise<PlaceResult[]> {
    const res = await this.placesService.searchPlaces({ query, pinCode, maxResults: 5 });
    return res.results;
  }

  public async enquireByPhone(params: {
    place: PlaceResult;
    question: string;
    language: SupportedVoiceLanguage;
    consentToken: string;
  }): Promise<OutboundCallResult> {
    if (!params.place.phoneNumber) {
      throw new Error(`No verified phone number available for ${params.place.name}.`);
    }
    return this.telephony.placeAuthorizedCall({
      callId: `call_${crypto.randomUUID()}`,
      recipientPhone: params.place.phoneNumber,
      recipientName: params.place.name,
      recipientType: 'business',
      purpose: params.question,
      scriptedMessage: params.question,
      language: params.language,
      consentToken: params.consentToken,
      recordingEnabled: false,
    });
  }
}
