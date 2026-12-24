import type { DomainEvent } from '$core/events/domain-events';
import { payloadIds } from '$core/events/refresh-on';
import {
  aboutProjectAgents,
  ACTIVE_AGENT_EVENTS,
  AGENT_STATUS_EVENTS,
  concerns,
  WORKSPACE_EVENTS,
  workspaceEventIds,
} from './workspace-events';

const event = (name: string, payload: object | string | undefined): DomainEvent => ({
  name,
  payload: typeof payload === 'string' || payload === undefined ? payload : JSON.stringify(payload),
});

describe('workspace lifecycle events', () => {
  const placed = event('AgentPlaced', {
    agentId: 'a1',
    workId: 'w1',
    workQualifiedId: 'one-1',
    workspaceId: '12',
    repositoryId: 'r1',
  });

  it('reads the ids a payload names, flat and as strings', () => {
    expect(workspaceEventIds(placed)).toEqual({
      agentId: 'a1',
      workQualifiedId: 'one-1',
      workspaceId: '12',
      repositoryId: 'r1',
    });
    expect(workspaceEventIds(event('WorkspaceStarted', { workspaceId: 12 })).workspaceId).toBe(
      '12',
    );
    expect(workspaceEventIds(event('AgentRequeued', 'not json'))).toEqual({});
    expect(workspaceEventIds(event('AgentRequeued', undefined))).toEqual({});
  });

  it('concerns a page when it names one of the page’s ids', () => {
    expect(concerns(placed, { repositoryId: 'r1' })).toBe(true);
    expect(concerns(placed, { workspaceId: '12' })).toBe(true);
    expect(concerns(placed, { agentId: 'a1' })).toBe(true);
    expect(concerns(placed, { workQualifiedId: 'one-1' })).toBe(true);
    expect(concerns(placed, { workQualifiedId: 'two-1' })).toBe(false);
    expect(concerns(placed, { repositoryId: 'r2', workspaceId: '13' })).toBe(false);
    expect(concerns(placed, {})).toBe(false);
    // Several scopes: any id of any of them.
    expect(concerns(placed, [{ repositoryId: 'r2' }, { agentId: 'a1' }])).toBe(true);
    expect(concerns(placed, [{ repositoryId: 'r2' }, { agentId: 'a2' }])).toBe(false);
    expect(concerns(placed, [])).toBe(false);
    // A queued agent's events name no slot: an unknown slot never matches a missing one.
    expect(concerns(event('AgentRequeued', { agentId: 'a2' }), { workspaceId: undefined })).toBe(
      false,
    );
  });

  it('names an agent’s status events, its start-up, and the ACTIVE agents’ moves, as its status', () => {
    const status = [
      'AgentWaitOpened',
      'AgentWaitChanged',
      'AgentWaitClosed',
      'AgentActivityChanged',
      'AgentAttentionChanged',
      'AgentNudged',
      // qits-2007: the start-up phase moves on the slot's container starting and the session launching.
      'AgentStarted',
      'WorkspaceStarted',
    ];
    expect([...AGENT_STATUS_EVENTS]).toEqual([...status, ...ACTIVE_AGENT_EVENTS]);
    expect(status.every((name) => (WORKSPACE_EVENTS as readonly string[]).includes(name))).toBe(
      true,
    );
  });

  it('reads the project a status event names', () => {
    const opened = event('AgentWaitOpened', {
      agentId: 'a1',
      workId: 'w1',
      workspaceId: '12',
      repositoryId: 'r1',
      projectId: 'p1',
      projectSlug: 'one',
      waitId: 'wait-1',
      subjectKind: 'RELEASE_REQUEST',
    });
    expect(payloadIds(opened).project).toBe('one');
    expect(payloadIds(opened).agentId).toBe('a1');
    expect(concerns(opened, { agentId: 'a1' })).toBe(true);
  });
});

describe('aboutProjectAgents', () => {
  const project = 'one';
  const ids = (payload: object) => payloadIds(event('AgentStatusChanged', payload));

  it('takes a status event naming the project by its slug, or by a UUID: it may be this one', () => {
    expect(
      aboutProjectAgents(ids({ projectId: '00000000-0000-4000-8000-000000000009' }), project, []),
    ).toBe(true);
    expect(aboutProjectAgents(ids({ projectId: 'one' }), project, [])).toBe(true);
    expect(aboutProjectAgents(ids({ projectId: 'three', agentId: 'a1' }), project, [])).toBe(false);
    expect(aboutProjectAgents(ids({ projectId: 'two' }), project, [])).toBe(false);
  });

  it('takes a status event by its projectSlug first (qits-4912)', () => {
    expect(aboutProjectAgents(ids({ projectSlug: 'one' }), project, [])).toBe(true);
    expect(aboutProjectAgents(ids({ projectSlug: 'two', agentId: 'a1' }), project, [])).toBe(false);
  });

  it('takes an event naming no project by its item, or by the slot of a listed agent', () => {
    const listed = [{ agentId: 'a1', workspaceRowId: 12 }, { agentId: 'a3' }];
    expect(aboutProjectAgents(ids({ agentId: 'a2', workQualifiedId: 'one-7' }), project, [])).toBe(
      true,
    );
    expect(aboutProjectAgents(ids({ workQualifiedId: 'one-ci-7' }), project, listed)).toBe(false);
    expect(aboutProjectAgents(ids({ workspaceId: 12 }), project, listed)).toBe(true);
    expect(aboutProjectAgents(ids({ workspaceId: 13 }), project, listed)).toBe(false);
  });

  it('takes nothing by a repository alone: another project may have one of its name', () => {
    const listed = [{ agentId: 'a1', workspaceRowId: 12 }];
    const other = { agentId: 'b1', repositoryId: 'r2', repoName: 'service', workspaceId: '40' };
    expect(aboutProjectAgents(ids(other), project, listed)).toBe(false);
  });

  it('takes an event naming no project by a listed agent, and nothing without a project', () => {
    const listed = [{ agentId: 'a1' }];
    expect(aboutProjectAgents(ids({ agentId: 'a1' }), project, listed)).toBe(true);
    expect(aboutProjectAgents(ids({ agentId: 'a2' }), project, listed)).toBe(false);
    expect(aboutProjectAgents(ids({ projectId: 'one' }), undefined, listed)).toBe(false);
  });
});
