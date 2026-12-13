import { releaseGoldenMasters, REPO_ID } from '../../../testing/golden-masters';
import type { ProjectRelease } from './project-releases.consumes';
import { lastRelease, movesLastRelease, releaseSeconds } from './last-release';

/** A request of repository `r`, opened at 10:00 and on main at 11:00, with no approval. */
const request = (fields: Partial<ProjectRelease> = {}): ProjectRelease => ({
  id: 'a',
  repoId: 'r',
  state: 'FINALIZED',
  version: '2026.1209.100000',
  createdAt: '2026-12-09T10:00:00Z',
  approvalRequired: false,
  mergedToMainAt: '2026-12-09T11:00:00Z',
  ...fields,
});

describe('releaseSeconds', () => {
  it('counts from opening to main when nobody had to approve', () => {
    expect(releaseSeconds(request())).toBe(3600);
  });

  it('leaves out the wait from the build verdict to the approval', () => {
    const approved = request({
      approvalRequired: true,
      buildVerdict: { updatedAt: '2026-12-09T10:10:00Z' },
      approvedAt: '2026-12-09T10:40:00Z',
    });
    expect(releaseSeconds(approved)).toBe(1800);
  });

  it('leaves nothing out for an approval given before the verdict', () => {
    const early = request({
      approvalRequired: true,
      buildVerdict: { updatedAt: '2026-12-09T10:30:00Z' },
      approvedAt: '2026-12-09T10:05:00Z',
    });
    expect(releaseSeconds(early)).toBe(3600);
  });

  it('leaves nothing out when no approval was required', () => {
    const unneeded = request({
      buildVerdict: { updatedAt: '2026-12-09T10:10:00Z' },
      approvedAt: '2026-12-09T10:40:00Z',
    });
    expect(releaseSeconds(unneeded)).toBe(3600);
  });

  it('has no time before the release reached main', () => {
    expect(
      releaseSeconds(request({ state: 'RELEASED', mergedToMainAt: undefined })),
    ).toBeUndefined();
  });

  it('tracks attemptStartedAt -> mergedToMainAt when a request recovered after rejection', () => {
    const retried = request({
      createdAt: '2026-12-12T09:31:22Z',
      attemptStartedAt: '2026-12-12T11:12:23Z',
      mergedToMainAt: '2026-12-12T11:36:01Z',
    });
    expect(releaseSeconds(retried)).toBe(1418);
  });

  it('treats rejection as a finish using attemptStartedAt -> attemptFinishedAt', () => {
    const rejected = request({
      state: 'REJECTED',
      createdAt: '2026-12-12T09:31:22Z',
      attemptStartedAt: '2026-12-12T09:31:22Z',
      attemptFinishedAt: '2026-12-12T09:37:10Z',
      mergedToMainAt: undefined,
    });
    expect(releaseSeconds(rejected)).toBe(348);
  });
});

describe('lastRelease', () => {
  it('takes the repository’s newest released request when none is open', () => {
    const requests = [
      request({ id: 'old', version: '1', createdAt: '2026-12-01T10:00:00Z' }),
      request({ id: 'new', version: '2', state: 'RELEASED', mergedToMainAt: undefined }),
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
        attemptStartedAt: '2026-12-10T10:00:00Z',
        attemptFinishedAt: '2026-12-10T10:05:00Z',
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
  const recorded = () =>
    releaseGoldenMasters.body(
      'a project with a finalized release request',
      'listProjectReleaseRequests',
    ) as { requests: ProjectRelease[] };

  it('is the open request, by its id: it has no version yet', () => {
    const shown = lastRelease(recorded().requests, REPO_ID);
    expect(shown?.tone).toBe('waiting');
    expect(shown?.seconds).toBeUndefined();
    const id = recorded().requests.find((request) => request.state === 'PENDING')?.qualifiedId;
    expect(id?.endsWith(`-${shown?.label}`)).toBe(true);
    expect(shown?.label).toMatch(/^rr-\d+$/);
  });

  it('is the FINALIZED request once none is open', () => {
    const released = recorded().requests.filter((request) => request.state === 'FINALIZED');
    // The recording freezes every instant to one, so its release took no time.
    expect(lastRelease(released, REPO_ID)).toEqual({
      label: '2026.1209.104500',
      tone: 'ok',
      seconds: 0,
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
