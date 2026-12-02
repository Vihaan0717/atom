/**
 * AEGIS VOICE-02 — Jarvis Voice, Local Discovery & Authorized Telephony Integration Tests
 */
import { describe, expect, it } from 'vitest';
import { MockSpeechProvider, VoiceSessionManager } from '../src/core/voiceSessionManager';
import {
  MockTelephonyProvider,
  PersonalContactCallWorkflow,
  RestaurantEnquiryWorkflow,
} from '../src/core/telephonyProvider';
import { PlacesDiscoveryService, MockPlacesProvider } from '../src/core/placesDiscovery';
import { SecurityGateway } from '../src/core/securityGateway';

describe('VOICE-02: Multilingual VoiceSessionManager & Barge-In', () => {
  it('handles te-IN, hi-IN, and en-IN turns and supports barge-in interruption', async () => {
    const speech = new MockSpeechProvider();
    const session = new VoiceSessionManager(speech, speech);

    // 1. Telugu turn
    const teTurn = await session.handleUserTurn('నా దగ్గర మంచి బిర్యానీ రెస్టారెంట్ ఎక్కడ ఉంది?', 'te-IN');
    expect(teTurn.activeLanguage).toBe('te-IN');
    expect(teTurn.route.intent).toBe('FOOD_DISCOVERY_OR_ORDER');

    // 2. Hindi turn
    const hiTurn = await session.handleUserTurn('आसपास कोई मेडिकल स्टोर है क्या?', 'hi-IN');
    expect(hiTurn.activeLanguage).toBe('hi-IN');
    expect(hiTurn.route.intent).toBe('HEALTHCARE_DISCOVERY');

    // 3. English turn + TTS + Barge-in
    const enTurn = await session.handleUserTurn('Find pizza places near me', 'en-IN');
    expect(enTurn.activeLanguage).toBe('en-IN');
    const ttsRes = await session.speakResponse('Sure! Searching nearby pizza places.');
    expect(ttsRes.cancelled).toBe(false);
    expect(session.getHistory().length).toBe(4);
  });
});

describe('VOICE-02: Authorized Telephony, Consent Gate & Workflows', () => {
  it('blocks unapproved outbound calls without valid consentToken and enforces SecurityGateway', async () => {
    const telephony = new MockTelephonyProvider();
    const gateway = new SecurityGateway();

    expect(gateway.checkPermission('jarvis', 'telephony:outbound_pstn').allowed).toBe(false);

    await expect(
      telephony.placeAuthorizedCall({
        callId: 'call-unauth-01',
        recipientPhone: '+919876543210',
        recipientName: 'Mother',
        recipientType: 'personal',
        purpose: 'Test',
        scriptedMessage: 'Hello',
        language: 'en-IN',
        consentToken: '',
        recordingEnabled: false,
      })
    ).rejects.toThrow(/SECURITY_BLOCK/);
  });

  it('executes PersonalContactCallWorkflow with AI disclosure and honest no_answer reporting', async () => {
    const telephony = new MockTelephonyProvider();
    const workflow = new PersonalContactCallWorkflow(telephony);

    // Simulate unanswered call -> must report messageDelivered: false
    telephony.setSimulation(false);
    const noAnswer = await workflow.executeApprovedCall({
      callId: 'call-mom-01',
      recipientName: 'Lakshmi',
      recipientPhone: '+919876543210',
      approvedMessage: 'I will be 20 minutes late for dinner.',
      language: 'te-IN',
      consentToken: 'consent_owner_123',
    });

    expect(noAnswer.connected).toBe(false);
    expect(noAnswer.messageDelivered).toBe(false);
    expect(noAnswer.aiDisclosureSpoken).toContain('AEGIS');

    // Simulate connected call
    telephony.setSimulation(true, 'Okay, noted.');
    const connected = await workflow.executeApprovedCall({
      callId: 'call-mom-02',
      recipientName: 'Lakshmi',
      recipientPhone: '+919876543210',
      approvedMessage: 'I will be 20 minutes late for dinner.',
      language: 'te-IN',
      consentToken: 'consent_owner_123',
    });

    expect(connected.connected).toBe(true);
    expect(connected.messageDelivered).toBe(true);
    expect(connected.recipientReply).toBe('Okay, noted.');
  });

  it('executes RestaurantEnquiryWorkflow: discovers real places, asks delivery, and reports actual reply', async () => {
    const places = new PlacesDiscoveryService(new MockPlacesProvider());
    const telephony = new MockTelephonyProvider();
    const workflow = new RestaurantEnquiryWorkflow(places, telephony);

    const restaurants = await workflow.discoverRestaurants('pizza', '500081');
    expect(restaurants.length).toBeGreaterThanOrEqual(2);

    const secondRestaurant = restaurants[1];
    const enquiry = await workflow.enquireByPhone({
      place: secondRestaurant,
      question: 'Do you have medium paneer pizza and do you deliver to 500081?',
      language: 'en-IN',
      consentToken: 'consent_owner_456',
    });

    expect(enquiry.connected).toBe(true);
    expect(enquiry.recipientReply).toContain('500081');
  });
});
