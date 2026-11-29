import type { AgentId } from './types';

export interface DagNode {
  id: string;
  type: 'start' | 'agent' | 'worker' | 'tool' | 'approval' | 'completion';
  assignedAgent?: AgentId;
  dependencies: string[];
  status: 'pending' | 'running' | 'completed' | 'failed' | 'paused' | 'cancelled';
}

export interface DagDefinition {
  id: string;
  name: string;
  version: number;
  nodes: DagNode[];
  status: 'draft' | 'running' | 'paused' | 'completed' | 'cancelled';
}

export class WorkflowDagEngine {
  private definitions = new Map<string, DagDefinition>();

  validateNoCycles(nodes: DagNode[]): boolean {
    const adj = new Map<string, string[]>();
    for (const n of nodes) adj.set(n.id, n.dependencies);

    const visiting = new Set<string>();
    const visited = new Set<string>();

    const dfs = (id: string): boolean => {
      if (visiting.has(id)) return false;
      if (visited.has(id)) return true;
      visiting.add(id);
      for (const dep of adj.get(id) ?? []) {
        if (!dfs(dep)) return false;
      }
      visiting.delete(id);
      visited.add(id);
      return true;
    };

    return nodes.every((n) => dfs(n.id));
  }

  save(def: Omit<DagDefinition, 'status'>): DagDefinition {
    if (!this.validateNoCycles(def.nodes)) {
      throw new Error('Workflow DAG contains a cyclic dependency.');
    }
    const saved: DagDefinition = { ...def, status: 'draft' };
    this.definitions.set(saved.id, saved);
    return saved;
  }

  list(): DagDefinition[] {
    return Array.from(this.definitions.values());
  }

  get(id: string): DagDefinition | undefined {
    return this.definitions.get(id);
  }

  pause(id: string): DagDefinition | undefined {
    const d = this.definitions.get(id);
    if (d) d.status = 'paused';
    return d;
  }

  resume(id: string): DagDefinition | undefined {
    const d = this.definitions.get(id);
    if (d) d.status = 'running';
    return d;
  }

  cancel(id: string): DagDefinition | undefined {
    const d = this.definitions.get(id);
    if (d) d.status = 'cancelled';
    return d;
  }
}
