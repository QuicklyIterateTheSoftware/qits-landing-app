import type { AgentReleaseRequest, AgentWorkItem } from './agent-overview.consumes';
import { orderedWork, participantOf, requestNote, waitEnd } from './agent-overview';

const item = (qualifiedId: string, status: string) =>
  ({ qualifiedId, status, title: qualifiedId, blocked: false }) as AgentWorkItem;

describe('agent-overview', () => {
  it('orders the open work first as answered, then the closed, newest first', () => {
    const ordered = orderedWork([
      item('qits-9', 'DONE'),
      item('qits-3', 'IMPLEMENTING'),
      item('qits-100', 'DROPPED'),
      item('qits-7', 'VERIFIED'),
    ]);
    expect(ordered.map((i) => i.qualifiedId)).toEqual(['qits-3', 'qits-7', 'qits-100', 'qits-9']);
  });

  it('says why an open request stands where it does, and an ended one’s version', () => {
    const note = (request: Partial<AgentReleaseRequest>) =>
      requestNote(request as AgentReleaseRequest);
    expect(note({ state: 'REJECTED', detail: 'the tests failed', version: null })).toBe(
      'the tests failed',
    );
    expect(note({ state: 'FINALIZED', detail: 'done', version: '2026.1.1' })).toBe('2026.1.1');
    expect(note({ state: 'WITHDRAWN', detail: null, version: null })).toBe('');
  });

  it('asks for a long-running agent by its name, for any other by its id', () => {
    expect(participantOf({ agentId: 'a-1', name: 'developer', kind: 'STANDING' })).toBe(
      'developer',
    );
    expect(participantOf({ agentId: 'a-1', name: 'red-fox', kind: 'ADHOC' })).toBe('a-1');
    expect(participantOf({ agentId: 'a-1', name: null })).toBe('a-1');
  });

  it('says when a wait ends', () => {
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(waitEnd('2026-01-01T03:56:00Z', now)).toBe('ends in 3h 56m');
    expect(waitEnd('2026-01-01T00:12:00Z', now)).toBe('ends in 12m');
    expect(waitEnd('2025-12-31T23:00:00Z', now)).toBe('ends now');
    expect(waitEnd(null, now)).toBeNull();
  });
});
