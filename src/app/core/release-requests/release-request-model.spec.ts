import type { ReleaseRequestState } from '../../api/release';
import { releaseRequest } from '../../../testing/release-request';
import { isOpenRequest, RELEASE_REQUEST_STATES } from '$core/projects/release-request-states';
import type { ReleaseRequest, ReleaseSource } from './release-request.consumes';
import {
  approvalOutstanding,
  awaitingApproval,
  canMoveSource,
  canPrioritiseSource,
  canSetDeployHold,
  describeRefusal,
  formatInstant,
  formatRelativeTime,
  hasReleased,
  isChangeable,
  isSettled,
  priorityBadge,
  priorityOptions,
  refName,
  RELEASE_PRIORITIES,
  releaseConflict,
  releaseDetail,
  releaseSources,
  shortShaOrNone,
  sourceMarks,
  sourceMoves,
  sourceTitle,
} from './release-request-model';

// Pure rules, so hand-built requests (ported from qits-projects-frontend's model spec).

function source(overrides: Partial<ReleaseSource> = {}): ReleaseSource {
  return {
    kind: 'BRANCH',
    name: 'main',
    ref: 'refs/heads/main',
    implicit: false,
    priority: 'MEDIUM',
    addedBy: null,
    addedByAgentId: null,
    feature: false,
    explicitJoin: false,
    headSha: null,
    ...overrides,
  };
}

const TAG = source({
  kind: 'RELEASED_TAG',
  name: '2026.903.1',
  ref: 'refs/tags/2026.903.1',
  implicit: true,
});

function request(overrides: Partial<ReleaseRequest> = {}): ReleaseRequest {
  return releaseRequest({
    qualifiedId: 'qits-rr-1',
    projectSlug: 'qits',
    repoName: 'qits-ci',
    backingBranch: 'release/r1',
    sources: [source(), source({ name: 'adhoc-changes', ref: 'refs/heads/adhoc-changes' })],
    mergedSha: '20c377ee71fabe6f32429d1506989efecec7798b',
    state: 'PENDING',
    participantDetails: [{ name: 'someone', agentId: null }],
    retryable: false,
    createdAt: '2026-09-01T13:34:59.888123Z',
    updatedAt: '2026-09-01T13:34:59.888123Z',
    ...overrides,
  });
}

const ALL_STATES = Object.keys(RELEASE_REQUEST_STATES) as ReleaseRequestState[];
const OPEN_STATES = ALL_STATES.filter((state) => isOpenRequest({ state }));

describe('release request model', () => {
  describe('the approval gate', () => {
    it('is not on a request the service says nothing about', () => {
      expect(approvalOutstanding(request())).toBe(false);
    });

    it('is not on a repository whose releases need no person', () => {
      expect(approvalOutstanding(request({ approvalRequired: false }))).toBe(false);
    });

    it('is outstanding while the fold is unjudged, and answered once it is', () => {
      expect(
        approvalOutstanding(request({ approvalRequired: true, approvalState: 'REQUESTED' })),
      ).toBe(true);
      expect(
        approvalOutstanding(request({ approvalRequired: true, approvalState: 'APPROVED' })),
      ).toBe(false);
      expect(
        approvalOutstanding(request({ approvalRequired: true, approvalState: 'DECLINED' })),
      ).toBe(false);
    });

    it('reads an unknown word, and a missing one, as still waiting', () => {
      expect(approvalOutstanding(request({ approvalRequired: true, approvalState: 'MAYBE' }))).toBe(
        true,
      );
      expect(approvalOutstanding(request({ approvalRequired: true }))).toBe(true);
    });

    it('awaits approval only while the request is pending', () => {
      const asked = { approvalRequired: true, approvalState: 'REQUESTED' };
      expect(awaitingApproval(request(asked))).toBe(true);
      expect(awaitingApproval(request({ ...asked, state: 'READY' }))).toBe(false);
      expect(awaitingApproval(request({ ...asked, state: 'FAILED' }))).toBe(false);
    });
  });

  describe('isSettled', () => {
    it('counts the states that have stopped moving, a conflict and a rejection among them', () => {
      for (const state of [
        'FINALIZED',
        'REJECTED',
        'CONFLICTED',
        'SOURCE_MISSING',
        'WITHDRAWN',
        'OBSOLETE',
      ] as const) {
        expect(isSettled(request({ state }))).toBe(true);
      }
    });

    it('watches the states the gates and the worker are still working on, released included', () => {
      for (const state of ['QUEUED', 'PENDING', 'FOLDED', 'READY', 'RELEASED'] as const) {
        expect(isSettled(request({ state }))).toBe(false);
      }
    });

    it('splits FAILED on retryable, because the sweep is still trying one of them', () => {
      expect(isSettled(request({ state: 'FAILED', retryable: true }))).toBe(false);
      expect(isSettled(request({ state: 'FAILED', retryable: false }))).toBe(true);
    });

    it('treats an unknown state as still moving', () => {
      expect(isSettled(request({ state: 'RECONCILING' as ReleaseRequestState }))).toBe(false);
    });
  });

  describe('hasReleased', () => {
    it('is true from the tag being cut on', () => {
      expect(hasReleased(request({ state: 'RELEASED' }))).toBe(true);
      expect(hasReleased(request({ state: 'FINALIZED' }))).toBe(true);
    });

    it('is false everywhere there is no tag', () => {
      for (const state of ALL_STATES.filter((s) => s !== 'RELEASED' && s !== 'FINALIZED')) {
        expect(hasReleased(request({ state }))).toBe(false);
      }
    });
  });

  describe('isChangeable', () => {
    it('is everything the service does not refuse with 409: the open states minus released', () => {
      expect(ALL_STATES.filter((state) => isChangeable(request({ state })))).toEqual(OPEN_STATES);
    });
  });

  describe('canSetDeployHold', () => {
    it('is every open state, a queued request and one without its branch too (qits-5171)', () => {
      expect(ALL_STATES.filter((state) => canSetDeployHold(request({ state })))).toEqual(
        OPEN_STATES,
      );
    });

    it('is over once the tag is cut, also when the publish failed after it', () => {
      expect(canSetDeployHold(request({ state: 'FAILED', version: '2026.101.1' }))).toBe(false);
    });
  });

  describe('priorities', () => {
    it('are the six the service stores, weakest first', () => {
      expect(RELEASE_PRIORITIES).toEqual(['LOWEST', 'LOW', 'MEDIUM', 'HIGH', 'HIGHER', 'BLOCKING']);
    });

    it('leave the default and everything under it uncoloured', () => {
      for (const word of ['LOWEST', 'LOW', 'MEDIUM']) {
        expect(priorityBadge(word)).toEqual({ label: word.toLowerCase(), tone: 'neutral' });
      }
    });

    it('warn above the default and shout at the top of it', () => {
      expect(priorityBadge('HIGH')?.tone).toBe('waiting');
      expect(priorityBadge('HIGHER')?.tone).toBe('waiting');
      expect(priorityBadge('BLOCKING')?.tone).toBe('failed');
    });

    it('draw nothing where there is no priority', () => {
      expect(priorityBadge(undefined)).toBeNull();
      expect(priorityBadge(null)).toBeNull();
      expect(priorityBadge('  ')).toBeNull();
    });

    it('draw a word this build has never heard of as itself, uncoloured', () => {
      expect(priorityBadge('URGENT')).toEqual({ label: 'urgent', tone: 'neutral' });
    });

    it('offer the six in the service’s order, plus a stored word this build does not know', () => {
      expect(priorityOptions('HIGH')).toEqual(RELEASE_PRIORITIES);
      expect(priorityOptions(undefined)).toEqual(RELEASE_PRIORITIES);
      expect(priorityOptions('URGENT')).toEqual([...RELEASE_PRIORITIES, 'URGENT']);
    });

    it('are set on the named branches, never on the tags the service added', () => {
      expect(canPrioritiseSource(source())).toBe(true);
      expect(canPrioritiseSource(TAG)).toBe(false);
    });
  });

  describe('canMoveSource (qits-1665)', () => {
    const one = source({ name: 'ticket/a', ref: 'refs/heads/ticket/a' });
    const two = source({ name: 'ticket/b', ref: 'refs/heads/ticket/b' });
    const shared = (overrides: Partial<ReleaseRequest> = {}) =>
      request({ sources: [source(), one, two, TAG], ...overrides });

    it('holds for a named branch of an open, unqueued request that keeps another branch', () => {
      for (const state of OPEN_STATES.filter((open) => open !== 'QUEUED')) {
        expect(canMoveSource(shared({ state }), one)).toBe(true);
      }
    });

    it('does not hold once the request is past changing or not yet open to it', () => {
      for (const state of ['RELEASED', 'FINALIZED', 'WITHDRAWN', 'OBSOLETE', undefined] as const) {
        expect(canMoveSource(shared({ state }), one)).toBe(false);
      }
    });

    it('never moves the default branch or an automatic tag source', () => {
      expect(canMoveSource(shared(), source())).toBe(false);
      expect(canMoveSource(shared(), TAG)).toBe(false);
    });

    it('reads the default branch the repository names', () => {
      const trunk = source({ name: 'trunk', ref: 'refs/heads/trunk' });
      const onTrunk = request({ sources: [trunk, one, source()] });
      expect(canMoveSource(onTrunk, trunk, 'trunk')).toBe(false);
      // `main` is an ordinary branch on a repository whose default is `trunk`.
      expect(canMoveSource(onTrunk, one, 'trunk')).toBe(true);
      expect(canMoveSource(onTrunk, source(), 'trunk')).toBe(true);
    });

    it('does not hold on a queued request, which may have none after it', () => {
      expect(canMoveSource(shared({ state: 'QUEUED' }), one)).toBe(false);
      expect(canMoveSource(shared({ queuedBehindQualifiedId: 'qits-ci-rr-1' }), one)).toBe(false);
    });

    it('does not hold for the only branch besides the default one: that is withdraw', () => {
      expect(canMoveSource(request({ sources: [source(), one, TAG] }), one)).toBe(false);
    });
  });

  describe('sourceMoves', () => {
    it('lists the moves oldest first, and none on an answer without them', () => {
      const move = {
        fromQualifiedId: 'qits-ci-rr-1',
        toQualifiedId: 'qits-ci-rr-2',
        movedBy: 'someone',
        movedByAgentId: null,
        reason: 'not ready',
      };
      const later = { ...move, branch: 'ticket/b', movedAt: '2026-10-02T00:00:00Z' };
      const earlier = { ...move, branch: 'ticket/a', movedAt: '2026-10-01T00:00:00Z' };
      expect(sourceMoves(request({ sourceMoves: [later, earlier] }))).toEqual([earlier, later]);
      expect(sourceMoves(request())).toEqual([]);
    });
  });

  describe('releaseDetail', () => {
    it('is the sentence when there is one, and nothing when there is not', () => {
      expect(releaseDetail(request({ detail: 'The build failed.' }))).toBe('The build failed.');
      expect(releaseDetail(request({ detail: '  ' }))).toBeNull();
      expect(releaseDetail(request())).toBeNull();
    });
  });

  describe('releaseSources', () => {
    it('puts the branches somebody named before the tags the service added', () => {
      const sources = releaseSources(
        request({
          sources: [TAG, source({ name: 'adhoc-changes', ref: 'refs/heads/adhoc-changes' })],
        }),
      );
      expect(sources.map((entry) => entry.name)).toEqual(['adhoc-changes', '2026.903.1']);
    });

    it('keeps the service’s order within each kind', () => {
      const sources = releaseSources(
        request({ sources: [source(), source({ name: 'b', ref: 'refs/heads/b' }), TAG] }),
      );
      expect(sources.map((entry) => entry.name)).toEqual(['main', 'b', '2026.903.1']);
    });

    it('is empty for a request answered without the field', () => {
      expect(releaseSources(request({ sources: undefined }))).toEqual([]);
    });

    it('says on the implicit ones why they are there, and states the ref on all of them', () => {
      expect(sourceTitle(source())).toBe('refs/heads/main');
      expect(sourceTitle(TAG)).toContain('refs/tags/2026.903.1');
      expect(sourceTitle(TAG)).toContain('has not reached main yet');
    });
  });

  describe('sourceMarks (epic qits-1580)', () => {
    it('marks a counted source and one that joined past the freeze, and nothing else', () => {
      const labels = (entry: ReleaseSource) => sourceMarks(entry).map((mark) => mark.label);
      expect(labels(source({ feature: false, explicitJoin: false }))).toEqual([]);
      expect(labels(source())).toEqual([]);
      expect(labels(source({ name: 'ticket/x', feature: true }))).toEqual(['counted']);
      expect(labels(source({ name: 'ticket/x', feature: true, explicitJoin: true }))).toEqual([
        'counted',
        'joined',
      ]);
      expect(sourceMarks(source({ explicitJoin: true }))[0].title).toContain(
        'past the feature freeze',
      );
    });
  });

  describe('refName', () => {
    it('strips the two prefixes git spells and leaves anything else whole', () => {
      expect(refName('refs/heads/feature/x')).toBe('feature/x');
      expect(refName('refs/tags/2026.903.1')).toBe('2026.903.1');
      expect(refName('refs/remotes/origin/main')).toBe('refs/remotes/origin/main');
      expect(refName('main')).toBe('main');
    });
  });

  describe('releaseConflict', () => {
    const conflict = {
      target: 'release/r1',
      conflicts: [
        {
          path: 'pom.xml',
          head: 'refs/tags/2026.903.1',
          headSha: '9f1c2b3d4e5f60718293a4b5c6d7e8f901234567',
          reason: 'content',
          kind: 'CONTENT',
          ours: null,
          theirs: null,
        },
      ],
    };

    it('is the conflict when the read carries one, whatever the state is called', () => {
      expect(releaseConflict(request({ state: 'CONFLICTED', conflict }))).toBe(conflict);
      expect(
        releaseConflict(request({ state: 'RECONCILING' as ReleaseRequestState, conflict })),
      ).toBe(conflict);
    });

    it('is nothing when there is none, or one with no paths in it', () => {
      expect(releaseConflict(request())).toBeNull();
      expect(releaseConflict(request({ conflict: { ...conflict, conflicts: [] } }))).toBeNull();
    });
  });

  describe('formatting', () => {
    const now = Date.parse('2026-10-09T12:00:00Z');

    it('says how long ago, in the largest whole unit, and the date after a month', () => {
      expect(formatRelativeTime('2026-10-09T11:59:30Z', now)).toBe('just now');
      expect(formatRelativeTime('2026-10-09T11:55:00Z', now)).toBe('5m ago');
      expect(formatRelativeTime('2026-10-09T09:00:00Z', now)).toBe('3h ago');
      expect(formatRelativeTime('2026-10-07T12:00:00Z', now)).toBe('2d ago');
      expect(formatRelativeTime('2026-08-01T12:00:00Z', now)).toBe('1 Aug 2026');
      expect(formatRelativeTime(undefined, now)).toBe('—');
    });

    it('gives the exact instant in UTC', () => {
      expect(formatInstant('2026-10-09T14:05:09.123Z')).toBe('9 Oct 2026 14:05:09Z');
      expect(formatInstant('not a date')).toBe('—');
    });

    it('abbreviates a sha, and says — for none', () => {
      expect(shortShaOrNone('20c377ee71fabe6f32429d1506989efecec7798b')).toBe('20c377e');
      expect(shortShaOrNone(undefined)).toBe('—');
    });

    it('names a refusal by its status and the service’s message', () => {
      expect(describeRefusal(409, 'already released')).toBe('409 already released');
      expect(describeRefusal(500, undefined)).toBe('500');
      expect(describeRefusal(0, undefined)).toBe('the service is unreachable');
    });
  });
});
