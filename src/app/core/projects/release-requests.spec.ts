import type { ReleaseRequestState } from '../../api/release';
import { listedRequest } from '../../../testing/release-request';
import type { ReleaseRequestEntry } from './projects.consumes';
import {
  freezeChip,
  freezeCount,
  freezeFact,
  queuedBehind,
  queuedNext,
  gateTone,
  latestReleaseRequest,
  nobodyWatching,
  participantsOf,
  releaseRequestRef,
  requestBadge,
  requestItems,
  requestTitle,
  shortSha,
  utcMinute,
} from './release-requests';
import { requestTone } from './release-request-states';

/** The recorded request in each state, the finalized one last, as the list answers them. */
const recorded = (): readonly ReleaseRequestEntry[] =>
  (['PENDING', 'RELEASED', 'READY', 'REJECTED', 'CONFLICTED', 'FINALIZED'] as const).map((state) =>
    listedRequest({ state }),
  );

describe('release requests', () => {
  it('colours gates and requests by how they stand', () => {
    expect(['PASSED', 'PENDING', 'FAILED', 'UNKNOWN'].map(gateTone)).toEqual([
      'ok',
      'waiting',
      'failed',
      'neutral',
    ]);
    expect(
      ['READY', 'RELEASED', 'FINALIZED', 'PENDING', 'CONFLICTED', 'REJECTED', 'WITHDRAWN'].map(
        requestTone,
      ),
    ).toEqual(['ok', 'ok', 'ok', 'waiting', 'failed', 'failed', 'neutral']);
  });

  it('names a request by its state, or as awaiting approval while a person must approve', () => {
    const [pending] = recorded();
    expect(requestBadge(pending)).toEqual({ label: 'pending', tone: 'waiting' });
    // The same request with an approval outstanding.
    const asked = { ...pending, approvalRequired: true, approvalState: 'REQUESTED' };
    expect(requestBadge(asked)).toEqual({ label: 'awaiting approval', tone: 'waiting' });
    expect(requestBadge({ ...asked, approvalState: 'APPROVED' }).label).toBe('pending');
    // qits-5171: a wait, a stop that needs a person, and a state of a newer service.
    expect(requestBadge({ ...asked, state: 'QUEUED' })).toEqual({
      label: 'queued',
      tone: 'waiting',
    });
    expect(requestBadge({ ...asked, state: 'SOURCE_MISSING' })).toEqual({
      label: 'source missing',
      tone: 'failed',
    });
    expect(requestBadge({ ...asked, state: 'RECONCILING' as ReleaseRequestState })).toEqual({
      label: 'reconciling',
      tone: 'neutral',
    });
  });

  it('says nobody is watching a stopped request the platform opened by itself', () => {
    const rejected = recorded().find((r) => r.state === 'REJECTED')!;
    expect(nobodyWatching(rejected)).toBe(false);
    // The same request, opened by the platform itself.
    expect(nobodyWatching({ ...rejected, automatic: true })).toBe(true);
    expect(nobodyWatching({ ...recorded()[0], automatic: true })).toBe(false);
    expect(nobodyWatching({ state: 'SOURCE_MISSING', automatic: true })).toBe(true);
    expect(nobodyWatching({ state: 'QUEUED', automatic: true })).toBe(false);
  });

  it('takes the request changed last as the newest, the first one on a tie', () => {
    const requests = recorded();
    // Every request changed at the same instant, so the first one wins.
    expect(latestReleaseRequest(requests)).toBe(requests[0]);
    // The FINALIZED one, listed last, changed later than all the others.
    const later = requests.map((r) =>
      r.state === 'FINALIZED' ? { ...r, updatedAt: '2026-01-02T00:00:00Z' } : r,
    );
    expect(latestReleaseRequest(later)?.state).toBe('FINALIZED');
    expect(latestReleaseRequest([])).toBeUndefined();
  });

  it('writes instants in UTC to the minute and shas to seven characters', () => {
    expect(utcMinute('2026-01-01T00:00:00Z')).toBe('2026-01-01 00:00 UTC');
    expect(utcMinute(undefined)).toBe('');
    expect(utcMinute('not a date')).toBe('');
    expect(shortSha('0000000000000000000000000000000000000004')).toBe('0000000');
    expect(shortSha(null)).toBe('');
  });

  it('links a request by its logical id', () => {
    const [first] = recorded();
    expect(releaseRequestRef(first)).toMatch(/-rr-\d+$/);
    expect(releaseRequestRef(first)).toBe(first.qualifiedId);
  });
});

describe('the soft feature freeze (epic qits-1580)', () => {
  /** rr-2, queued behind rr-1 (1 of 3 counted), then rr-1, frozen at 3 of 3. */
  const recorded = (): readonly ReleaseRequestEntry[] => [
    listedRequest({
      qualifiedId: 'csa-rr-2',
      queuedBehindQualifiedId: 'csa-rr-1',
      featureFreeze: { features: 1, threshold: 3, frozen: false, source: 'PLATFORM' },
    }),
    listedRequest({
      qualifiedId: 'csa-rr-1',
      queuedNextQualifiedId: 'csa-rr-2',
      featureFreeze: { features: 3, threshold: 3, frozen: true, source: 'PLATFORM' },
    }),
  ];

  it('chips a frozen request with its count, and nothing else', () => {
    const [queued, frozen] = recorded();
    expect(freezeChip(frozen)).toEqual({ label: 'frozen 3/3', tone: 'waiting' });
    expect(freezeChip(queued)).toBeNull();
    // The frozen request once released; its freeze no longer holds anything back.
    expect(freezeChip({ ...frozen, state: 'RELEASED' })).toBeNull();
  });

  it('counts an active request quietly, but not a frozen, queued, empty or switched-off one', () => {
    const [queued, frozen] = recorded();
    expect(freezeCount(frozen)).toBeNull();
    expect(freezeCount(queued)).toBeNull();
    // The queued request once nothing is ahead of it.
    const active = { ...queued, queuedBehindQualifiedId: null };
    expect(freezeCount(active)).toBe('1/3');
    expect(
      freezeCount({ ...active, featureFreeze: { ...active.featureFreeze, features: 0 } }),
    ).toBeNull();
    expect(
      freezeCount({ ...active, featureFreeze: { ...active.featureFreeze, threshold: 0 } }),
    ).toBeNull();
    expect(freezeCount({ ...active, state: 'FINALIZED' })).toBeNull();
  });

  it('names the requests either side of the queue by logical id', () => {
    const [queued, frozen] = recorded();
    expect(queuedBehind(queued)).toBe(frozen.qualifiedId);
    expect(queuedNext(frozen)).toBe(queued.qualifiedId);
    expect(queuedBehind(frozen)).toBeNull();
    expect(queuedNext(queued)).toBeNull();
  });

  it('says the freeze in force: count, frozen, and the level that set the threshold', () => {
    const [queued, frozen] = recorded();
    expect(freezeFact(frozen)).toBe('3 of 3 counted branches · frozen · threshold from platform');
    expect(freezeFact(queued)).toBe('1 of 3 counted branches · threshold from platform');
    // A repository that switched the freeze off (threshold 0).
    expect(
      freezeFact({
        ...frozen,
        featureFreeze: { features: 3, threshold: 0, frozen: false, source: 'REPOSITORY' },
      }),
    ).toBe('off (repository)');
    expect(
      freezeFact({ ...frozen, featureFreeze: { ...frozen.featureFreeze, source: 'PROJECT' } }),
    ).toBe('3 of 3 counted branches · frozen · threshold from project');
  });
});

describe('what a request carries and who asked (qits-1673, qits-5158)', () => {
  const carrying = (...names: string[]) => ({ sources: names.map((name) => ({ name })) });
  const shown = (...names: string[]) =>
    requestItems(carrying(...names)).map(({ qualifiedId, text }) => [qualifiedId, text]);

  it('names a recorded request by its work items, linked, and leaves main out', () => {
    const request = listedRequest();
    expect(request.sources.map((source) => source.name)).toContain('main');
    expect(requestItems(request).map(({ qualifiedId, text }) => [qualifiedId, text])).toEqual([
      ['qits-12', 'qits-12'],
      ['qits-13', 'qits-13'],
    ]);
    expect(requestTitle(request)).toBe('qits-12, qits-13');
  });

  it('links a ticket’s and an epic’s branch, and names any other', () => {
    expect(
      shown('main', 'ticket/qits-12', 'epic/qits-g-3', 'external/qits-14-fix', 'maintenance/deps'),
    ).toEqual([
      ['qits-12', 'qits-12'],
      ['qits-g-3', 'qits-g-3'],
      [null, 'external/qits-14-fix'],
      [null, 'maintenance/deps'],
    ]);
  });

  it('links a second branch of a work item to it, under its own name', () => {
    expect(shown('main', 'ticket/qits-12-extra', 'epic/qits-3-part-2')).toEqual([
      ['qits-12', 'ticket/qits-12-extra'],
      ['qits-3', 'epic/qits-3-part-2'],
    ]);
  });

  it('names a branch that only looks like a work item’s by itself', () => {
    expect(shown('ticket/rounding', 'ticket/qits-12/x', 'feature/ticket/qits-12')).toEqual([
      [null, 'ticket/rounding'],
      [null, 'ticket/qits-12/x'],
      [null, 'feature/ticket/qits-12'],
    ]);
  });

  it('names main when it is the only source, and nothing without one', () => {
    expect(shown('main')).toEqual([[null, 'main']]);
    expect(requestTitle(carrying())).toBe('');
  });

  it('lists who asked, without a blank name', () => {
    const agent = { name: 'tok-workspace-agent-a', agentId: 'a' };
    const person = { name: 'dev', agentId: null };
    expect(
      participantsOf({ participantDetails: [agent, { name: '', agentId: null }, person] }),
    ).toEqual([agent, person]);
  });
});
