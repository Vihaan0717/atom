export interface CiStage {
  name: string;
  status: 'pending' | 'running' | 'passed' | 'failed';
}

export interface CiPipelineRun {
  id: string;
  repo: string;
  branch: string;
  commitSha: string;
  status: 'running' | 'passed' | 'failed';
  stages: CiStage[];
  startedAt: string;
}

export class CicdService {
  private runs: CiPipelineRun[] = [
    {
      id: 'ci-run-1',
      repo: 'aegis-owner/aegis-3-0',
      branch: 'aegis/phase5-swarm',
      commitSha: 'local-head',
      status: 'passed',
      stages: [
        { name: 'Checkout & Install', status: 'passed' },
        { name: 'Typecheck & Lint', status: 'passed' },
        { name: 'Unit & Integration Tests', status: 'passed' },
        { name: 'Production Build', status: 'passed' },
      ],
      startedAt: new Date().toISOString(),
    },
  ];

  listRuns(): CiPipelineRun[] {
    return [...this.runs];
  }

  getRun(id: string): CiPipelineRun | undefined {
    return this.runs.find((r) => r.id === id);
  }
}
