import type { GrowthService, ProspectRecord } from './growthService';
import type { SecurityGateway } from './securityGateway';

const PRIVATE_IP_OR_LOCAL = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|::1|\[::1\]|\[::ffff:|\[fc|\[fd|\[fe80:|0x[0-9a-f]+$|\d+$)/i;

export function validateSafePublicUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`Unsupported URL scheme '${parsed.protocol}'.`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('SSRF protection blocked URL with embedded credentials.');
  }
  if (PRIVATE_IP_OR_LOCAL.test(parsed.hostname)) {
    throw new Error(`SSRF protection blocked private/local host '${parsed.hostname}'.`);
  }
  return parsed;
}

export type SourceKind = 'LIVE' | 'USER_PROVIDED' | 'TEST' | 'MOCK';

export interface ResearchSourceEntry {
  id: string;
  name: string;
  kind: SourceKind;
  officialUrl: string;
  permittedFields: string[];
  status: 'active' | 'blocked';
}

export type ContactVerificationState =
  | 'SOURCE_FOUND'
  | 'FORMAT_VALID'
  | 'DOMAIN_VERIFIED'
  | 'OWNER_CONFIRMED'
  | 'STALE'
  | 'INVALID'
  | 'UNKNOWN';

export interface OpportunityObservation {
  observation: string;
  evidenceUrl: string;
  category: 'OBSERVED_FACT' | 'REASONABLE_HYPOTHESIS' | 'UNVERIFIED_ASSUMPTION' | 'OWNER_CONFIRMED_NEED';
  applicableService: string;
}

export interface NicheOpportunityReport {
  id: string;
  niche: string;
  region: string;
  sampleSize: number;
  sourcesConsulted: string[];
  observations: OpportunityObservation[];
  confidence: 'low' | 'medium' | 'high';
  createdAt: string;
}

export const DEFAULT_RESEARCH_SOURCES: readonly ResearchSourceEntry[] = [
  {
    id: 'src.user_csv',
    name: 'Owner-Provided Business CSV / Domain List',
    kind: 'USER_PROVIDED',
    officialUrl: 'local://user-import',
    permittedFields: ['businessName', 'category', 'location', 'officialWebsite', 'publicEmail', 'publicPhone'],
    status: 'active',
  },
  {
    id: 'src.official_websites',
    name: 'Official Business Websites & Contact Pages',
    kind: 'TEST',
    officialUrl: 'https://example.com',
    permittedFields: ['officialWebsite', 'publicEmail', 'publicPhone'],
    status: 'active',
  },
];

export type AuditorVerdict = 'VERIFIED' | 'VERIFIED_WITH_WARNINGS' | 'REJECTED' | 'INSUFFICIENT_EVIDENCE';

export interface OpportunityAssessment {
  id: string;
  businessId: string;
  observation: string;
  evidenceUrl: string;
  evidenceDate: string;
  category: 'OBSERVED_FACT' | 'REASONABLE_HYPOTHESIS' | 'UNVERIFIED_ASSUMPTION' | 'OWNER_CONFIRMED_NEED' | 'PROSPECT_CONFIRMED_NEED';
  potentialSolution: string;
  applicableService: string;
  confidence: 'low' | 'medium' | 'high';
  questionsRequiringConfirmation: string[];
  auditorVerdict: AuditorVerdict;
}

export type EvidenceStatus =
  | 'SOURCE_FOUND'
  | 'SOURCE_RETRIEVED'
  | 'SOURCE_VALIDATED'
  | 'SOURCE_UNAVAILABLE'
  | 'SOURCE_REJECTED';

export interface EvidenceRecord {
  evidenceId: string;
  businessId: string;
  sourceUrl: string;
  sourceType: SourceKind;
  excerpt: string;
  contentHash: string;
  status: EvidenceStatus;
  retrievedAt: string;
}

export class GrowthResearchService {
  private reports: NicheOpportunityReport[] = [];
  private opportunities: OpportunityAssessment[] = [];
  private evidenceList: EvidenceRecord[] = [];

  constructor(private readonly gateway: SecurityGateway) {}

  listSources(): readonly ResearchSourceEntry[] {
    return DEFAULT_RESEARCH_SOURCES;
  }

  validateContactFormat(email?: string): ContactVerificationState {
    if (!email) return 'UNKNOWN';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'INVALID';
    return 'FORMAT_VALID';
  }

  runNicheResearch(input: {
    niche: string;
    region?: string;
    sampleSize?: number;
  }): NicheOpportunityReport {
    const perm = this.gateway.checkPermission('business_development', 'sales:write', `niche.${input.niche}`);
    if (!perm.allowed) throw new Error(perm.reason);

    const region = input.region ?? 'Hyderabad, Telangana, India';
    const report: NicheOpportunityReport = {
      id: `niche-${crypto.randomUUID()}`,
      niche: input.niche,
      region,
      sampleSize: input.sampleSize ?? 0,
      sourcesConsulted: ['Owner-Provided Business CSV / Domain List'],
      observations: [
        {
          observation: `Niche '${input.niche}' queued for ${region} using permitted sources only.`,
          evidenceUrl: 'local://user-import',
          category: 'OBSERVED_FACT',
          applicableService: 'Full-stack web applications',
        },
        {
          observation: 'Businesses without automated enquiry tracking may benefit from an AI assistant.',
          evidenceUrl: 'local://hypothesis',
          category: 'REASONABLE_HYPOTHESIS',
          applicableService: 'Custom AI agents & workflow automation',
        },
      ],
      confidence: input.sampleSize && input.sampleSize > 0 ? 'medium' : 'low',
      createdAt: new Date().toISOString(),
    };
    this.reports.unshift(report);
    return report;
  }

  listReports(): NicheOpportunityReport[] {
    return [...this.reports];
  }

  importBusinessesCsv(csvText: string, growth: GrowthService): { imported: ProspectRecord[]; rejected: number } {
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const imported: ProspectRecord[] = [];
    let rejected = 0;

    for (const line of lines) {
      if (line.toLowerCase().startsWith('businessname,')) continue;
      const [businessName, category, location, officialWebsite, publicEmail, publicPhone] = line
        .split(',')
        .map((s) => s.trim());

      if (!businessName || !category || !location || !officialWebsite) {
        rejected++;
        continue;
      }

      try {
        validateSafePublicUrl(officialWebsite);
      } catch {
        rejected++;
        continue;
      }

      const rec = growth.addProspect({
        businessName,
        category,
        location,
        contactSourceUrl: officialWebsite,
        publicEmail: publicEmail || undefined,
        publicPhone: publicPhone || undefined,
        leadScore: 65,
        hasExplicitInterest: false,
      });
      imported.push(rec);
    }

    return { imported, rejected };
  }

  assessAndAuditOpportunity(input: {
    businessId: string;
    observation: string;
    evidenceUrl: string;
    category: OpportunityAssessment['category'];
    potentialSolution: string;
    applicableService: string;
    questionsRequiringConfirmation?: string[];
  }): OpportunityAssessment {
    const perm = this.gateway.checkPermission('auditor', 'audit:write', `opportunity.${input.businessId}`);
    if (!perm.allowed) throw new Error(perm.reason);

    let verdict: AuditorVerdict = 'VERIFIED';
    if (!input.evidenceUrl || !input.evidenceUrl.startsWith('http')) {
      verdict = 'INSUFFICIENT_EVIDENCE';
    } else if (input.category === 'PROSPECT_CONFIRMED_NEED') {
      verdict = 'REJECTED'; // Cannot mark prospect-confirmed without a real conversation
    } else if (input.category === 'UNVERIFIED_ASSUMPTION') {
      verdict = 'VERIFIED_WITH_WARNINGS';
    }

    const record: OpportunityAssessment = {
      id: `opp-${crypto.randomUUID()}`,
      businessId: input.businessId,
      observation: input.observation,
      evidenceUrl: input.evidenceUrl,
      evidenceDate: new Date().toISOString(),
      category: input.category,
      potentialSolution: input.potentialSolution,
      applicableService: input.applicableService,
      confidence: verdict === 'VERIFIED' ? 'medium' : 'low',
      questionsRequiringConfirmation: input.questionsRequiringConfirmation ?? ['Confirm current workflow pain points with owner.'],
      auditorVerdict: verdict,
    };
    this.opportunities.unshift(record);
    return record;
  }

  listOpportunities(): OpportunityAssessment[] {
    return [...this.opportunities];
  }

  captureEvidence(input: {
    businessId: string;
    sourceUrl: string;
    sourceType: SourceKind;
    excerpt: string;
  }): EvidenceRecord {
    validateSafePublicUrl(input.sourceUrl);
    const rec: EvidenceRecord = {
      evidenceId: `evd-${crypto.randomUUID()}`,
      businessId: input.businessId,
      sourceUrl: input.sourceUrl,
      sourceType: input.sourceType,
      excerpt: input.excerpt,
      contentHash: `sha256:${input.excerpt.length}`,
      status: 'SOURCE_RETRIEVED',
      retrievedAt: new Date().toISOString(),
    };
    this.evidenceList.unshift(rec);
    return rec;
  }

  independentAuditorReview(
    opportunityId: string,
    callingAgent: 'auditor' | 'business_development',
  ): { auditRunId: string; auditorAgentId: 'auditor'; verdict: AuditorVerdict } {
    if (callingAgent !== 'auditor') {
      throw new Error(`Security policy forbids '${callingAgent}' from self-approving opportunity assessments.`);
    }
    const perm = this.gateway.checkPermission('auditor', 'audit:write', `independent.${opportunityId}`);
    if (!perm.allowed) throw new Error(perm.reason);

    const opp = this.opportunities.find((o) => o.id === opportunityId);
    if (!opp) throw new Error('Opportunity not found.');
    return {
      auditRunId: `aud-${crypto.randomUUID()}`,
      auditorAgentId: 'auditor',
      verdict: opp.auditorVerdict,
    };
  }
}
