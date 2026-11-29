import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bot,
  Calendar,
  Cpu,
  GitBranch,
  Globe,
  MessageSquare,
  Mic,
  MicOff,
  Network,
  RotateCcw,
  Shield,
  Terminal,
  Workflow,
} from 'lucide-react';
import type { BrowserSession } from './core/browserAutomation';
import type { CiPipelineRun } from './core/cicdService';
import type { AgentMessageRecord, AgentRunRecord } from './core/repositories';
import type { SwarmEvent } from './core/swarmEventBus';
import type { AgentDefinition, AuditLogEntry, TaskRecord, UsageSnapshot } from './core/types';
import type { WorkerInstance } from './core/workerRoleRegistry';
import { ApiClient, ApiError } from './services/apiClient';

type NavPage =
  | 'jarvis'
  | 'swarm'
  | 'workflows'
  | 'tasks'
  | 'agents'
  | 'comms'
  | 'growth'
  | 'research'
  | 'skills'
  | 'engineering'
  | 'browser'
  | 'personal'
  | 'security';

export function App() {
  const api = useMemo(() => new ApiClient(), []);

  const [page, setPage] = useState<NavPage>('jarvis');
  const [agents, setAgents] = useState<AgentDefinition[]>([]);
  const [selectedAgent, setSelectedAgent] = useState<AgentDefinition | null>(null);
  const [prompt, setPrompt] = useState('');
  const [reply, setReply] = useState('Awaiting command. Connected to AEGIS Worker API.');
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [providerMode, setProviderMode] = useState<string>('unknown');
  const [persistenceMode, setPersistenceMode] = useState<string>('unknown');
  const [taskList, setTaskList] = useState<TaskRecord[]>([]);
  const [taskFilter, setTaskFilter] = useState('');
  const [messages, setMessages] = useState<AgentMessageRecord[]>([]);
  const [runs, setRuns] = useState<AgentRunRecord[]>([]);
  const [events, setEvents] = useState<SwarmEvent[]>([]);
  const [workers, setWorkers] = useState<WorkerInstance[]>([]);
  const [ciRuns, setCiRuns] = useState<CiPipelineRun[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [usage, setUsage] = useState<UsageSnapshot>({
    date: '',
    requestsCount: 0,
    tokensUsed: 0,
    tokenBudget: 50_000,
    status: 'ok',
  });
  const [browserUrl, setBrowserUrl] = useState('https://github.com/aegis-owner/aegis-3-0');
  const [browserSessions, setBrowserSessions] = useState<BrowserSession[]>([]);
  const [browserError, setBrowserError] = useState('');
  const [listening, setListening] = useState(false);

  const refreshFromBackend = useCallback(async () => {
    try {
      setApiError(null);
      const [health, agentRes, taskRes, workerRes, eventRes, auditRes, ciRes, brwRes] = await Promise.all([
        api.get<{ provider: string; persistence: string; usage: UsageSnapshot }>('/api/health'),
        api.get<{ agents: AgentDefinition[] }>('/api/agents'),
        api.get<{ tasks: TaskRecord[] }>('/api/tasks'),
        api.get<{ workers: WorkerInstance[] }>('/api/swarm/workers'),
        api.get<{ events: SwarmEvent[] }>('/api/swarm/events?cursor=0'),
        api.get<{ logs: AuditLogEntry[] }>('/api/security/audit'),
        api.get<{ runs: CiPipelineRun[] }>('/api/ci/runs'),
        api.get<{ sessions: BrowserSession[] }>('/api/browser/sessions'),
      ]);

      setProviderMode(health.provider);
      setPersistenceMode(health.persistence);
      setUsage(health.usage);
      setAgents(agentRes.agents);
      setSelectedAgent((prev) => prev ?? agentRes.agents[0] ?? null);
      setTaskList(taskRes.tasks);
      setWorkers(workerRes.workers);
      setEvents(eventRes.events);
      setAuditLogs(auditRes.logs);
      setCiRuns(ciRes.runs);
      setBrowserSessions(brwRes.sessions);

      if (taskRes.tasks[0]) {
        const [msgRes, runRes] = await Promise.all([
          api.get<{ messages: AgentMessageRecord[] }>(`/api/tasks/${taskRes.tasks[0].id}/messages`),
          api.get<{ runs: AgentRunRecord[] }>(`/api/tasks/${taskRes.tasks[0].id}/runs`),
        ]);
        setMessages(msgRes.messages);
        setRuns(runRes.runs);
      }
    } catch (err) {
      const msg = err instanceof ApiError ? `API Error (${err.status}): ${err.message}` : 'Worker API unavailable. Start Wrangler dev server on port 8787.';
      setApiError(msg);
    }
  }, [api]);

  useEffect(() => {
    void refreshFromBackend();
  }, [refreshFromBackend]);

  async function executePrompt(text: string) {
    setLoading(true);
    setApiError(null);
    try {
      const res = await api.post<{ reply: string; task: TaskRecord }>('/api/jarvis/command', { prompt: text });
      setReply(res.reply);
      await refreshFromBackend();
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to execute command.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed) return;
    await executePrompt(trimmed);
    setPrompt('');
  }

  async function handleRetryTask(taskId: string) {
    setLoading(true);
    try {
      const res = await api.post<{ reply: string }>(`/api/tasks/${taskId}/retry`);
      setReply(res.reply);
      await refreshFromBackend();
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Retry failed.');
    } finally {
      setLoading(false);
    }
  }

  function handleVoiceToggle() {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SpeechRec) {
      setReply('Browser SpeechRecognition is not supported here. Please use the text input.');
      return;
    }
    setListening((prev) => !prev);
  }

  async function handleOpenBrowserSession() {
    setBrowserError('');
    try {
      await api.post('/api/browser/sessions', { targetUrl: browserUrl });
      await refreshFromBackend();
    } catch (err) {
      setBrowserError((err as Error).message);
    }
  }

  const navItems: Array<{ id: NavPage; label: string; icon: React.ReactNode }> = [
    { id: 'jarvis', label: 'JARVIS Command', icon: <Terminal size={15} /> },
    { id: 'swarm', label: 'Live Swarm', icon: <Network size={15} /> },
    { id: 'workflows', label: 'Workflow Studio', icon: <Workflow size={15} /> },
    { id: 'tasks', label: 'Task Control', icon: <Activity size={15} /> },
    { id: 'agents', label: 'Agent Registry', icon: <Bot size={15} /> },
    { id: 'comms', label: 'Communications', icon: <MessageSquare size={15} /> },
    { id: 'growth', label: 'Growth CRM', icon: <Activity size={15} /> },
    { id: 'research', label: 'Research Lab', icon: <Cpu size={15} /> },
    { id: 'skills', label: 'Skill Center', icon: <Workflow size={15} /> },
    { id: 'engineering', label: 'Engineering & CI/CD', icon: <GitBranch size={15} /> },
    { id: 'browser', label: 'Browser & DOM Lab', icon: <Globe size={15} /> },
    { id: 'personal', label: 'Personal Intel', icon: <Calendar size={15} /> },
    { id: 'security', label: 'Security Center', icon: <Shield size={15} /> },
  ];

  const filteredTasks = taskList.filter((t) =>
    t.title.toLowerCase().includes(taskFilter.toLowerCase()),
  );

  return (
    <div className="shell">
      <aside className="sidebar">
        <div style={{ padding: '4px 8px 14px', borderBottom: '1px solid var(--panel-border)', marginBottom: 6 }}>
          <div style={{ fontWeight: 800, fontSize: 16, color: 'var(--accent)' }}>AEGIS 3.0</div>
          <div style={{ fontSize: 11, color: 'var(--muted)' }}>Swarm Command Center</div>
        </div>
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`nav-btn ${page === item.id ? 'active' : ''}`}
            onClick={() => setPage(item.id)}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </aside>

      <main className="main-content">
        <header className="header">
          <div>
            <h1 style={{ margin: 0, fontSize: 20 }}>
              {navItems.find((n) => n.id === page)?.label}
            </h1>
            <p style={{ margin: '4px 0 0', color: 'var(--muted)', fontSize: 12 }}>
              {agents.length || 10} Core Agents • Persistence: {persistenceMode.toUpperCase()} • ₹0 Budget Target
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <span className={`badge ${providerMode === 'mock' ? 'mock' : ''}`}>
              PROVIDER: {providerMode.toUpperCase()}
            </span>
            <span className="badge">
              <Cpu size={13} /> Tokens: {usage.tokensUsed} / {usage.tokenBudget}
            </span>
          </div>
        </header>

        {apiError && (
          <div className="panel" style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}>
            {apiError}
          </div>
        )}

        {page === 'jarvis' && (
          <>
            <section className="panel">
              <h2>
                <Terminal size={17} color="#38bdf8" /> JARVIS Executive Interface
              </h2>
              <p style={{ margin: '0 0 12px', color: '#bae6fd', fontSize: 14 }}>{reply}</p>
              <form className="command-form" onSubmit={handleSubmit}>
                <input
                  className="command-input"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Ask JARVIS to research, plan, build, or audit..."
                  disabled={loading}
                />
                <button type="button" className="btn secondary" onClick={handleVoiceToggle} title="Push-to-Talk">
                  {listening ? <MicOff size={15} /> : <Mic size={15} />}
                </button>
                <button className="btn" type="submit" disabled={loading}>
                  {loading ? 'Running...' : 'Send'}
                </button>
              </form>
            </section>

            <div className="grid-2">
              <section className="panel">
                <h2>Active Specialist Workers ({workers.length})</h2>
                <div className="list">
                  {workers.length === 0 ? (
                    <div style={{ color: 'var(--muted)', fontSize: 13 }}>No specialist workers active.</div>
                  ) : (
                    workers.map((w) => (
                      <div key={w.id} className="list-item">
                        <strong>{w.specialistRole}</strong> ({w.parentAgentId}) — {w.status}
                      </div>
                    ))
                  )}
                </div>
              </section>

              <section className="panel">
                <h2>Live Swarm Events ({events.length})</h2>
                <div className="list">
                  {events.length === 0 ? (
                    <div style={{ color: 'var(--muted)', fontSize: 13 }}>Swarm idle. No events emitted yet.</div>
                  ) : (
                    events.map((ev) => (
                      <div key={ev.id} className="list-item">
                        <strong>#{ev.seq} {ev.eventType}</strong> ({ev.agentId ?? 'system'})
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          </>
        )}

        {(page === 'swarm' || page === 'agents') && (
          <section className="panel">
            <h2>
              <Bot size={17} color="#38bdf8" /> Permanent Agent Registry ({agents.length})
            </h2>
            <div className="agent-grid">
              {agents.map((agent) => (
                <div
                  key={agent.id}
                  className={`agent-card ${agent.id === 'jarvis' ? 'jarvis' : ''}`}
                  onClick={() => setSelectedAgent(agent)}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <span style={{ color: 'var(--accent)', fontWeight: 700 }}>AGENT {agent.code}</span>
                    <span style={{ color: 'var(--ok)' }}>● {agent.status}</span>
                  </div>
                  <div style={{ fontWeight: 700, marginTop: 4 }}>{agent.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>{agent.role}</div>
                </div>
              ))}
            </div>
            {selectedAgent && (
              <div className="list-item" style={{ marginTop: 14 }}>
                <strong>Selected: {selectedAgent.name}</strong> — Tier: {selectedAgent.authorityTier} • Capabilities:{' '}
                {selectedAgent.capabilities.join(', ')}
              </div>
            )}
          </section>
        )}

        {page === 'tasks' && (
          <section className="panel">
            <h2>Task Control Center ({filteredTasks.length})</h2>
            <input
              className="command-input"
              style={{ width: '100%', marginBottom: 12 }}
              placeholder="Filter tasks..."
              value={taskFilter}
              onChange={(e) => setTaskFilter(e.target.value)}
            />
            <div className="list">
              {filteredTasks.length === 0 ? (
                <div style={{ color: 'var(--muted)', fontSize: 13 }}>No tasks in backend repository.</div>
              ) : (
                filteredTasks.map((t) => (
                  <div key={t.id} className="list-item" style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <div>
                      <strong>{t.title}</strong>
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                        Assigned: {t.assignedAgent} • Status: {t.status}
                      </div>
                    </div>
                    <button type="button" className="btn" onClick={() => void handleRetryTask(t.id)} disabled={loading}>
                      <RotateCcw size={13} /> Retry
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        )}

        {page === 'comms' && (
          <div className="grid-2">
            <section className="panel">
              <h2>Agent-to-Agent Messages ({messages.length})</h2>
              <div className="list">
                {messages.map((m) => (
                  <div key={m.id} className="list-item">
                    <strong>{m.senderAgent}</strong> → <strong>{m.receiverAgent}</strong> ({m.messageType})
                  </div>
                ))}
              </div>
            </section>
            <section className="panel">
              <h2>Agent Run History ({runs.length})</h2>
              <div className="list">
                {runs.map((r) => (
                  <div key={r.id} className="list-item">
                    <strong>{r.agentId}</strong> — {r.status}: {r.outputSummary ?? r.inputSummary}
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {page === 'workflows' && (
          <section className="panel">
            <h2>Workflow Studio (DAG Engine)</h2>
            <p style={{ color: 'var(--muted)', fontSize: 13 }}>
              Connected to Worker `/api/workflows`. Submit tasks via JARVIS Command to execute workflows.
            </p>
          </section>
        )}

        {page === 'growth' && (
          <section className="panel">
            <h2>AEGIS Growth CRM (Agent 10)</h2>
            <p style={{ color: 'var(--muted)', fontSize: 13 }}>
              Connected to `/api/growth/profile`, `/api/growth/prospects`, `/api/growth/import-csv`, and `/api/growth/niche-research`. Pricing authority: OWNER_ONLY.
            </p>
          </section>
        )}

        {page === 'research' && (
          <section className="panel">
            <h2>Autonomous Research Lab</h2>
            <p style={{ color: 'var(--muted)', fontSize: 13 }}>
              Connected to `/api/research/proposals`, OpenAlex, Crossref, and arXiv adapters.
            </p>
          </section>
        )}

        {page === 'skills' && (
          <section className="panel">
            <h2>JARVIS Universal Skill Center</h2>
            <p style={{ color: 'var(--muted)', fontSize: 13 }}>
              Connected to `/api/skills/sources`, `/api/skills/import`, `/api/skills/:id/approve`, and `/api/skills/route`.
            </p>
          </section>
        )}

        {page === 'engineering' && (
          <section className="panel">
            <h2>Engineering & CI/CD Center <span className="badge mock">MOCK</span></h2>
            <div className="list">
              {ciRuns.map((run) => (
                <div key={run.id} className="list-item">
                  <strong>{run.repo}</strong> ({run.branch}) — {run.status}
                </div>
              ))}
            </div>
          </section>
        )}

        {page === 'browser' && (
          <section className="panel">
            <h2>Browser & DOM Lab <span className="badge mock">MOCK</span></h2>
            <div className="command-form" style={{ marginBottom: 12 }}>
              <input className="command-input" value={browserUrl} onChange={(e) => setBrowserUrl(e.target.value)} />
              <button type="button" className="btn" onClick={() => void handleOpenBrowserSession()}>
                Open Session
              </button>
            </div>
            {browserError && <div style={{ color: 'var(--danger)', fontSize: 13 }}>{browserError}</div>}
            <div className="list">
              {browserSessions.map((s) => (
                <div key={s.id} className="list-item">
                  <strong>{s.pageTitle}</strong> — {s.targetUrl} ({s.status})
                </div>
              ))}
            </div>
          </section>
        )}

        {page === 'personal' && (
          <section className="panel">
            <h2>Personal Intelligence</h2>
            <p style={{ color: 'var(--muted)', fontSize: 13 }}>
              Connected to Worker `/api/calendar/events`, `/api/reminders`, `/api/finance/summary`.
            </p>
          </section>
        )}

        {page === 'security' && (
          <section className="panel">
            <h2>Security Gateway Audit Log ({auditLogs.length})</h2>
            <div className="list">
              {auditLogs.map((log, idx) => (
                <div key={`${log.createdAt}-${idx}`} className="list-item">
                  <strong>{log.agentId} → {log.action}</strong> ({log.decision}) — {log.reason}
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
