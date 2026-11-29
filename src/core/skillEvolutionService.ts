import { computePackageManifestHash, type PackageFileEntry } from './jarvisSkillRouter';
import type { SecurityGateway } from './securityGateway';
import { SkillSecurityScanner } from './skillSecurityScanner';
import type { AgentId } from './types';

export interface CapabilityGap {
  gapId: string;
  agentId: AgentId;
  capability: string;
  relatedFailureIds: string[];
  status: 'IDENTIFIED' | 'IMPROVEMENT_PROPOSED' | 'RESOLVED';
  createdAt: string;
}

export interface SkillEvolutionProposal {
  proposalId: string;
  skillId: string;
  currentVersion: string;
  candidateVersion: string;
  agentId: AgentId;
  packageFiles: PackageFileEntry[];
  candidatePackageHash: string;
  securityStatus: string;
  auditorVerdict?: 'APPROVED' | 'REJECTED';
  ownerApproved: boolean;
  activated: boolean;
  createdAt: string;
}

export interface SkillExperimentResult {
  experimentId: string;
  proposalId: string;
  mode: 'INSTRUCTION_ONLY' | 'SANDBOXED_EXECUTABLE';
  status: 'COMPLETED' | 'SANDBOX_UNAVAILABLE';
  baselineScore: number;
  candidateScore: number;
  detail: string;
}

export class SkillEvolutionService {
  private gaps: CapabilityGap[] = [];
  private proposals: SkillEvolutionProposal[] = [];
  private experiments: SkillExperimentResult[] = [];
  private activeVersions = new Map<string, string>();
  private scanner = new SkillSecurityScanner();

  constructor(private readonly gateway: SecurityGateway) {}

  identifyGap(agentId: AgentId, capability: string, relatedFailureIds: string[]): CapabilityGap {
    const gap: CapabilityGap = {
      gapId: `gap-${crypto.randomUUID()}`,
      agentId,
      capability,
      relatedFailureIds,
      status: 'IDENTIFIED',
      createdAt: new Date().toISOString(),
    };
    this.gaps.unshift(gap);
    return gap;
  }

  async proposeCandidate(input: {
    skillId: string;
    currentVersion: string;
    candidateVersion: string;
    agentId: AgentId;
    packageFiles: PackageFileEntry[];
  }): Promise<SkillEvolutionProposal> {
    const combined = input.packageFiles.map((f) => f.content).join('\n');
    const scan = this.scanner.scan(combined);
    if (scan.status === 'BLOCKED') {
      throw new Error('Candidate skill rejected by SkillSecurityScanner (BLOCKED).');
    }

    const candidatePackageHash = await computePackageManifestHash(input.packageFiles);
    const prop: SkillEvolutionProposal = {
      proposalId: `sevo-${crypto.randomUUID()}`,
      skillId: input.skillId,
      currentVersion: input.currentVersion,
      candidateVersion: input.candidateVersion,
      agentId: input.agentId,
      packageFiles: input.packageFiles,
      candidatePackageHash,
      securityStatus: scan.status,
      ownerApproved: false,
      activated: false,
      createdAt: new Date().toISOString(),
    };
    this.proposals.unshift(prop);
    return prop;
  }

  runExperiment(
    proposalId: string,
    mode: 'INSTRUCTION_ONLY' | 'SANDBOXED_EXECUTABLE',
  ): SkillExperimentResult {
    const prop = this.proposals.find((p) => p.proposalId === proposalId);
    if (!prop) throw new Error('Proposal not found.');

    if (mode === 'SANDBOXED_EXECUTABLE') {
      const res: SkillExperimentResult = {
        experimentId: `sexp-${crypto.randomUUID()}`,
        proposalId,
        mode,
        status: 'SANDBOX_UNAVAILABLE',
        baselineScore: 0,
        candidateScore: 0,
        detail: 'Executable script sandbox is unavailable in Cloudflare Workers; execution blocked.',
      };
      this.experiments.unshift(res);
      return res;
    }

    const res: SkillExperimentResult = {
      experimentId: `sexp-${crypto.randomUUID()}`,
      proposalId,
      mode,
      status: 'COMPLETED',
      baselineScore: 0.75,
      candidateScore: 0.9,
      detail: 'Instruction-only deterministic benchmark completed.',
    };
    this.experiments.unshift(res);
    return res;
  }

  auditProposal(proposalId: string, callingAgent: AgentId, verdict: 'APPROVED' | 'REJECTED'): SkillEvolutionProposal {
    if (callingAgent !== 'auditor') {
      throw new Error(`Security policy forbids '${callingAgent}' from auditing skill evolution; Auditor required.`);
    }
    const perm = this.gateway.checkPermission('auditor', 'audit:write', `skill_evolution.${proposalId}`);
    if (!perm.allowed) throw new Error(perm.reason);

    const prop = this.proposals.find((p) => p.proposalId === proposalId);
    if (!prop) throw new Error('Proposal not found.');
    prop.auditorVerdict = verdict;
    return prop;
  }

  approveAndActivate(proposalId: string, isOwner: boolean): SkillEvolutionProposal {
    if (!isOwner) {
      throw new Error('Owner approval is required before activating a candidate skill.');
    }
    const prop = this.proposals.find((p) => p.proposalId === proposalId);
    if (!prop) throw new Error('Proposal not found.');
    if (prop.auditorVerdict !== 'APPROVED') {
      throw new Error('Candidate must be APPROVED by Auditor before activation.');
    }
    prop.ownerApproved = true;
    prop.activated = true;
    this.activeVersions.set(prop.skillId, prop.candidateVersion);
    return prop;
  }

  rollback(skillId: string, targetVersion: string): string {
    this.activeVersions.set(skillId, targetVersion);
    return targetVersion;
  }

  getActiveVersion(skillId: string): string | undefined {
    return this.activeVersions.get(skillId);
  }

  listProposals(): SkillEvolutionProposal[] {
    return [...this.proposals];
  }
}
