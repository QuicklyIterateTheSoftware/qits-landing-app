import { answerWithGaps, manualReview, releaseRequest } from '../../../testing/release-request';
import type { ApprovalRequirement, ReleaseRequest } from './release-request.consumes';
import {
  activeApprovalKind,
  approvalActionsState,
  approvalLines,
  approvalOffer,
  NO_FOLD_NOTE,
  roleName,
  THREADS_NOTE,
} from './approval-requirements';

// Pure rules, on qits-release's recorded request with the requirements a case needs.

const NOW = Date.parse('2026-01-01T03:00:00Z');

/** The recorded requirement: `manual-review`, a person's, open. */
const OPEN = manualReview();

/** An approval of the whole fold by an agent. */
const APPROVED = {
  approver: 'agent-7',
  approverAgentId: null,
  roles: ['agent', 'agent@shop'],
  at: '2026-01-01T00:00:00Z',
  kind: 'SHA' as const,
  mergedSha: releaseRequest().mergedSha!,
};

const SATISFIED: ApprovalRequirement = {
  id: 'automation:screenshot-baselines',
  reason: 'Screenshot baselines changed',
  admits: ['agent', 'person'],
  excludesAuthors: false,
  detail: ['src/app/__screenshots__/home.png'],
  satisfied: true,
  satisfiedBy: APPROVED,
};

/** Without requirements, or with `null`: an older service's answer, which the contract rules out. */
function request(approvalRequirements?: ApprovalRequirement[] | null): ReleaseRequest {
  const waiting = releaseRequest({
    state: 'FOLDED',
    approvalRequired: true,
    approvalState: 'WAITING',
  });
  return approvalRequirements
    ? { ...waiting, approvalRequirements }
    : answerWithGaps(waiting, { approvalRequirements });
}

const loaded = (eligibleRequirementIds: string[], heldRoles: string[] = ['person']) =>
  ({ status: 'loaded', value: { eligibleRequirementIds, heldRoles } }) as const;

describe('approval requirements', () => {
  describe('roleName', () => {
    it('reads the role forms', () => {
      expect(roleName('person')).toBe('a person or an admin agent');
      expect(roleName('agent')).toBe('an agent of this project');
      expect(roleName('agent@shop')).toBe('an agent of shop');
      expect(roleName('desk')).toBe('the delivery desk');
      expect(roleName('desk@shop')).toBe('the delivery desk of shop');
      expect(roleName('auditor')).toBe('auditor');
    });
  });

  describe('approvalLines', () => {
    it('is null for an answer without requirements, so the page draws as before', () => {
      expect(approvalLines(request())).toBeNull();
      expect(approvalLines(request(null))).toBeNull();
    });

    it('is empty for a fold that needs no approval', () => {
      expect(approvalLines(request([]))).toEqual([]);
    });

    it('reads reason, roles, detail and who satisfied it', () => {
      const [open, satisfied] = approvalLines(request([OPEN, SATISFIED]), NOW)!;
      expect(open).toEqual({
        id: 'manual-review',
        reason: OPEN.reason,
        admits: 'a person or an admin agent',
        excludesAuthors: false,
        detail: [],
        satisfied: false,
        satisfiedBy: null,
      });
      expect(satisfied.admits).toBe('an agent of this project, a person or an admin agent');
      expect(satisfied.detail).toEqual(['src/app/__screenshots__/home.png']);
      expect(satisfied.satisfiedBy).toEqual({
        approver: 'agent-7',
        agentId: null,
        roles: 'agent, agent@shop',
        when: '3h ago',
        at: '1 Jan 2026 00:00:00Z',
        kind: 'this fold',
        carriedFrom: '',
      });
    });

    it('names what each approval holds for, and marks one carried from an earlier fold (qits-4032)', () => {
      const by = (kind: 'SHA' | 'REQUEST', mergedSha: string) => ({
        ...SATISFIED,
        satisfiedBy: { ...APPROVED, kind, mergedSha },
      });
      const current = 'c0ffee0000000000000000000000000000000001';
      const earlier = 'abcdef1000000000000000000000000000000002';
      const [fold, here, carried] = approvalLines(
        {
          ...request([by('SHA', current), by('REQUEST', current), by('REQUEST', earlier)]),
          mergedSha: current,
        },
        NOW,
      )!.map((line) => line.satisfiedBy!);
      expect([fold.kind, fold.carriedFrom]).toEqual(['this fold', '']);
      expect([here.kind, here.carriedFrom]).toEqual(['the whole request', '']);
      expect([carried.kind, carried.carriedFrom]).toEqual(['the whole request', 'abcdef1']);
    });

    it('marks nothing carried when either fold is unknown', () => {
      const line = (requestSha: string | null, satisfiedBy: typeof APPROVED) =>
        approvalLines(
          { ...request([{ ...SATISFIED, satisfiedBy }]), mergedSha: requestSha },
          NOW,
        )![0].satisfiedBy!.carriedFrom;
      expect(line(null, { ...APPROVED, mergedSha: 'abcdef1' })).toBe('');
      expect(line('abcdef1', answerWithGaps(APPROVED, { mergedSha: undefined }))).toBe('');
    });

    it('tolerates a requirement with every field absent', () => {
      const absent = answerWithGaps(OPEN, {
        id: undefined,
        reason: undefined,
        admits: undefined,
        excludesAuthors: undefined,
        detail: undefined,
        satisfied: undefined,
        satisfiedBy: undefined,
      });
      const [line] = approvalLines(request([absent]))!;
      expect(line).toEqual({
        id: 'requirement-0',
        reason: 'An approval is required',
        admits: '',
        excludesAuthors: false,
        detail: [],
        satisfied: false,
        satisfiedBy: null,
      });
    });

    it("reads qits-release's detail, a list of paths, one line each (qits-3755)", () => {
      const config = manualReview({
        id: 'config-directory',
        reason: 'changes .config/qits/, which decides how the repository releases',
        detail: ['.config/qits/release-steps.yml', '.config/qits/release.yml'],
      });
      const [paths, none] = approvalLines(request([config, OPEN]), NOW)!;
      expect(paths.detail).toEqual(['.config/qits/release-steps.yml', '.config/qits/release.yml']);
      expect(paths.satisfiedBy).toBeNull();
      expect(none.detail).toEqual([]);
    });

    it('trims each line of the detail and drops the blank ones', () => {
      const lines = (requirement: ApprovalRequirement) =>
        approvalLines(request([requirement]))![0].detail;
      expect(lines({ ...OPEN, detail: [' a.yml ', '', '   ', 'b.yml'] })).toEqual([
        'a.yml',
        'b.yml',
      ]);
      expect(lines(answerWithGaps(OPEN, { detail: undefined }))).toEqual([]);
    });

    it('lists three roles with commas and "or"', () => {
      const [line] = approvalLines(
        request([{ ...OPEN, admits: ['person', 'agent', 'agent@shop'], excludesAuthors: true }]),
      )!;
      expect(line.admits).toBe(
        'a person, an admin agent, an agent of this project or an agent of shop',
      );
      expect(line.excludesAuthors).toBe(true);
    });
  });

  describe('approvalOffer', () => {
    const BOTH = { approve: true, decline: true, note: null };

    it('offers both as before without requirements or without an eligibility answer', () => {
      expect(approvalOffer(request(), loaded([]))).toEqual(BOTH);
      expect(approvalOffer(request([]), loaded([]))).toEqual(BOTH);
      expect(approvalOffer(request([OPEN]), undefined)).toEqual(BOTH);
      expect(approvalOffer(request([OPEN]), { status: 'error' })).toEqual(BOTH);
    });

    it('offers neither while the eligibility read is on its way', () => {
      expect(approvalOffer(request([OPEN]), { status: 'loading' })).toEqual({
        approve: false,
        decline: false,
        note: null,
      });
    });

    it('offers Approve only for an open requirement the viewer may satisfy', () => {
      expect(approvalOffer(request([OPEN, SATISFIED]), loaded(['manual-review']))).toEqual(BOTH);
      expect(
        approvalOffer(request([OPEN, SATISFIED]), loaded(['automation:screenshot-baselines'])),
      ).toEqual({ approve: false, decline: true, note: null });
    });

    it('offers neither, saying why, when the viewer may satisfy none', () => {
      const offer = approvalOffer(request([OPEN]), loaded([]));
      expect(offer.approve).toBe(false);
      expect(offer.decline).toBe(false);
      expect(offer.note).toContain('none of the roles');
      const unnamed = answerWithGaps(loaded([]).value, { eligibleRequirementIds: undefined });
      expect(approvalOffer(request([OPEN]), { status: 'loaded', value: unnamed }).decline).toBe(
        false,
      );
      expect(approvalOffer(request([OPEN]), loaded(['another-fold-requirement'])).decline).toBe(
        false,
      );
    });

    describe('with review threads (qits-3668)', () => {
      const THREADS = manualReview({
        id: 'threads-resolved',
        reason: '1 unresolved review thread',
        admits: ['person', 'desk'],
        detail: ['thread 1: Why?'],
      });
      const RESOLVED = { ...THREADS, detail: [], satisfied: true };
      const ALL = loaded(['manual-review', 'threads-resolved']);
      const RESOLVE = expect.stringContaining('Resolve the review threads first');

      it('never offers Approve while one is unresolved; Decline follows the others', () => {
        expect(approvalOffer(request([OPEN, THREADS]), ALL)).toEqual({
          approve: false,
          decline: true,
          note: RESOLVE,
        });
        const none = approvalOffer(request([OPEN, THREADS]), loaded(['threads-resolved']));
        expect(none).toEqual({ approve: false, decline: false, note: RESOLVE });
        expect(none.note).toContain('none of the roles');
      });

      it('offers neither when the threads are the only requirement', () => {
        for (const read of [ALL, undefined, { status: 'error' }, { status: 'loading' }] as const) {
          expect(approvalOffer(request([THREADS]), read)).toEqual({
            approve: false,
            decline: false,
            note: RESOLVE,
          });
        }
        expect(approvalOffer(request([RESOLVED]), ALL)).toEqual({
          approve: false,
          decline: false,
          note: null,
        });
      });

      it('holds while the eligibility read is on its way, and when it failed', () => {
        expect(approvalOffer(request([OPEN, THREADS]), { status: 'error' })).toEqual({
          approve: false,
          decline: true,
          note: RESOLVE,
        });
        expect(approvalOffer(request([OPEN, THREADS]), { status: 'loading' })).toEqual({
          approve: false,
          decline: false,
          note: RESOLVE,
        });
      });

      it('counts for nothing once every thread is resolved', () => {
        expect(approvalOffer(request([OPEN, RESOLVED]), ALL)).toEqual(BOTH);
        expect(approvalOffer(request([SATISFIED, RESOLVED]), ALL).decline).toBe(false);
      });
    });
  });

  describe('activeApprovalKind', () => {
    it('reads approvedKind directly when present', () => {
      expect(activeApprovalKind(releaseRequest({ approvedKind: 'SHA' }))).toBe('SHA');
      expect(activeApprovalKind(releaseRequest({ approvedKind: 'REQUEST' }))).toBe('REQUEST');
      expect(activeApprovalKind(releaseRequest({ approvedKind: null }))).toBeNull();
    });

    it('falls back to approvalState and satisfiedBy.kind on an older answer missing approvedKind', () => {
      const olderSha = answerWithGaps(
        releaseRequest({ approvalState: 'APPROVED', approvalRequirements: [SATISFIED] }),
        { approvedKind: undefined },
      );
      expect(activeApprovalKind(olderSha)).toBe('SHA');

      const olderRequest = answerWithGaps(
        releaseRequest({
          approvalState: 'APPROVED',
          approvalRequirements: [{ ...SATISFIED, satisfiedBy: { ...APPROVED, kind: 'REQUEST' } }],
        }),
        { approvedKind: undefined },
      );
      expect(activeApprovalKind(olderRequest)).toBe('REQUEST');
    });
  });

  describe('approvalActionsState', () => {
    const THREADS = manualReview({
      id: 'threads-resolved',
      reason: '1 unresolved review thread',
      admits: ['person', 'desk'],
      detail: ['thread 1: Why?'],
      satisfied: false,
    });

    it('hides controls on closed, released, or tagged requests', () => {
      for (const state of ['RELEASED', 'FINALIZED', 'WITHDRAWN', 'OBSOLETE'] as const) {
        expect(
          approvalActionsState(releaseRequest({ state }), loaded(['manual-review'])).visible,
        ).toBe(false);
      }
      expect(
        approvalActionsState(
          releaseRequest({ state: 'FAILED', version: '2026.1231.100000' }),
          loaded([]),
        ).visible,
      ).toBe(false);
    });

    it('hides controls while eligibility is unread or loading', () => {
      expect(approvalActionsState(request([OPEN]), undefined).visible).toBe(false);
      expect(approvalActionsState(request([OPEN]), { status: 'loading' }).visible).toBe(false);
    });

    it('shows both buttons on open requests without requirements when viewer holds an approval role', () => {
      const folded = releaseRequest({
        state: 'FOLDED',
        approvedKind: null,
        approvalRequirements: [],
      });
      expect(approvalActionsState(folded, loaded([], ['person']))).toEqual({
        visible: true,
        activeKind: null,
        showFold: true,
        showRequest: true,
        approveDisabledReason: null,
      });
      expect(approvalActionsState(folded, loaded([], [])).visible).toBe(false);
    });

    it('checks eligibleRequirementIds when non-thread requirements exist, and falls back on error', () => {
      expect(approvalActionsState(request([OPEN]), loaded(['manual-review'])).visible).toBe(true);
      expect(approvalActionsState(request([OPEN]), loaded([], ['agent'])).visible).toBe(false);
      expect(approvalActionsState(request([OPEN]), { status: 'error' }).visible).toBe(true);
    });

    it('hides Commit when approvedKind is REQUEST', () => {
      expect(
        approvalActionsState(
          { ...request([SATISFIED]), approvedKind: 'REQUEST' },
          loaded(['automation:screenshot-baselines']),
        ),
      ).toEqual({
        visible: true,
        activeKind: 'REQUEST',
        showFold: false,
        showRequest: true,
        approveDisabledReason: null,
      });
    });

    it('hides Request when approvedKind is SHA', () => {
      expect(
        approvalActionsState(
          { ...request([SATISFIED]), approvedKind: 'SHA' },
          loaded(['automation:screenshot-baselines']),
        ),
      ).toEqual({
        visible: true,
        activeKind: 'SHA',
        showFold: true,
        showRequest: false,
        approveDisabledReason: null,
      });
    });

    it('reports disabled reason when fold SHA is absent or threads are unresolved', () => {
      expect(
        approvalActionsState(
          releaseRequest({ state: 'QUEUED', mergedSha: null, approvalRequirements: [] }),
          loaded([], ['person']),
        ).approveDisabledReason,
      ).toBe(NO_FOLD_NOTE);

      expect(
        approvalActionsState(request([OPEN, THREADS]), loaded(['manual-review']))
          .approveDisabledReason,
      ).toBe(THREADS_NOTE);
    });
  });
});
