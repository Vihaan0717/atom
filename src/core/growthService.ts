import type { SecurityGateway } from './securityGateway';

export interface BusinessProfile {
  studioName: string;
  ownerName: string;
  preferredLanguage: string;
  pricingAuthority: 'OWNER_ONLY';
  services: Array<{ id: string; category: string; name: string; enabled: boolean }>;
}

export interface ProspectRecord {
  id: string;
  businessName: string;
  category: string;
  location: string;
  contactSourceUrl: string;
  publicEmail?: string;
  publicPhone?: string;
  leadScore: number;
  classification: 'HOT' | 'WARM' | 'COLD' | 'DISQUALIFIED' | 'DO_NOT_CONTACT';
  doNotContact: boolean;
}

export interface SalesFaqEntry {
  id: string;
  question: string;
  approvedAnswer?: string;
  status: 'APPROVED' | 'UNANSWERED';
}

export interface SimulatedCallResult {
  id: string;
  prospectId: string;
  mode: 'SIMULATED';
  transcript: string[];
  outcome: string;
}

const PRICING_DEFLECTION_RESPONSE =
  "Pricing depends on the exact requirements and proposed solution. I don't provide pricing estimates. I can collect your requirements and arrange a discussion with our developer.";

/**
 * AEGIS Growth (Agent 10) — Business Growth, Client Acquisition & Simulated Telecaller.
 * Enforces pricing_authority = OWNER_ONLY, DO_NOT_CONTACT suppression, and Telephony Compliance Gate.
 */
export class GrowthService {
  private profile: BusinessProfile = {
    studioName: 'AEGIS Studio',
    ownerName: 'Owner',
    preferredLanguage: 'en',
    pricingAuthority: 'OWNER_ONLY',
    services: [
      { id: 'srv-web', category: 'Full-stack Development', name: 'Full-stack web applications', enabled: true },
      { id: 'srv-ai', category: 'AI and Agentic AI', name: 'Custom AI agents & workflow automation', enabled: true },
      { id: 'srv-crm', category: 'Custom Solutions', name: 'CRM & appointment systems', enabled: true },
    ],
  };

  private prospects: ProspectRecord[] = [];
  private suppressionList = new Set<string>();
  private faqs: SalesFaqEntry[] = [];
  private calls: SimulatedCallResult[] = [];

  constructor(private readonly gateway: SecurityGateway) {}

  getProfile(): BusinessProfile {
    return this.profile;
  }

  addProspect(input: {
    businessName: string;
    category: string;
    location: string;
    contactSourceUrl: string;
    publicEmail?: string;
    publicPhone?: string;
    leadScore: number;
    hasExplicitInterest?: boolean;
  }): ProspectRecord {
    const perm = this.gateway.checkPermission('business_development', 'sales:write', 'prospect.add');
    if (!perm.allowed) throw new Error(perm.reason);

    const identifier = (input.publicEmail ?? input.publicPhone ?? input.businessName).toLowerCase();
    const isSuppressed = this.suppressionList.has(identifier);

    let classification: ProspectRecord['classification'] = 'COLD';
    if (isSuppressed) {
      classification = 'DO_NOT_CONTACT';
    } else if (input.leadScore >= 80 && input.hasExplicitInterest) {
      classification = 'HOT';
    } else if (input.leadScore >= 60) {
      classification = 'WARM';
    }

    const record: ProspectRecord = {
      id: `pros-${crypto.randomUUID()}`,
      businessName: input.businessName,
      category: input.category,
      location: input.location,
      contactSourceUrl: input.contactSourceUrl,
      publicEmail: input.publicEmail,
      publicPhone: input.publicPhone,
      leadScore: isSuppressed ? 0 : input.leadScore,
      classification,
      doNotContact: isSuppressed,
    };
    this.prospects.unshift(record);
    return record;
  }

  markDoNotContact(identifier: string): void {
    this.suppressionList.add(identifier.toLowerCase());
    for (const p of this.prospects) {
      if (
        p.publicEmail?.toLowerCase() === identifier.toLowerCase() ||
        p.publicPhone?.toLowerCase() === identifier.toLowerCase() ||
        p.businessName.toLowerCase() === identifier.toLowerCase()
      ) {
        p.doNotContact = true;
        p.classification = 'DO_NOT_CONTACT';
        p.leadScore = 0;
      }
    }
  }

  answerQuestion(question: string): { answer: string; status: 'APPROVED' | 'UNANSWERED' | 'PRICING_BLOCKED' } {
    if (/price|cost|quote|discount|how much|budget|fee/i.test(question)) {
      // Enforce immutable pricing_authority = OWNER_ONLY
      this.gateway.checkPermission('business_development', 'pricing:quote', 'sales.answer');
      return { answer: PRICING_DEFLECTION_RESPONSE, status: 'PRICING_BLOCKED' };
    }

    const match = this.faqs.find((f) => f.status === 'APPROVED' && f.question.toLowerCase() === question.toLowerCase());
    if (match?.approvedAnswer) {
      return { answer: match.approvedAnswer, status: 'APPROVED' };
    }

    this.faqs.unshift({
      id: `faq-${crypto.randomUUID()}`,
      question,
      status: 'UNANSWERED',
    });
    return {
      answer: 'Question recorded as UNANSWERED and queued for owner approval.',
      status: 'UNANSWERED',
    };
  }

  simulateCall(prospectId: string): SimulatedCallResult {
    const perm = this.gateway.checkPermission('business_development', 'sales:simulate_call', prospectId);
    if (!perm.allowed) throw new Error(perm.reason);

    const prospect = this.prospects.find((p) => p.id === prospectId);
    if (!prospect) throw new Error('Prospect not found.');
    if (prospect.doNotContact) {
      throw new Error('Call blocked: prospect is on the DO_NOT_CONTACT suppression list.');
    }

    const res: SimulatedCallResult = {
      id: `call-${crypto.randomUUID()}`,
      prospectId,
      mode: 'SIMULATED',
      transcript: [
        `AI: Hello, I am an AI assistant calling on behalf of ${this.profile.studioName}.`,
        `AI: May I ask a few quick questions about your digital workflow at ${prospect.businessName}?`,
      ],
      outcome: 'simulated_completed',
    };
    this.calls.unshift(res);
    return res;
  }

  listProspects(): ProspectRecord[] {
    return [...this.prospects];
  }

  deleteProspect(id: string): boolean {
    const perm = this.gateway.checkPermission('business_development', 'sales:write', `prospect.delete.${id}`);
    if (!perm.allowed) throw new Error(perm.reason);
    const before = this.prospects.length;
    this.prospects = this.prospects.filter((p) => p.id !== id);
    return this.prospects.length < before;
  }

  listFaqs(): SalesFaqEntry[] {
    return [...this.faqs];
  }
}
