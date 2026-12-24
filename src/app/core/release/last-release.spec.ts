import { releaseGoldenMasters } from '../../../testing/golden-masters';
import { answerWithGaps } from '../../../testing/release-request';
import type { ProjectRelease } from './project-releases.consumes';
import {
  isLiveTicking,
  lastRelease,
  liveReleaseSeconds,
  movesLastRelease,
  releaseSeconds,
  releaseTimingOf,
} from './last-release';

/** The project qits-release recorded with an open request and a finalized one. */
const recorded = (operationId = 'listProjectReleaseRequests') =>
  releaseGoldenMasters.body<{ requests: ProjectRelease[] }>(
    'a project with a finalized release request',
    operationId,
  );

/**
 * A finalized request of repository `r`, opened at 10:00, whose release took an hour: the recorded
 * one with those fields.
 */
const request = (fields: Partial<ProjectRelease> = {}): ProjectRelease => ({
  ...recorded().requests.find((entry) => entry.state === 'FINALIZED')!,
  p95ReleaseSeconds: null,
  repoName: 'r',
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
    expect(
      releaseSeconds(answerWithGaps(request(), { releaseSeconds: undefined })),
    ).toBeUndefined();
  });
});

describe('releaseTimingOf and liveReleaseSeconds', () => {
  const startIso = '2026-12-18T14:00:00Z';
  const startMs = Date.parse(startIso);

  it('returns finalized duration and historical p95 when finished', () => {
    const timing = releaseTimingOf(
      request({
        releaseSeconds: 300,
        p95ReleaseSeconds: 420,
        timing: { elapsedSeconds: null, activeStartedAt: null },
      }),
    );
    expect(timing).toEqual({
      seconds: 300,
      activeStartedAtMs: undefined,
      p95Seconds: 420,
      paused: false,
    });
    expect(liveReleaseSeconds(timing, startMs + 60_000)).toBe(300);
    expect(isLiveTicking(timing.activeStartedAtMs, startMs + 60_000)).toBe(false);
  });

  it('ticks client-side from elapsedSeconds + activeStartedAt when actively running', () => {
    const timing = releaseTimingOf(
      request({
        state: 'RELEASED',
        releaseSeconds: null,
        p95ReleaseSeconds: 240,
        timing: { elapsedSeconds: 90, activeStartedAt: startIso },
      }),
    );
    expect(timing).toEqual({
      seconds: 90,
      activeStartedAtMs: startMs,
      p95Seconds: 240,
      paused: false,
    });
    expect(liveReleaseSeconds(timing, startMs + 45_000)).toBe(135);
    expect(liveReleaseSeconds(timing, startMs + 46_000)).toBe(136);
    // Minor negative clock skew clamps active delta to 0.
    expect(liveReleaseSeconds(timing, startMs - 2_000)).toBe(90);
    expect(isLiveTicking(timing.activeStartedAtMs, startMs + 45_000)).toBe(true);
  });

  it('freezes at elapsedSeconds when paused in queue or waiting on approval', () => {
    const timing = releaseTimingOf(
      request({
        state: 'FOLDED',
        releaseSeconds: null,
        p95ReleaseSeconds: 240,
        timing: { elapsedSeconds: 120, activeStartedAt: null },
      }),
    );
    expect(timing).toEqual({
      seconds: 120,
      activeStartedAtMs: undefined,
      p95Seconds: 240,
      paused: true,
    });
    expect(liveReleaseSeconds(timing, startMs + 300_000)).toBe(120);
    expect(isLiveTicking(timing.activeStartedAtMs, startMs + 300_000)).toBe(false);
  });

  it('stops ticking and omits stale active timestamps older than a day', () => {
    const timing = releaseTimingOf(
      request({
        state: 'PENDING',
        releaseSeconds: null,
        p95ReleaseSeconds: 1800,
        timing: { elapsedSeconds: 0, activeStartedAt: '2026-01-01T00:00:00Z' },
      }),
    );
    expect(liveReleaseSeconds(timing, startMs)).toBeUndefined();
    expect(isLiveTicking(timing.activeStartedAtMs, startMs)).toBe(false);
  });
});

describe('lastRelease', () => {
  it('takes the repository’s newest released request when none is open', () => {
    const requests = [
      request({ version: '1', createdAt: '2026-12-01T10:00:00Z' }),
      request({
        version: '2',
        state: 'RELEASED',
        releaseSeconds: null,
        p95ReleaseSeconds: 400,
        timing: { elapsedSeconds: 120, activeStartedAt: '2026-12-18T14:00:00Z' },
      }),
      request({ state: 'WITHDRAWN', createdAt: '2026-12-10T10:00:00Z' }),
      request({ repoName: 'x', state: 'READY', createdAt: '2026-12-11T10:00:00Z' }),
    ];
    expect(lastRelease(requests, 'r')).toEqual({
      label: '2',
      tone: 'ok',
      seconds: 120,
      activeStartedAtMs: Date.parse('2026-12-18T14:00:00Z'),
      p95Seconds: 400,
      paused: false,
    });
  });

  it('takes an open request over a released one, by its id while it has no version', () => {
    const requests = [
      request({ version: '1' }),
      request({
        qualifiedId: 'r-rr-2',
        version: null,
        state: 'PENDING',
        createdAt: '2026-12-10T10:00:00Z',
        releaseSeconds: null,
      }),
    ];
    expect(lastRelease(requests, 'r')).toEqual({
      label: 'rr-2',
      tone: 'waiting',
      seconds: undefined,
      activeStartedAtMs: undefined,
      p95Seconds: undefined,
      paused: false,
    });
  });

  it('shows a rejected request, which a push brings back, in the failed tone with its finished duration', () => {
    const requests = [
      request({ version: '1' }),
      request({
        version: '2',
        state: 'REJECTED',
        createdAt: '2026-12-10T10:00:00Z',
        releaseSeconds: 300,
        p95ReleaseSeconds: 600,
      }),
    ];
    expect(lastRelease(requests, 'r')).toEqual({
      label: '2',
      tone: 'failed',
      seconds: 300,
      activeStartedAtMs: undefined,
      p95Seconds: 600,
      paused: false,
    });
  });

  it('is none for a repository with no open or released request', () => {
    expect(lastRelease([request({ state: 'WITHDRAWN' })], 'r')).toBeUndefined();
    expect(lastRelease([request({ state: 'OBSOLETE' })], 'r')).toBeUndefined();
    expect(lastRelease([request()], undefined)).toBeUndefined();
  });
});

describe('lastRelease of the recorded project', () => {
  /** The one repository the recording's requests are of. */
  const REPO = recorded().requests[0].repoName;

  it('is the open request, by its id: it has no version yet', () => {
    const shown = lastRelease(recorded().requests, REPO);
    expect(shown?.tone).toBe('waiting');
    const id = recorded().requests.find((request) => request.state === 'PENDING')?.qualifiedId;
    expect(id?.endsWith(`-${shown?.label}`)).toBe(true);
    expect(shown?.label).toMatch(/^rr-\d+$/);
  });

  it('is the one request the service answers as the repository’s last release (qits-4011)', () => {
    const last = recorded('listProjectLastReleases').requests;
    expect(last).toHaveLength(1);
    expect(lastRelease(last, REPO)).toEqual(lastRelease(recorded().requests, REPO));
  });

  it('is the FINALIZED request once none is open, with the release time the service measured', () => {
    const released = recorded().requests.filter((request) => request.state === 'FINALIZED');
    expect(lastRelease(released, REPO)).toEqual({
      label: '2026.1209.104500',
      tone: 'ok',
      seconds: released[0].releaseSeconds ?? undefined,
      activeStartedAtMs: undefined,
      p95Seconds: released[0].p95ReleaseSeconds ?? undefined,
      paused: false,
    });
  });
});

describe('movesLastRelease', () => {
  const event = (name: string, payload: object) => ({ name, payload: JSON.stringify(payload) });

  it('follows release state, request, and step moves of the page’s repositories', () => {
    const moves = (name: string, payload: object) =>
      movesLastRelease(event(name, payload), new Set(['r']), 'qits');
    const ofR = { projectSlug: 'qits', repoName: 'r' };
    expect(moves('ReleaseRequestStateChanged', ofR)).toBe(true);
    expect(moves('ReleaseRequestStepChanged', ofR)).toBe(true);
    expect(moves('ReleaseRequestChanged', ofR)).toBe(true);
    expect(moves('ReleaseRequestStateChanged', { ...ofR, repoName: 'x' })).toBe(false);
    expect(moves('BuildSuccessful', ofR)).toBe(false);
    // Another project's repository of the same name; the project by a UUID alone, which may be this one.
    expect(moves('ReleaseRequestStateChanged', { ...ofR, projectSlug: 'other' })).toBe(false);
    expect(
      moves('ReleaseRequestStateChanged', {
        projectId: '00000000-0000-4000-8000-000000000009',
        repoName: 'r',
      }),
    ).toBe(true);
    // An event that names no repository may be about any.
    expect(moves('ReleaseRequestStateChanged', { projectSlug: 'qits' })).toBe(true);
  });
});
