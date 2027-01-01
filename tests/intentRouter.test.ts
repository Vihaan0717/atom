import { describe, expect, it } from 'vitest';
import { routeIntent } from '../src/core/intentRouter';

describe('Week 1 — Online Intent Routing', () => {
  it('routes single-domain requests to the appropriate permanent agent', () => {
    expect(routeIntent('Fix the TypeScript bug in the Worker endpoint').targetAgent).toBe('developer');
    expect(routeIntent('Find the clinical paper on DNA protein folding').targetAgent).toBe('research');
    expect(routeIntent('Analyze the monthly budget metrics and trend').targetAgent).toBe('analyst');
    expect(routeIntent('Audit the authentication gateway for security risk').targetAgent).toBe('auditor');
    expect(routeIntent('Schedule a cron workflow to monitor alerts').targetAgent).toBe('automation');
    expect(routeIntent('Recall what did I say in our past conversation').targetAgent).toBe('memory');
    expect(routeIntent('Draft a summary report for the meeting').targetAgent).toBe('document');
  });

  it('escalates multi-domain requests to Commander', () => {
    const res = routeIntent('Research the clinical paper, analyze the metrics, and fix the TypeScript API');
    expect(res.targetAgent).toBe('commander');
    expect(res.requiresCommander).toBe(true);
    expect(res.needsClarification).toBe(false);
    expect(res.operationType).toBe('multi_agent');
  });

  it('asks for clarification on ambiguous or empty requests', () => {
    const empty = routeIntent('');
    expect(empty.targetAgent).toBe('jarvis');
    expect(empty.needsClarification).toBe(true);
    expect(empty.clarificationQuestion).toBeTruthy();

    const ambiguous = routeIntent('do it');
    expect(ambiguous.targetAgent).toBe('jarvis');
    expect(ambiguous.needsClarification).toBe(true);
  });

  it('preserves conversational context on follow-up messages', () => {
    const followUp = routeIntent('also check that next', {
      previousAgent: 'developer',
      previousObjective: 'Fix the Worker endpoint',
    });
    expect(followUp.targetAgent).toBe('developer');
    expect(followUp.needsClarification).toBe(false);
  });

  it('supports mixed Telugu-English conversational input', () => {
    expect(routeIntent('ee bug ni code cheyyi').targetAgent).toBe('developer');
    expect(routeIntent('idi memory lo pettu').targetAgent).toBe('memory');
    expect(routeIntent('summary rayi').targetAgent).toBe('document');
  });

  it('defaults general conversational requests to JARVIS without clarification', () => {
    const res = routeIntent('Hey Jarvis, good morning');
    expect(res.targetAgent).toBe('jarvis');
    expect(res.needsClarification).toBe(false);
  });
});
