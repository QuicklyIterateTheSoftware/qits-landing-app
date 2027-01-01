import {
  eventDetail,
  eventsQuery,
  eventSubjects,
  matchesProjectEvents,
  mayMatchProjectEvents,
  MAX_FILTER_ATTRS,
  mergeEvents,
  NO_FILTER,
  parseFilterText,
  projectEventsQuery,
  UNTIL_CURSOR_ID,
} from './project-events';

/**
 * The Events page's pure half (qits-2312). The payloads are cut from qits-events' "a project with
 * recent events" recording (`SCMPublishCommit`, `EntityTransitioned`, `ReleaseRequestStateChanged`)
 * and qits-projects' `EntityCommented` record, to the fields each case reads.
 */
const PROJECT = 'contract-00000005';
const NOW = Date.parse('2026-01-02T00:00:00Z');
/** The project as an event names it that could not read the slug: its UUID alone. */
const UNTOLD = '00000000-0000-4000-8000-000000000005';

const commit = {
  id: 'e1',
  name: 'SCMPublishCommit',
  payload: JSON.stringify({ branch: 'main', projectId: PROJECT, repoName: 'qits-ci-service' }),
};
const transitioned = {
  id: 'e2',
  name: 'EntityTransitioned',
  payload: JSON.stringify({
    entities: [{ number: 42, projectId: PROJECT, status: 'REFINED', archetype: 'TICKET' }],
  }),
};
const request = {
  id: 'e3',
  name: 'ReleaseRequestStateChanged',
  payload: JSON.stringify({
    projectId: PROJECT,
    releaseRequestId: 'rr-id',
    releaseRequestQualifiedId: 'qits-ci-service-rr-12',
    repoName: 'qits-ci-service',
    state: 'READY',
  }),
};

describe('parseFilterText', () => {
  it('reads key=value tokens as attributes and the other words as free text', () => {
    expect(parseFilterText('  state=READY  failed  repoName=qits-ci build ')).toEqual({
      attrs: [
        { key: 'state', value: 'READY' },
        { key: 'repoName', value: 'qits-ci' },
      ],
      q: 'failed build',
      dropped: 0,
    });
  });

  it('keeps a value holding `=` whole, and reads `=x` and `x=` as words', () => {
    expect(parseFilterText('a=b=c =x y=')).toEqual({
      attrs: [{ key: 'a', value: 'b=c' }],
      q: '=x y=',
      dropped: 0,
    });
  });

  it('sends at most seven attributes and counts the rest', () => {
    const text = Array.from({ length: MAX_FILTER_ATTRS + 2 }, (_, i) => `k${i}=v`).join(' ');
    const read = parseFilterText(text);
    expect(read.attrs).toHaveLength(MAX_FILTER_ATTRS);
    expect(read.dropped).toBe(2);
    expect(read.q).toBeUndefined();
  });

  it('reads nothing from blank text', () => {
    expect(parseFilterText('   ')).toEqual({ attrs: [], q: undefined, dropped: 0 });
  });
});

describe('projectEventsQuery', () => {
  it('asks for the project’s newest fifty, and nothing else, with no filter', () => {
    // Exactly the query qits-events recorded in "a project with recent events".
    expect(projectEventsQuery(PROJECT, NO_FILTER, NOW)).toEqual({
      attr: [`projectid=${PROJECT}`],
      limit: '50',
      order: 'desc',
    });
  });

  it('joins the chosen names with commas', () => {
    expect(
      projectEventsQuery(PROJECT, { ...NO_FILTER, names: ['ReleaseRequestStateChanged'] }, NOW),
    ).toEqual({
      attr: [`projectid=${PROJECT}`],
      limit: '50',
      name: 'ReleaseRequestStateChanged',
      order: 'desc',
    });
    expect(projectEventsQuery(PROJECT, { ...NO_FILTER, names: ['A', 'B'] }, NOW).name).toBe('A,B');
  });

  it('turns a time preset into `since`, back from now', () => {
    expect(projectEventsQuery(PROJECT, { ...NO_FILTER, since: '1h' }, NOW).since).toBe(
      '2026-01-01T23:00:00.000Z',
    );
    expect(projectEventsQuery(PROJECT, { ...NO_FILTER, since: '24h' }, NOW).since).toBe(
      '2026-01-01T00:00:00.000Z',
    );
    expect(projectEventsQuery(PROJECT, { ...NO_FILTER, since: '7d' }, NOW).since).toBe(
      '2025-12-26T00:00:00.000Z',
    );
    expect(projectEventsQuery(PROJECT, NO_FILTER, NOW).since).toBeUndefined();
  });

  it('sends the box’s attributes after the project’s, and its words as `q`', () => {
    const query = projectEventsQuery(PROJECT, { ...NO_FILTER, text: 'state=READY qits-ci' }, NOW);
    expect(query.attr).toEqual([`projectid=${PROJECT}`, 'state=READY']);
    expect(query.q).toBe('qits-ci');
  });

  it('starts at "until" with the cursor after every id, and a next page at its cursor', () => {
    const until = '2026-01-01T12:00:00.000Z';
    expect(projectEventsQuery(PROJECT, { ...NO_FILTER, until }, NOW).cursor).toBe(
      `${until},${UNTIL_CURSOR_ID}`,
    );
    expect(projectEventsQuery(PROJECT, { ...NO_FILTER, until }, NOW, 'next').cursor).toBe('next');
    expect(projectEventsQuery(PROJECT, NO_FILTER, NOW).cursor).toBeUndefined();
  });
});

describe('eventsQuery', () => {
  it('is the project’s query by its slug when scoped to a project (qits-2948)', () => {
    expect(eventsQuery(PROJECT, NO_FILTER, NOW)).toEqual(
      projectEventsQuery(PROJECT, NO_FILTER, NOW),
    );
    expect(eventsQuery(PROJECT, NO_FILTER, NOW).attr).toEqual([`projectid=${PROJECT}`]);
  });

  it('asks for the newest twenty across projects, with no project attribute (qits-2906)', () => {
    expect(eventsQuery(null, NO_FILTER, NOW)).toEqual({ limit: '20' });
  });

  it('carries the filters across projects, the box’s attributes alone', () => {
    const until = '2026-01-01T12:00:00.000Z';
    expect(
      eventsQuery(
        null,
        { names: ['A', 'B'], since: '1h', until, text: 'state=READY qits-ci' },
        NOW,
      ),
    ).toEqual({
      limit: '20',
      name: 'A,B',
      since: '2026-01-01T23:00:00.000Z',
      attr: ['state=READY'],
      q: 'qits-ci',
      cursor: `${until},${UNTIL_CURSOR_ID}`,
    });
    expect(eventsQuery(null, NO_FILTER, NOW, 'next').cursor).toBe('next');
  });
});

describe('mayMatchProjectEvents', () => {
  const of = (payload: object) => ({ id: 'x', name: 'X', payload: JSON.stringify(payload) });

  it('holds for an event naming its project by a UUID alone, inside a project', () => {
    expect(mayMatchProjectEvents(of({ projectId: UNTOLD }), PROJECT)).toBe(true);
    expect(mayMatchProjectEvents(of({ entities: [{ projectId: UNTOLD }] }), PROJECT)).toBe(true);
  });

  it('fails for one naming a slug, naming none, and across projects', () => {
    expect(mayMatchProjectEvents(commit, PROJECT)).toBe(false);
    expect(mayMatchProjectEvents(of({ projectId: 'other' }), PROJECT)).toBe(false);
    expect(mayMatchProjectEvents(of({ projectId: UNTOLD, projectSlug: 'x' }), PROJECT)).toBe(false);
    expect(mayMatchProjectEvents(of({}), PROJECT)).toBe(false);
    expect(mayMatchProjectEvents(of({ projectId: UNTOLD }), null)).toBe(false);
  });
});

describe('matchesProjectEvents', () => {
  it('lets through an event naming the project at the top or in its entities', () => {
    expect(matchesProjectEvents(commit, PROJECT, NO_FILTER)).toBe(true);
    expect(matchesProjectEvents(transitioned, PROJECT, NO_FILTER)).toBe(true);
  });

  it('leaves out another project’s event, and one with no payload', () => {
    expect(matchesProjectEvents(commit, 'another', NO_FILTER)).toBe(false);
    expect(matchesProjectEvents({ id: 'x', name: 'X' }, PROJECT, NO_FILTER)).toBe(false);
  });

  it('lets through an event naming the project by its slug, as epic qits-2909 moves them (qits-2906)', () => {
    const deployed = {
      id: 'd1',
      name: 'DeploymentStarted',
      payload: JSON.stringify({ applicationName: 'qits-ci', projectId: PROJECT }),
    };
    expect(matchesProjectEvents(deployed, PROJECT, NO_FILTER)).toBe(true);
    expect(
      matchesProjectEvents(
        { ...deployed, payload: `{"projectId":"${UNTOLD}"}` },
        PROJECT,
        NO_FILTER,
      ),
    ).toBe(false);
    expect(matchesProjectEvents(deployed, 'other', NO_FILTER)).toBe(false);
  });

  it('lets through any project’s event, and one naming none, across projects (qits-2906)', () => {
    expect(matchesProjectEvents(commit, null, NO_FILTER)).toBe(true);
    expect(matchesProjectEvents({ id: 'x', name: 'X' }, null, NO_FILTER)).toBe(true);
    expect(matchesProjectEvents(commit, null, { ...NO_FILTER, names: ['Other'] })).toBe(false);
  });

  it('keeps to the chosen names', () => {
    const names = ['ReleaseRequestStateChanged'];
    expect(matchesProjectEvents(request, PROJECT, { ...NO_FILTER, names })).toBe(true);
    expect(matchesProjectEvents(commit, PROJECT, { ...NO_FILTER, names })).toBe(false);
  });

  it('finds the free text in the payload, either case', () => {
    expect(matchesProjectEvents(commit, PROJECT, { ...NO_FILTER, text: 'QITS-CI' })).toBe(true);
    expect(matchesProjectEvents(commit, PROJECT, { ...NO_FILTER, text: 'githost' })).toBe(false);
  });

  it('needs every attribute, on the payload or an entity, key and value either case', () => {
    expect(matchesProjectEvents(request, PROJECT, { ...NO_FILTER, text: 'STATE=ready' })).toBe(
      true,
    );
    expect(
      matchesProjectEvents(request, PROJECT, {
        ...NO_FILTER,
        text: 'state=READY repoName=qits-githost-service',
      }),
    ).toBe(false);
    expect(matchesProjectEvents(transitioned, PROJECT, { ...NO_FILTER, text: 'number=42' })).toBe(
      true,
    );
    expect(matchesProjectEvents(transitioned, PROJECT, { ...NO_FILTER, text: 'number=43' })).toBe(
      false,
    );
  });
});

describe('eventSubjects', () => {
  it('names a commit’s repository and branch', () => {
    expect(eventSubjects(commit, 'qits')).toEqual([
      { kind: 'repository', label: 'qits-ci-service' },
      { kind: 'branch', label: 'main' },
    ]);
  });

  it('names and links a release request by its qualified id, never its UUID (epic qits-2909)', () => {
    expect(eventSubjects(request, 'qits')).toEqual([
      { kind: 'repository', label: 'qits-ci-service' },
      {
        kind: 'release-request',
        label: 'qits-ci-service-rr-12',
        link: { exit: 'releaseRequest', requestId: 'qits-ci-service-rr-12' },
      },
    ]);
    // An older event naming its request only by its UUID names none.
    const older = {
      name: 'ReleaseRequestStateChanged',
      payload: JSON.stringify({ releaseRequestId: '01a254a1-4c10-717a-918d-09f742d1853e' }),
    };
    expect(eventSubjects(older, 'qits')).toEqual([]);
  });

  it('reads a BranchDeliveryChanged’s request from its `qualifiedId`', () => {
    const delivery = {
      name: 'BranchDeliveryChanged',
      payload: JSON.stringify({
        branch: 'ticket/qits-3464',
        qualifiedId: 'qits-projects-goservice-rr-10',
        repoId: '01a25134-fee1-74ac-8e82-e04de91ecb40',
        repository: 'qits-projects-goservice',
        requestId: '01a2545e-fb07-77e6-b08e-3456ab8030cf',
      }),
    };
    expect(eventSubjects(delivery, 'qits')).toEqual([
      { kind: 'repository', label: 'qits-projects-goservice' },
      {
        kind: 'release-request',
        label: 'qits-projects-goservice-rr-10',
        link: { exit: 'releaseRequest', requestId: 'qits-projects-goservice-rr-10' },
      },
      { kind: 'branch', label: 'ticket/qits-3464' },
    ]);
  });

  it('links each transitioned item as <slug>-<number>', () => {
    expect(eventSubjects(transitioned, 'qits')).toEqual([
      { kind: 'work-item', label: 'qits-42', link: { exit: 'workItem', id: 'qits-42' } },
    ]);
  });

  it('links a commented item by its own number', () => {
    const commented = {
      name: 'EntityCommented',
      payload: JSON.stringify({ entityId: 'w1', number: 7, projectId: PROJECT }),
    };
    expect(eventSubjects(commented, 'qits')).toEqual([
      { kind: 'work-item', label: 'qits-7', link: { exit: 'workItem', id: 'qits-7' } },
    ]);
  });

  it('names an agent by its name only, and a `repository` when there is no `repoName`', () => {
    const named = {
      name: 'NamedAgentStateChanged',
      payload: JSON.stringify({ agentName: 'ui-builder', repository: 'qits-landing-app' }),
    };
    expect(eventSubjects(named, 'qits')).toEqual([
      { kind: 'repository', label: 'qits-landing-app' },
      { kind: 'agent', label: 'ui-builder' },
    ]);
  });

  it('carries optional internal agentId on an agent subject without ever displaying the UUID (qits-6103)', () => {
    const id = '01a254c6-4744-7643-8573-8c7c75f826d5';
    const named = {
      name: 'AgentActivityChanged',
      payload: JSON.stringify({ agentName: 'worker-40', agentId: id }),
    };
    expect(eventSubjects(named, 'qits')).toEqual([
      { kind: 'agent', label: 'worker-40', agentId: id },
    ]);
  });

  it('names a workspace agent’s work item, not the agent’s id (epic qits-2909)', () => {
    const started = {
      name: 'AgentStarted',
      payload: JSON.stringify({
        agentId: '01a254c6-4744-7643-8573-8c7c75f826d5',
        repoName: 'qits-qits',
        repositoryId: '5ca0e7e9-7dd8-4128-bbdd-58aa40d9b397',
        workId: '01a25034-4c7e-70f9-939a-9724d6890340',
        workQualifiedId: 'qits-3323',
      }),
    };
    expect(eventSubjects(started, 'qits')).toEqual([
      { kind: 'repository', label: 'qits-qits' },
      { kind: 'work-item', label: 'qits-3323', link: { exit: 'workItem', id: 'qits-3323' } },
    ]);
    // Across projects (no slug) no work item is named.
    expect(eventSubjects(started, '')).toEqual([{ kind: 'repository', label: 'qits-qits' }]);
  });

  it('names a created item by its `qualifiedId`, once beside its number', () => {
    const commented = {
      name: 'EntityCommented',
      payload: JSON.stringify({ number: 7, qualifiedId: 'qits-7', entityId: PROJECT }),
    };
    expect(eventSubjects(commented, 'qits')).toEqual([
      { kind: 'work-item', label: 'qits-7', link: { exit: 'workItem', id: 'qits-7' } },
    ]);
    const created = {
      name: 'EntityCreated',
      payload: JSON.stringify({ number: 3495, qualifiedId: 'qits-3495' }),
    };
    expect(eventSubjects(created, 'qits')).toEqual([
      { kind: 'work-item', label: 'qits-3495', link: { exit: 'workItem', id: 'qits-3495' } },
    ]);
  });

  it('names nothing for a payload that is not JSON', () => {
    expect(eventSubjects({ name: 'X', payload: 'not json' }, 'qits')).toEqual([]);
  });

  it('names an SCMRelease’s repository by `repositoryName`, its `repository` being a UUID', () => {
    const release = {
      name: 'SCMRelease',
      payload: JSON.stringify({
        repository: '208793c7-a3f6-4b8a-977f-7ac953fc1871',
        repositoryName: 'qits-ci-frontend',
        version: '2026.1122.222826',
      }),
    };
    expect(eventSubjects(release, 'qits')).toEqual([
      { kind: 'repository', label: 'qits-ci-frontend' },
    ]);
  });

  it('names no repository when the only repository key holds a UUID', () => {
    const release = {
      name: 'SCMRelease',
      payload: JSON.stringify({ repository: '208793c7-a3f6-4b8a-977f-7ac953fc1871' }),
    };
    expect(eventSubjects(release, 'qits')).toEqual([]);
  });
});

describe('eventDetail', () => {
  it('shows the envelope with the payload parsed, and no UUID (epic qits-2909)', () => {
    const detail = JSON.parse(
      eventDetail({
        ...commit,
        payload: JSON.stringify({ branch: 'main', projectId: UNTOLD, repoName: 'qits-ci-service' }),
        occurredAt: '2026-01-01T00:00:00Z',
        publisher: 'p',
        environment: 'dev',
      }),
    );
    expect(detail).toEqual({
      name: 'SCMPublishCommit',
      occurredAt: '2026-01-01T00:00:00Z',
      publisher: 'p',
      environment: 'dev',
      payload: { branch: 'main', repoName: 'qits-ci-service' },
    });
    const withIds = eventDetail({ ...commit, id: UNTOLD, parentId: UNTOLD } as typeof commit);
    expect(withIds).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  });

  it('keeps a payload that is not JSON as its string', () => {
    expect(JSON.parse(eventDetail({ payload: 'plain' })).payload).toBe('plain');
  });
});

describe('mergeEvents', () => {
  it('puts the arrivals first and keeps each id once', () => {
    expect(mergeEvents([request, commit], [commit, transitioned]).map((e) => e.id)).toEqual([
      'e3',
      'e1',
      'e2',
    ]);
  });
});
