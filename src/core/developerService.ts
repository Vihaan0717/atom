import type { SecurityGateway } from './securityGateway';

export interface RepoSummary {
  fullName: string;
  defaultBranch: string;
  private: boolean;
}

export interface PullRequestResult {
  number: number;
  title: string;
  branch: string;
  baseBranch: string;
  url: string;
  status: 'open' | 'mock_open';
}

export interface GitHubAdapter {
  readonly mode: 'mock' | 'github-rest';
  listRepositories(): Promise<RepoSummary[]>;
  createBranch(repo: string, branchName: string, fromBranch: string): Promise<{ branch: string }>;
  createPullRequest(
    repo: string,
    title: string,
    headBranch: string,
    baseBranch: string,
    summary: string,
  ): Promise<PullRequestResult>;
}

const PROTECTED_BRANCHES = new Set(['main', 'master', 'production', 'prod']);

export class MockGitHubAdapter implements GitHubAdapter {
  readonly mode = 'mock' as const;
  private branches = new Set<string>(['main']);
  private prs: PullRequestResult[] = [];
  private prSeq = 1;

  async listRepositories(): Promise<RepoSummary[]> {
    return [
      { fullName: 'aegis-owner/aegis-3-0', defaultBranch: 'main', private: true },
    ];
  }

  async createBranch(_repo: string, branchName: string, _fromBranch: string): Promise<{ branch: string }> {
    if (PROTECTED_BRANCHES.has(branchName)) {
      throw new Error(`Protected branch '${branchName}' cannot be modified directly.`);
    }
    this.branches.add(branchName);
    return { branch: branchName };
  }

  async createPullRequest(
    repo: string,
    title: string,
    headBranch: string,
    baseBranch: string,
    _summary: string,
  ): Promise<PullRequestResult> {
    if (PROTECTED_BRANCHES.has(headBranch)) {
      throw new Error(`Cannot use protected branch '${headBranch}' as PR head.`);
    }
    const pr: PullRequestResult = {
      number: this.prSeq++,
      title,
      branch: headBranch,
      baseBranch,
      url: `https://github.com/${repo}/pull/${this.prSeq - 1}`,
      status: 'mock_open',
    };
    this.prs.unshift(pr);
    return pr;
  }
}

/**
 * Developer (Agent 04) — Software Engineering.
 * Enforces SecurityGateway and blocks direct writes to protected branches.
 */
export class DeveloperService {
  constructor(
    private readonly github: GitHubAdapter,
    private readonly gateway: SecurityGateway,
  ) {}

  async inspectRepositories(): Promise<RepoSummary[]> {
    const perm = this.gateway.checkPermission('developer', 'code:read', 'github.repos');
    if (!perm.allowed) throw new Error(perm.reason);
    return this.github.listRepositories();
  }

  async createIsolatedBranch(repo: string, branchName: string, baseBranch = 'main'): Promise<{ branch: string }> {
    const perm = this.gateway.checkPermission('developer', 'code:write_sandbox', `${repo}:${branchName}`);
    if (!perm.allowed) throw new Error(perm.reason);
    if (PROTECTED_BRANCHES.has(branchName)) {
      throw new Error(`Security policy forbids direct modification of protected branch '${branchName}'.`);
    }
    return this.github.createBranch(repo, branchName, baseBranch);
  }

  async openPullRequest(
    repo: string,
    title: string,
    headBranch: string,
    baseBranch = 'main',
    summary = 'Automated AEGIS Developer PR',
  ): Promise<PullRequestResult> {
    const perm = this.gateway.checkPermission('developer', 'code:write_sandbox', `${repo}:pr`);
    if (!perm.allowed) throw new Error(perm.reason);
    return this.github.createPullRequest(repo, title, headBranch, baseBranch, summary);
  }
}
