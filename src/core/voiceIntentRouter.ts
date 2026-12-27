/**
 * Voice & Natural Language Intent Router for AEGIS 3.0 (VOICE-01)
 * India-first multilingual classification supporting Telugu (te-IN), Hindi (hi-IN), and Indian English (en-IN).
 * 
 * Accurately discriminates:
 * - GENERAL_QUESTION (knowledge, facts, general inquiries)
 * - WEB_RESEARCH (broad search, deep dive)
 * - LOCAL_PLACE_DISCOVERY (finding nearby restaurants, stores, hospitals, ATMs)
 * - LOCAL_PLACE_COMPARE (comparing 2+ places for delivery, pricing, distance)
 * - BUSINESS_CONTACT_REQUEST (asking to call or contact a business)
 * - PERSONAL_CONTACT_CALL (asking to call or message a family member/friend)
 * - FOOD_DISCOVERY_OR_ORDER (food items, cuisines, restaurant orders)
 * - HEALTHCARE_DISCOVERY (doctors, hospitals, clinics, emergency care)
 * - EMERGENCY_OR_URGENT_HELP (112, ambulance, police, urgent danger)
 * - TASK_STATUS (checking AEGIS agent/task status)
 * - FOLLOW_UP_OR_CLARIFICATION (dialogue continuation)
 * - UNKNOWN (fallback for ambiguous utterances)
 */

export type VoiceIntentType =
  | 'GENERAL_QUESTION'
  | 'WEB_RESEARCH'
  | 'LOCAL_PLACE_DISCOVERY'
  | 'LOCAL_PLACE_COMPARE'
  | 'BUSINESS_CONTACT_REQUEST'
  | 'PERSONAL_CONTACT_CALL'
  | 'FOOD_DISCOVERY_OR_ORDER'
  | 'HEALTHCARE_DISCOVERY'
  | 'EMERGENCY_OR_URGENT_HELP'
  | 'TASK_STATUS'
  | 'FOLLOW_UP_OR_CLARIFICATION'
  | 'UNKNOWN';

export type SupportedVoiceLanguage = 'en-IN' | 'te-IN' | 'hi-IN';

export interface LocationSlot {
  explicitLocation?: string;
  pinCode?: string;
  landmark?: string;
  isNearMe: boolean;
}

export interface ExtractedEntities {
  targetEntity?: string; // e.g. "paneer pizza", "Apollo pharmacy", "Mom"
  cuisineOrCategory?: string; // e.g. "pizza", "pharmacy", "dentist"
  location?: LocationSlot;
  contactAlias?: string; // e.g. "mother", "mom", "brother", "manager"
  actionRequested?: 'find' | 'compare' | 'call' | 'order' | 'check_status';
  urgencyLevel?: 'low' | 'normal' | 'urgent' | 'emergency';
}

export interface IntentRouteResult {
  intent: VoiceIntentType;
  confidence: number;
  detectedLanguage: SupportedVoiceLanguage;
  entities: ExtractedEntities;
  requiresTelephony: boolean;
  requiresPlaceSearch: boolean;
  requiresClarification: boolean;
  suggestedClarificationPrompt?: string;
  routedHandler: 'general_rag' | 'places_engine' | 'telephony_consent_gate' | 'emergency_escalation' | 'task_runtime';
}

export interface IntentRoutingInput {
  utterance: string;
  contextLanguage?: SupportedVoiceLanguage;
  lastTurnIntent?: VoiceIntentType;
  userDefaultLocation?: {
    city?: string;
    area?: string;
    pinCode?: string;
    latitude?: number;
    longitude?: number;
  };
}

export class VoiceIntentRouter {
  /**
   * Route user speech or text utterance to structured intent and extracted slots.
   */
  public route(input: IntentRoutingInput): IntentRouteResult {
    const rawText = input.utterance.trim();
    if (!rawText) {
      return {
        intent: 'UNKNOWN',
        confidence: 0,
        detectedLanguage: input.contextLanguage || 'en-IN',
        entities: {},
        requiresTelephony: false,
        requiresPlaceSearch: false,
        requiresClarification: true,
        suggestedClarificationPrompt: 'I could not hear anything. Could you please repeat that?',
        routedHandler: 'general_rag',
      };
    }

    const detectedLanguage = this.detectLanguage(rawText, input.contextLanguage);
    const normalized = rawText.toLowerCase();

    // 1. Emergency Detection (highest priority)
    if (this.isEmergency(normalized)) {
      return {
        intent: 'EMERGENCY_OR_URGENT_HELP',
        confidence: 0.99,
        detectedLanguage,
        entities: {
          urgencyLevel: 'emergency',
          actionRequested: 'call',
        },
        requiresTelephony: false, // In emergency, prompt direct dial to 112 / 108 rather than automated proxy
        requiresPlaceSearch: false,
        requiresClarification: false,
        suggestedClarificationPrompt: 'Emergency detected. Please dial 112 (National Emergency Helpline) or 108 (Ambulance) directly from your phone.',
        routedHandler: 'emergency_escalation',
      };
    }

    // 2. Personal Contact Calling ("Call my mother / mom / brother")
    const personalCallMatch = this.detectPersonalCall(normalized, detectedLanguage);
    if (personalCallMatch.isMatch) {
      return {
        intent: 'PERSONAL_CONTACT_CALL',
        confidence: 0.95,
        detectedLanguage,
        entities: {
          contactAlias: personalCallMatch.alias,
          actionRequested: 'call',
          urgencyLevel: 'normal',
        },
        requiresTelephony: true,
        requiresPlaceSearch: false,
        requiresClarification: false,
        routedHandler: 'telephony_consent_gate',
      };
    }

    // 3. Business Contact Request ("Call this restaurant", "Call Apollo pharmacy", "ఫోన్ చేసి అడుగు")
    const businessCallMatch = this.detectBusinessCall(normalized, detectedLanguage);
    if (businessCallMatch.isMatch) {
      return {
        intent: 'BUSINESS_CONTACT_REQUEST',
        confidence: 0.92,
        detectedLanguage,
        entities: {
          targetEntity: businessCallMatch.target,
          actionRequested: 'call',
        },
        requiresTelephony: true,
        requiresPlaceSearch: true, // may need to find number first
        requiresClarification: false,
        routedHandler: 'telephony_consent_gate',
      };
    }

    // 4. Place Comparison ("compare", "which is better", "ఏది బెస్ట్", "కంపేర్ చేయి", "तुलना करो")
    if (this.isPlaceCompare(normalized)) {
      const entities = this.extractLocationAndKeywords(rawText, normalized);
      return {
        intent: 'LOCAL_PLACE_COMPARE',
        confidence: 0.9,
        detectedLanguage,
        entities: {
          ...entities,
          actionRequested: 'compare',
        },
        requiresTelephony: false,
        requiresPlaceSearch: true,
        requiresClarification: !entities.location?.isNearMe && !entities.location?.explicitLocation && !input.userDefaultLocation,
        suggestedClarificationPrompt: 'Which area or PIN code would you like me to compare places in?',
        routedHandler: 'places_engine',
      };
    }

    // 5. Food Discovery or Order ("find pizza places", "బిర్యానీ రెస్టారెంట్లు", "pizza near me", "paneer butter masala")
    if (this.isFoodDiscovery(normalized)) {
      const entities = this.extractLocationAndKeywords(rawText, normalized);
      return {
        intent: 'FOOD_DISCOVERY_OR_ORDER',
        confidence: 0.92,
        detectedLanguage,
        entities: {
          ...entities,
          actionRequested: 'find',
        },
        requiresTelephony: false,
        requiresPlaceSearch: true,
        requiresClarification: !entities.location?.isNearMe && !entities.location?.explicitLocation && !input.userDefaultLocation,
        suggestedClarificationPrompt: 'Please tell me your current area or PIN code to find food places near you.',
        routedHandler: 'places_engine',
      };
    }

    // 6. Healthcare Discovery ("hospital near me", "pharmacy", "వైద్యశాల", "दवा की दुकान", "dentist")
    if (this.isHealthcareDiscovery(normalized)) {
      const entities = this.extractLocationAndKeywords(rawText, normalized);
      return {
        intent: 'HEALTHCARE_DISCOVERY',
        confidence: 0.92,
        detectedLanguage,
        entities: {
          ...entities,
          actionRequested: 'find',
          urgencyLevel: 'normal',
        },
        requiresTelephony: false,
        requiresPlaceSearch: true,
        requiresClarification: !entities.location?.isNearMe && !entities.location?.explicitLocation && !input.userDefaultLocation,
        suggestedClarificationPrompt: 'Which location or hospital area should I search near?',
        routedHandler: 'places_engine',
      };
    }

    // 7. General Local Place Discovery ("places near me", "petrol bunk", "atm nearby", "సూపర్ మార్కెట్")
    if (this.isLocalDiscovery(normalized)) {
      const entities = this.extractLocationAndKeywords(rawText, normalized);
      return {
        intent: 'LOCAL_PLACE_DISCOVERY',
        confidence: 0.88,
        detectedLanguage,
        entities: {
          ...entities,
          actionRequested: 'find',
        },
        requiresTelephony: false,
        requiresPlaceSearch: true,
        requiresClarification: !entities.location?.isNearMe && !entities.location?.explicitLocation && !input.userDefaultLocation,
        suggestedClarificationPrompt: 'Could you share your location or area so I can find places near you?',
        routedHandler: 'places_engine',
      };
    }

    // 8. Task Status ("status of my task", "is my task done", "టాస్క్ స్టేటస్")
    if (this.isTaskStatus(normalized)) {
      return {
        intent: 'TASK_STATUS',
        confidence: 0.9,
        detectedLanguage,
        entities: {
          actionRequested: 'check_status',
        },
        requiresTelephony: false,
        requiresPlaceSearch: false,
        requiresClarification: false,
        routedHandler: 'task_runtime',
      };
    }

    // 9. Web Research ("research quantum computing", "search the web for TS 5.5 features")
    if (this.isWebResearch(normalized)) {
      return {
        intent: 'WEB_RESEARCH',
        confidence: 0.85,
        detectedLanguage,
        entities: {
          targetEntity: rawText,
        },
        requiresTelephony: false,
        requiresPlaceSearch: false,
        requiresClarification: false,
        routedHandler: 'general_rag',
      };
    }

    // 10. General Question fallback (Default knowledge/conversation query)
    return {
      intent: 'GENERAL_QUESTION',
      confidence: 0.8,
      detectedLanguage,
      entities: {
        targetEntity: rawText,
      },
      requiresTelephony: false,
      requiresPlaceSearch: false,
      requiresClarification: false,
      routedHandler: 'general_rag',
    };
  }

  // Language Detection heuristic (Telugu Unicode range 0C00-0C7F, Devanagari Hindi 0900-097F)
  private detectLanguage(text: string, contextLanguage?: SupportedVoiceLanguage): SupportedVoiceLanguage {
    let teluguChars = 0;
    let devanagariChars = 0;

    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code >= 0x0c00 && code <= 0x0c7f) teluguChars++;
      else if (code >= 0x0900 && code <= 0x097f) devanagariChars++;
    }

    if (teluguChars > 0 && teluguChars >= devanagariChars) return 'te-IN';
    if (devanagariChars > 0) return 'hi-IN';

    // Romanized Telugu/Hindi cues (including Hyderabad-style Telugu-English code-switching)
    const lower = text.toLowerCase();
    if (
      /\b(daggara|cheppu|kavale|kavali|unnaya|babu|evaru|emi|enti|ela|ekkada|chey|cheyyi|cheyandi|chesko|chudu|ammaki|anna|akka|undi|ledu|manchi|pettu|pampu)\b/.test(
        lower
      )
    ) {
      return 'te-IN';
    }
    if (/\b(kaha|bhaiya|karo|batao|kripya|pass|hai|chahiye|dekho|kaisa|kitna)\b/.test(lower)) return 'hi-IN';

    return contextLanguage || 'en-IN';
  }

  private isEmergency(text: string): boolean {
    return (
      /\b(emergency|ambulance|police|fire|112|108|100|heart attack|accident|urgent help)\b/i.test(text) ||
      /(చాలా అత్యవసరం|యాక్సిడెంట్|ఆపద|రక్షించండి)/.test(text) ||
      /(मदद करो|आपातकालीन|दुर्घटना)/.test(text)
    );
  }

  private detectPersonalCall(text: string, _lang: SupportedVoiceLanguage): { isMatch: boolean; alias?: string } {
    // English: call my mom / mother / dad / father / brother / sister / wife / husband / son / daughter
    const enMatch = text.match(/\b(?:call|phone|ring|dial|message)\s+(?:my\s+)?(mother|mom|mummy|amma|father|dad|daddy|nanna|brother|anna|thammudu|bhaiya|bhai|sister|akka|chelli|behen|didi|wife|husband|son|daughter|boss|friend)\b/i);
    if (enMatch) {
      const alias = this.normalizeAlias(enMatch[1]);
      return { isMatch: true, alias };
    }

    // Telugu: అమ్మకి కాల్ చెయ్యి, నాన్నకి ఫోన్ చేయి, అన్నయ్యకి కాల్ చేయి
    const teMatch = text.match(/(అమ్మ|నాన్న|అన్న|అన్నయ్య|తమ్ముడు|అక్క|చెల్లి|భార్య|భర్త)(?:కి|కు)?\s*(?:కాల్|ఫోన్)\s*(?:చేయి|చెయ్యి|చెప్పు)?/);
    if (teMatch) {
      return { isMatch: true, alias: this.normalizeAlias(teMatch[1]) };
    }

    // Hindi: माँ को कॉल करो, पापा को फोन लगाओ, भाई को कॉल करो
    const hiMatch = text.match(/(माँ|मम्मी|पापा|पिताजी|भाई|बहन|पत्नी|पति)(?: को)?\s*(?:कॉल|फोन)\s*(?:करो|लगाओ|कीजिए)?/);
    if (hiMatch) {
      return { isMatch: true, alias: this.normalizeAlias(hiMatch[1]) };
    }

    return { isMatch: false };
  }

  private normalizeAlias(raw: string): string {
    const lower = raw.toLowerCase();
    if (['mom', 'mummy', 'mother', 'amma', 'అమ్మ', 'माँ', 'मम्मी'].includes(lower)) return 'mother';
    if (['dad', 'daddy', 'father', 'nanna', 'నాన్న', 'पापा', 'पिताजी'].includes(lower)) return 'father';
    if (['brother', 'anna', 'annayya', 'thammudu', 'అన్న', 'అన్నయ్య', 'తమ్ముడు', 'भाई', 'bhai', 'bhaiya'].includes(lower)) return 'brother';
    if (['sister', 'akka', 'chelli', 'అక్క', 'చెల్లి', 'बहन', 'behen', 'didi'].includes(lower)) return 'sister';
    return lower;
  }

  private detectBusinessCall(text: string, _lang: SupportedVoiceLanguage): { isMatch: boolean; target?: string } {
    const enMatch = text.match(/\b(?:call|phone|ring|contact)\s+(?:the\s+)?(?:restaurant|shop|store|pharmacy|hotel|hospital|them|this place|the place|([^.,?]+?))\s*(?:and ask|to ask|whether|if|\?|$)/i);
    if (enMatch && !/\b(?:my\s+(?:mom|dad|mother|father|brother|sister))\b/i.test(text)) {
      return { isMatch: true, target: enMatch[1]?.trim() || 'business' };
    }

    if (/(?:రెస్టారెంట్|హోటల్|షాప్|దుకాణం|ఫార్మసీ)(?:కి|కు)?\s*(?:కాల్|ఫోన్)\s*(?:చేసి|చెయ్యి)/.test(text)) {
      return { isMatch: true, target: 'business' };
    }

    if (/(?:दुकान|रेस्टोरेंट|होटल|फार्मेसी)(?: को)?\s*(?:कॉल|फोन)\s*(?:करो|लगाओ)/.test(text)) {
      return { isMatch: true, target: 'business' };
    }

    return { isMatch: false };
  }

  private isPlaceCompare(text: string): boolean {
    return (
      /\b(compare|which is better|which one is best|versus|vs)\b/i.test(text) ||
      /(కంపేర్|ఏది బాగుంది|ఏది బెస్ట్)/.test(text) ||
      /(तुलना|कौनसा अच्छा है|कौन सा बेहतर है)/.test(text)
    );
  }

  private isFoodDiscovery(text: string): boolean {
    return (
      /\b(pizza|burger|biryani|dosa|idli|restaurant|food|dhaba|paneer|takeaway|delivery|dine-in)\b/i.test(text) ||
      /(టేస్టీ|బిర్యానీ|పిజ్జా|భోజనం|రెస్టారెంట్|రెస్టారెంట్లు|టిఫిన్)/.test(text) ||
      /(खाना|रेस्टोरेंट|पिज्जा|बिरयानी|पनीर|ढाबा)/.test(text)
    );
  }

  private isHealthcareDiscovery(text: string): boolean {
    return (
      /\b(hospital|clinic|pharmacy|chemist|medical store|doctor|dentist|pediatrician)\b/i.test(text) ||
      /(ఆసుపత్రి|డాక్టర్|మందుల షాపు|వైద్యశాల|క్లినిక్)/.test(text) ||
      /(अस्पताल|डॉक्टर|दवाखाना|क्लिनिक|मेडिकल स्टोर|दवा की दुकान)/.test(text)
    );
  }

  private isLocalDiscovery(text: string): boolean {
    return (
      /\b(near me|nearby|around here|in this area|petrol pump|fuel station|atm|supermarket|grocery|mall|salon)\b/i.test(text) ||
      /(నా దగ్గర|దగ్గర్లో|ఎక్కడ ఉంది|సమీపంలో)/.test(text) ||
      /(पास में|आसपास|नजदीक|कहाँ है)/.test(text)
    );
  }

  private isTaskStatus(text: string): boolean {
    return /\b(task status|job status|progress of task|is it done|what are you doing|టాస్క్ స్టేటస్|పని ఎంతవరకు వచ్చింది|काम कहाँ तक पहुँचा|टास्क का स्टेटस)\b/i.test(text);
  }

  private isWebResearch(text: string): boolean {
    return /\b(research|deep dive|search the web|find articles|look up papers|explain the difference between|ఎక్స్ప్లెయిన్|వివరించు|समझाओ)\b/i.test(text);
  }

  private extractLocationAndKeywords(raw: string, lower: string): ExtractedEntities {
    const isNearMe =
      /\b(near me|nearby|around here|close to me|around me)\b/i.test(lower) ||
      /(నా దగ్గర|దగ్గర్లో|సమీపంలో|ఎక్కడ ఉంది)/.test(lower) ||
      /(पास में|आसपास|नजदीक|कहाँ है)/.test(lower);

    // Extract PIN code (6 digit Indian postal code: 110001 to 899999)
    const pinMatch = raw.match(/\b([1-9][0-9]{5})\b/);
    const pinCode = pinMatch ? pinMatch[1] : undefined;

    // Explicit area/city cues (e.g., "in Madhapur", "at Indiranagar", "in Bengaluru", "హైదరాబాద్ లో")
    const areaMatch = raw.match(/\b(?:in|at|near|around)\s+([A-Za-z0-9\s]+?)(?:\s+(?:that|which|for|and|,|\.|$))/i);
    const explicitLocation = areaMatch ? areaMatch[1].trim() : undefined;

    // Cuisine / Category Extraction
    let cuisineOrCategory: string | undefined;
    if (/\bpizza\b/i.test(lower)) cuisineOrCategory = 'pizza';
    else if (/\bbiryani\b/i.test(lower)) cuisineOrCategory = 'biryani';
    else if (/\bpharmacy|chemist\b/i.test(lower)) cuisineOrCategory = 'pharmacy';
    else if (/\bhospital\b/i.test(lower)) cuisineOrCategory = 'hospital';
    else if (/\batm\b/i.test(lower)) cuisineOrCategory = 'atm';
    else if (/\bpetrol|fuel\b/i.test(lower)) cuisineOrCategory = 'petrol_station';

    return {
      cuisineOrCategory,
      targetEntity: cuisineOrCategory,
      location: {
        explicitLocation,
        pinCode,
        isNearMe,
      },
    };
  }
}
