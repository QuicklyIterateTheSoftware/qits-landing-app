import {
  affectsReleaseRequest,
  affectsReleaseRequests,
  changesReleaseRequestList,
  RELEASE_AUTOMATION_EVENTS,
  RELEASE_REQUEST_EVENTS,
  RELEASE_THREAD_EVENTS,
  mayNameRepository,
  mayNameRequest,
  releaseRequestOf,
  releaseRequestRefresh,
} from './release-request-events';

describe('affectsReleaseRequests', () => {
  const project = 'one';
  const ofProject = (id: string) => JSON.stringify({ projectId: id, repoName: 'r' });

  it('counts an event whose payload names the project, and no other', () => {
    expect(
      affectsReleaseRequests(
        { name: 'ReleaseRequestChanged', payload: ofProject(project) },
        project,
        [],
      ),
    ).toBe(true);
    expect(
      affectsReleaseRequests(
        { name: 'ReleaseRequestStateChanged', payload: ofProject(project) },
        project,
        [],
      ),
    ).toBe(true);
    expect(
      affectsReleaseRequests({ name: 'SCMRelease', payload: ofProject('three') }, project, []),
    ).toBe(false);
    expect(
      affectsReleaseRequests({ name: 'SCMRelease', payload: ofProject('two') }, project, []),
    ).toBe(false);
  });

  it('reads the slug beside the UUID, as qits-release sends both', () => {
    const of = (projectSlug: string) => ({
      name: 'ReleaseRequestStateChanged',
      payload: JSON.stringify({ projectId: '00000000-0000-4000-8000-000000000009', projectSlug }),
    });
    expect(affectsReleaseRequests(of('one'), project, [])).toBe(true);
    expect(affectsReleaseRequests(of('two'), project, [])).toBe(false);
  });

  it('counts an event that does not say whose it is, by a UUID alone or not at all', () => {
    const untold = ofProject('00000000-0000-4000-8000-000000000009');
    expect(affectsReleaseRequests({ name: 'SCMRelease', payload: untold }, project, [])).toBe(true);
    const unnamed = { name: 'SoftwareRelease', payload: '{"repoName":"r"}' };
    expect(affectsReleaseRequests(unnamed, project, [])).toBe(true);
  });

  it('counts a deployment only while one of the requests is RELEASED and waiting for it', () => {
    const deployed = { name: 'DeploymentActive', payload: '{"applicationName":"qits-ci"}' };
    const rolledBack = { name: 'DeploymentFailed', payload: '{"status":"ROLLED_BACK"}' };
    expect(affectsReleaseRequests(deployed, project, [{ state: 'PENDING' }])).toBe(false);
    expect(affectsReleaseRequests(deployed, project, [{ state: 'RELEASED' }])).toBe(true);
    expect(affectsReleaseRequests(rolledBack, project, [{ state: 'RELEASED' }])).toBe(true);
    const skipped = { name: 'DeploymentSkipped', payload: '{"applicationName":"qits-ci"}' };
    expect(affectsReleaseRequests(skipped, project, [{ state: 'RELEASED' }])).toBe(true);
  });

  it('listens to request moves and changes, release and deployment events, rollbacks included', () => {
    expect(RELEASE_REQUEST_EVENTS).toEqual([
      'ReleaseRequestStateChanged',
      'ReleaseRequestChanged',
      'SCMRelease',
      'SoftwareRelease',
      'DeploymentActive',
      'DeploymentFailed',
      'DeploymentSkipped',
    ]);
  });
});

describe('mayNameRepository', () => {
  const untold = '00000000-0000-4000-8000-0000000000a1';
  const may = (payload: object) =>
    mayNameRepository({ name: 'X', payload: JSON.stringify(payload) }, 'one', 'service');

  it('takes a repository by its name and its project, as each event spells them', () => {
    const uuids = { projectId: untold, repoId: untold };
    expect(may({ ...uuids, projectSlug: 'one', repoName: 'service' })).toBe(true);
    expect(may({ projectId: 'one', repository: untold, repositoryName: 'service' })).toBe(true);
    expect(may({ ...uuids, projectSlug: 'one', repoName: 'other' })).toBe(false);
    // Another project's repository of the same name.
    expect(may({ ...uuids, projectSlug: 'two', repoName: 'service' })).toBe(false);
  });

  it('takes one that does not say its project, or names its repository by a uuid alone', () => {
    expect(may({ repoName: 'service' })).toBe(true);
    expect(may({ projectId: untold, repoName: 'service' })).toBe(true);
    expect(may({ projectId: untold, repoName: 'other' })).toBe(false);
    expect(may({ projectId: 'one', repoId: untold })).toBe(true);
    expect(may({ projectId: 'one', repository: untold })).toBe(true);
    expect(may({ projectId: 'two', repoId: untold })).toBe(false);
  });

  it('takes none that names no repository, and none before the page knows its own', () => {
    expect(may({ applicationName: 'service' })).toBe(false);
    expect(may({ projectId: 'one' })).toBe(false);
    const named = { name: 'X', payload: '{"repoName":"service"}' };
    expect(mayNameRepository(named, undefined, 'service')).toBe(false);
    expect(mayNameRepository(named, 'one', undefined)).toBe(false);
  });
});

describe('release request refreshes', () => {
  /** A wrapper's request, finalized without a deployment: the event of 2026-10-16. */
  const finalized = {
    name: 'ReleaseRequestStateChanged',
    payload: JSON.stringify({
      projectId: 'one',
      releaseRequestId: 'uuid-1',
      releaseRequestQualifiedId: 'qits-rr-1',
      previousState: 'RELEASED',
      state: 'FINALIZED',
    }),
  };
  const created = {
    name: 'ReleaseRequestStateChanged',
    payload: JSON.stringify({
      projectId: 'one',
      releaseRequestQualifiedId: 'qits-rr-3',
      state: 'PENDING',
    }),
  };
  const reprioritised = {
    name: 'ReleaseRequestChanged',
    payload: JSON.stringify({
      projectId: 'one',
      releaseRequestQualifiedId: 'qits-rr-2',
      priority: 'HIGH',
    }),
  };
  const released = {
    name: 'SCMRelease',
    payload: JSON.stringify({
      projectId: 'one',
      releaseRequestQualifiedId: 'qits-rr-2',
      version: '2026.1.1',
    }),
  };
  const deployed = { name: 'DeploymentActive', payload: '{"applicationName":"qits-ci"}' };

  it('reads the request an event names', () => {
    expect(releaseRequestOf(finalized)).toBe('qits-rr-1');
    expect(releaseRequestOf(deployed)).toBeUndefined();
  });

  it('moves the list on a state move, a creation among them, and on nothing else', () => {
    expect(changesReleaseRequestList(finalized)).toBe(true);
    expect(changesReleaseRequestList(created)).toBe(true);
    expect(changesReleaseRequestList(reprioritised)).toBe(false);
    expect(changesReleaseRequestList(released)).toBe(false);
  });

  it('reads the rows a burst names, and the list when one can move it or names no request', () => {
    expect(releaseRequestRefresh([reprioritised, released])).toEqual({
      list: false,
      rows: ['qits-rr-2'],
    });
    expect(releaseRequestRefresh([reprioritised, finalized]).list).toBe(true);
    expect(releaseRequestRefresh([deployed]).list).toBe(true);
  });
});

describe('affectsReleaseRequest', () => {
  const request = {
    qualifiedId: 'qits-rr-1',
    projectSlug: 'qits',
    repoName: 'repo1',
    state: 'RELEASED',
    version: '2026.1016.65430',
    mergedSha: 'fold1',
    releasedSha: 'tag1',
  };
  const event = (name: string, payload: object) => ({ name, payload: JSON.stringify(payload) });

  it('counts an event that names this request, and none that names another', () => {
    for (const name of ['ReleaseRequestStateChanged', 'ReleaseRequestChanged', 'SCMRelease']) {
      const named = (releaseRequestQualifiedId: string) =>
        event(name, { releaseRequestId: 'uuid', releaseRequestQualifiedId });
      expect(affectsReleaseRequest(named('qits-rr-1'), request)).toBe(true);
      expect(affectsReleaseRequest(named('qits-rr-2'), request)).toBe(false);
    }
  });

  it('counts an event that names a request by its uuid alone: it may be this one', () => {
    const step = event('ReleaseRequestStepChanged', { releaseRequestId: 'uuid' });
    expect(affectsReleaseRequest(step, request)).toBe(true);
    expect(mayNameRequest(step, undefined)).toBe(false);
    expect(mayNameRequest(event('ReleaseRequestStepChanged', {}), 'qits-rr-1')).toBe(false);
  });

  it('counts a SoftwareRelease that names no request by its repository and version only', () => {
    const released = (repoName: string, version: string, projectId = 'qits') =>
      event('SoftwareRelease', { projectId, repoName, version });
    // Another project's repository of the same name.
    expect(affectsReleaseRequest(released('repo1', request.version, 'other'), request)).toBe(false);
    expect(affectsReleaseRequest(released('repo1', request.version), request)).toBe(true);
    expect(affectsReleaseRequest(released('repo1', '2026.1.1'), request)).toBe(false);
    expect(affectsReleaseRequest(released('repo2', request.version), request)).toBe(false);
    // Whose repository it is, the event does not say: it may be this request's.
    expect(
      affectsReleaseRequest(
        released('repo1', request.version, '00000000-0000-4000-8000-000000000009'),
        request,
      ),
    ).toBe(true);
    // Before the tag, any release of its repository.
    expect(
      affectsReleaseRequest(released('repo1', '2026.1.1'), { ...request, version: undefined }),
    ).toBe(true);
  });

  it('counts no retired qits-ci build of its repository, even at its fold (qits-4063)', () => {
    const built = event('BuildFailed', { repoName: 'repo1', commitSha: 'fold1', branch: 'main' });
    expect(affectsReleaseRequest(built, request)).toBe(false);
  });

  it('counts a deployment of its version while it is RELEASED, and no other', () => {
    const deployed = (version: string) =>
      event('DeploymentActive', { applicationName: 'qits-ci', version });
    const rolledBack = event('DeploymentFailed', {
      status: 'ROLLED_BACK',
      version: request.version,
    });
    expect(affectsReleaseRequest(deployed(request.version), request)).toBe(true);
    expect(affectsReleaseRequest(rolledBack, request)).toBe(true);
    const skipped = event('DeploymentSkipped', { version: request.version });
    expect(affectsReleaseRequest(skipped, request)).toBe(true);
    expect(affectsReleaseRequest(deployed('2026.1.1'), request)).toBe(false);
    expect(
      affectsReleaseRequest(deployed(request.version), { ...request, state: 'FINALIZED' }),
    ).toBe(false);
  });

  it('counts nothing else, and nothing before the request is read', () => {
    expect(
      affectsReleaseRequest(event('SCMPublishCommit', { repoId: 'repo1', sha: 'fold1' }), request),
    ).toBe(false);
    expect(
      affectsReleaseRequest(
        event('ReleaseRequestChanged', { releaseRequestQualifiedId: 'qits-rr-1' }),
        {},
      ),
    ).toBe(false);
  });
});

describe('review thread events (qits-3668)', () => {
  const request = { qualifiedId: 'qits-rr-1', repoName: 'repo', state: 'RELEASED' };

  it('affect the request their releaseRequestQualifiedId names, and no other', () => {
    for (const name of RELEASE_THREAD_EVENTS) {
      const event = (payload: object) => ({ name, payload: JSON.stringify(payload) });
      const named = (releaseRequestQualifiedId: string) =>
        event({ requestId: 'uuid', repoName: 'repo', releaseRequestQualifiedId });
      expect(affectsReleaseRequest(named('qits-rr-1'), request)).toBe(true);
      expect(affectsReleaseRequest(named('qits-rr-2'), request)).toBe(false);
      expect(affectsReleaseRequest(named('qits-rr-1'), {})).toBe(false);
      // The uuid alone may be this request's.
      expect(affectsReleaseRequest(event({ requestId: 'uuid' }), request)).toBe(true);
      expect(affectsReleaseRequest(event({ repoName: 'repo' }), request)).toBe(false);
    }
  });

  it('leave the lists alone, and requestId means nothing on another event', () => {
    const names: readonly string[] = RELEASE_REQUEST_EVENTS;
    expect(RELEASE_THREAD_EVENTS.some((name) => names.includes(name))).toBe(false);
    const other = { name: 'ReleaseRequestChanged', payload: '{"requestId":"r1"}' };
    expect(affectsReleaseRequest(other, request)).toBe(false);
  });
});

describe('an automation of a release request (qits-5158)', () => {
  /** What qits-release publishes, as its `AutomationChanged` words it. */
  const changed = (releaseRequestQualifiedId?: string) => ({
    name: RELEASE_AUTOMATION_EVENTS[0],
    payload: JSON.stringify({
      releaseRequestId: '00000000-0000-4000-8000-000000000011',
      releaseRequestQualifiedId,
      kind: 'cli-tapes',
      state: 'FAILED',
    }),
  });

  it('concerns the request it names, and any while it names none by its qualified id', () => {
    const request = { qualifiedId: 'csa-rr-1' };
    expect(RELEASE_AUTOMATION_EVENTS).toEqual(['ReleaseRequestAutomationChanged']);
    expect(affectsReleaseRequest(changed('csa-rr-1'), request)).toBe(true);
    expect(affectsReleaseRequest(changed('csa-rr-2'), request)).toBe(false);
    expect(affectsReleaseRequest(changed(), request)).toBe(true);
  });
});
