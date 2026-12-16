import { releaseGoldenMasters, REPO_ID } from '../../../testing/golden-masters';
import type { ProjectRelease } from './project-releases.consumes';
import { lastRelease, movesLastRelease, releaseSeconds } from './last-release';

/** A finalized request of repository `r`, opened at 10:00, whose release took an hour. */
const request = (fields: Partial<ProjectRelease> = {}): ProjectRelease => ({
  id: 'a',
  repoId: 'r',
  state: 'FINALIZED',
  version: '2026.1209.100000',
  createdAt: '2026-12-09T10:00:00Z',
  releaseSeconds: 3600,
  ...fields,
});

describe('releaseSeconds', () => {
  it('is the release time qits-release-service measured', () => {
    expect(releaseSeconds(request())).toBe(3600);
    expect(releaseSeconds(request({ releaseSeconds: 540 }))).toBe(540);
  });

  it('has none while the attempt runs', () => {
    expect(releaseSeconds(request({ state: 'RELEASED', releaseSeconds: null }))).toBeUndefined();
    expect(releaseSeconds(request({ releaseSeconds: undefined }))).toBeUndefined();
  });
});

describe('lastRelease', () => {
  it('takes the repository’s newest released request when none is open', () => {
    const requests = [
      request({ id: 'old', version: '1', createdAt: '2026-12-01T10:00:00Z' }),
      request({ id: 'new', version: '2', state: 'RELEASED', releaseSeconds: null }),
      request({ id: 'gone', state: 'WITHDRAWN', createdAt: '2026-12-10T10:00:00Z' }),
      request({ id: 'other', repoId: 'x', state: 'READY', createdAt: '2026-12-11T10:00:00Z' }),
    ];
    expect(lastRelease(requests, 'r')).toEqual({ label: '2', tone: 'ok', seconds: undefined });
  });

  it('takes an open request over a released one, by its id while it has no version', () => {
    const requests = [
      request({ id: 'done', version: '1' }),
      request({
        id: 'open',
        qualifiedId: 'r-rr-2',
        version: undefined,
        state: 'PENDING',
        createdAt: '2026-12-10T10:00:00Z',
        releaseSeconds: null,
      }),
    ];
    expect(lastRelease(requests, 'r')).toEqual({
      label: 'rr-2',
      tone: 'waiting',
      seconds: undefined,
    });
  });

  it('shows a rejected request, which a push brings back, in the failed tone with its finished duration', () => {
    const requests = [
      request({ id: 'done', version: '1' }),
      request({
        id: 'stuck',
        version: '2',
        state: 'REJECTED',
        createdAt: '2026-12-10T10:00:00Z',
        releaseSeconds: 300,
      }),
    ];
    expect(lastRelease(requests, 'r')).toEqual({ label: '2', tone: 'failed', seconds: 300 });
  });

  it('is none for a repository with no open or released request', () => {
    expect(lastRelease([request({ state: 'WITHDRAWN' })], 'r')).toBeUndefined();
    expect(lastRelease([request()], undefined)).toBeUndefined();
  });
});

describe('lastRelease of the recorded project', () => {
  const recorded = (operationId = 'listProjectReleaseRequests') =>
    releaseGoldenMasters.body('a project with a finalized release request', operationId) as {
      requests: ProjectRelease[];
    };

  it('is the open request, by its id: it has no version yet', () => {
    const shown = lastRelease(recorded().requests, REPO_ID);
    expect(shown?.tone).toBe('waiting');
    expect(shown?.seconds).toBeUndefined();
    const id = recorded().requests.find((request) => request.state === 'PENDING')?.qualifiedId;
    expect(id?.endsWith(`-${shown?.label}`)).toBe(true);
    expect(shown?.label).toMatch(/^rr-\d+$/);
  });

  it('is the one request the service answers as the repository’s last release (qits-4011)', () => {
    const last = recorded('listProjectLastReleases').requests;
    expect(last).toHaveLength(1);
    expect(lastRelease(last, REPO_ID)).toEqual(lastRelease(recorded().requests, REPO_ID));
  });

  it('is the FINALIZED request once none is open, with the release time the service measured', () => {
    const released = recorded().requests.filter((request) => request.state === 'FINALIZED');
    expect(lastRelease(released, REPO_ID)).toEqual({
      label: '2026.1209.104500',
      tone: 'ok',
      seconds: released[0].releaseSeconds ?? undefined,
    });
  });
});

describe('movesLastRelease', () => {
  const event = (name: string, payload: object) => ({ name, payload: JSON.stringify(payload) });

  it('follows release state moves of the page’s repositories', () => {
    const ids = new Set(['r']);
    expect(movesLastRelease(event('ReleaseRequestStateChanged', { repoId: 'r' }), ids)).toBe(true);
    expect(movesLastRelease(event('ReleaseRequestStateChanged', { repoId: 'x' }), ids)).toBe(false);
    expect(movesLastRelease(event('BuildSuccessful', { repoId: 'r' }), ids)).toBe(false);
  });
});
