import type { AgentId, AuditLogEntry } from './types';

/**
 * Independent application-level Security & Permission Gateway.
 * Enforced by TypeScript code, never by LLM prompt instructions.
 * Even JARVIS cannot bypass immutable denials.
 */
const IMMUTABLE_DENIED_PERMISSIONS = new Set<string>([
  'security:modify_policy',
  'secrets:read_raw',
  'finance:transfer',
  'finance:payment',
  'shell:unrestricted_local',
  'pricing:quote',
  'telephony:outbound_pstn',
]);

const AGENT_PERMISSIONS: Record<AgentId, Set<string>> = {
  jarvis: new Set(['tasks:read', 'tasks:write', 'agents:read', 'agents:delegate', 'briefing:read', 'places:read']),
  commander: new Set(['tasks:read', 'tasks:write', 'agents:read', 'agents:delegate', 'places:read']),
  research: new Set(['research:read', 'tasks:read', 'places:read']),
  developer: new Set(['code:read', 'code:write_sandbox', 'tasks:read']),
  analyst: new Set(['finance:read_isolated', 'calendar:read', 'tasks:read']),
  auditor: new Set(['audit:read', 'audit:write', 'tasks:read', 'agents:read']),
  automation: new Set(['usage:read', 'tasks:pause', 'tasks:read']),
  memory: new Set(['memory:read', 'memory:write']),
  document: new Set(['media:read', 'media:write_remote']),
  business_development: new Set(['sales:read', 'sales:write', 'sales:simulate_call']),
};

export interface PermissionCheckResult {
  allowed: boolean;
  reason: string;
  auditEntry: AuditLogEntry;
}

export class SecurityGateway {
  private auditLogs: AuditLogEntry[] = [];

  checkPermission(agentId: AgentId, permission: string, resource = 'system'): PermissionCheckResult {
    const now = new Date().toISOString();

    if (IMMUTABLE_DENIED_PERMISSIONS.has(permission)) {
      const entry: AuditLogEntry = {
        agentId,
        action: permission,
        resource,
        decision: 'DENY',
        reason: `Immutable security policy forbids '${permission}' for all agents including ${agentId}.`,
        createdAt: now,
      };
      this.auditLogs.unshift(entry);
      return { allowed: false, reason: entry.reason, auditEntry: entry };
    }

    const allowedSet = AGENT_PERMISSIONS[agentId];
    if (allowedSet && allowedSet.has(permission)) {
      const entry: AuditLogEntry = {
        agentId,
        action: permission,
        resource,
        decision: 'ALLOW',
        reason: `Agent '${agentId}' holds scoped permission '${permission}'.`,
        createdAt: now,
      };
      this.auditLogs.unshift(entry);
      return { allowed: true, reason: entry.reason, auditEntry: entry };
    }

    const entry: AuditLogEntry = {
      agentId,
      action: permission,
      resource,
      decision: 'DENY',
      reason: `Agent '${agentId}' lacks permission '${permission}'.`,
      createdAt: now,
    };
    this.auditLogs.unshift(entry);
    return { allowed: false, reason: entry.reason, auditEntry: entry };
  }

  getAuditLogs(limit = 50): AuditLogEntry[] {
    return this.auditLogs.slice(0, limit);
  }
}
