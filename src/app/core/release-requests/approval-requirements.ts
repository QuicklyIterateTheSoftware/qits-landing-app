import type { ApprovalKind } from '../../api/release';
import { isOpenRequest } from '$core/projects/release-request-states';
import type {
  ApprovalEligibility,
  ApprovalRequirement,
  ReleaseRequest,
} from './release-request.consumes';
import { formatInstant, formatRelativeTime, shortShaOrNone } from './release-request-model';
import { THREADS_RESOLVED, unresolvedThreads } from './release-threads';

/**
 * Pure rules about a request's approval requirements (epic qits-1038): one line per requirement,
 * and which of Approve and Decline the viewer is offered. Nothing here calls a service.
 *
 * A request answered by an older qits-projects carries no `approvalRequirements`, and an older
 * qits-projects has no eligibility door: either way the page draws the approval as it did before
 * (both buttons while a person must answer), and the provider's 403 is the truth.
 *
 * One requirement is no approval (qits-3668): `threads-resolved`, which the service adds while the
 * request has review threads. It is met by resolving them, so it never counts towards Approve or
 * Decline, and while it is open an approval answers 409, so none is offered.
 */

/** The requirement an agent or a person meets by looking at the changed screenshots (qits-5227). */
export const SCREENSHOT_BASELINES = 'automation:screenshot-baselines';

/** Who satisfied a requirement: the approver, the roles they held, and when. */
export interface SatisfiedBy {
  readonly approver: string;
  /** The approver's agent id; null when no agent approved. */
  readonly agentId: string | null;
  /** The roles as a person reads them, `person, agent of qits`; empty when none were named. */
  readonly roles: string;
  /** `3h ago`; empty when the answer named no time. */
  readonly when: string;
  /** The instant to the second, for a tooltip; empty when the answer named no time. */
  readonly at: string;
  /**
   * What the approval holds for (qits-4032), as a person reads it: `this fold` (SHA) or `the whole
   * request` (REQUEST); empty when the answer names no kind (an older qits-release).
   */
  readonly kind: string;
  /**
   * The short sha of the earlier fold a whole-request approval was given at, when it was carried
   * to the request's current fold (its `mergedSha` differs from the request's); empty otherwise.
   */
  readonly carriedFrom: string;
}

/** An approval kind as a person reads it; empty for none or one this app does not know. */
export function approvalKindName(kind: string | null | undefined): string {
  if (kind === 'SHA') return 'this fold';
  if (kind === 'REQUEST') return 'the whole request';
  return '';
}

/**
 * The fold an approval was carried from: its own `mergedSha` when that differs from the request's
 * current one, else empty (given at this fold, or either sha is unknown).
 */
function carriedFrom(given: string | null | undefined, current: string | null | undefined): string {
  return given && current && given !== current ? shortShaOrNone(given) : '';
}

/** One requirement, as its line on the page draws it. */
export interface ApprovalLine {
  readonly id: string;
  readonly reason: string;
  /** Who may approve, as a person reads it: `a person, an admin agent or the delivery desk`. */
  readonly admits: string;
  readonly excludesAuthors: boolean;
  /** What the requirement is about, one entry per line (the paths it names); empty when nothing. */
  readonly detail: readonly string[];
  readonly satisfied: boolean;
  readonly satisfiedBy: SatisfiedBy | null;
}

/** A requirement that admits `person` admits an admin agent too, unnamed in `admits` (qits-5558). */
const PERSON = ['a person', 'an admin agent'];

/** One approval role (`person`, `agent`, `desk`, `agent@<slug>`, `desk@<slug>`) as a person reads it. */
export function roleName(role: string): string {
  if (role === 'person') return either(PERSON);
  if (role === 'agent') return 'an agent of this project';
  if (role === 'desk') return 'the delivery desk';
  const scoped = /^(agent|desk)@(.+)$/.exec(role);
  if (!scoped) return role;
  return scoped[1] === 'desk' ? `the delivery desk of ${scoped[2]}` : `an agent of ${scoped[2]}`;
}

/** Roles as a short list, `person, agent@qits`, for "satisfied by … (roles)". */
function rolesList(roles: readonly string[] | null | undefined): string {
  return (roles ?? []).filter((role) => !!role).join(', ');
}

/**
 * A requirement's detail as lines: qits-release (Go, qits-3381) sends what made the requirement, one
 * entry each (the changed paths it covers, or the unresolved review threads), `[]` when there is
 * nothing to name. Blank entries are dropped.
 */
export function detailLines(detail: readonly string[] | undefined): readonly string[] {
  return (detail ?? []).map((entry) => entry.trim()).filter((entry) => entry.length > 0);
}

/** `a`, `a or b`, `a, b or c`. */
function either(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`;
}

/** The reason; without `(20 of 640 changed paths listed)` where the page lists no path. */
function reasonOf({ id, reason }: ApprovalRequirement): string | undefined {
  const words = reason?.trim();
  return id === SCREENSHOT_BASELINES ? words?.replace(/ \(\d+ of \d+ [^)]*\)$/, '') : words;
}

/**
 * The request's requirements as lines, or null when its answer carries none (an older
 * qits-projects): the page then draws the approval as before. An empty list is an answer too: the
 * fold needs no approval.
 */
export function approvalLines(
  request: ReleaseRequest,
  now = Date.now(),
): readonly ApprovalLine[] | null {
  const requirements = request.approvalRequirements;
  if (!Array.isArray(requirements)) return null;
  return requirements.map((requirement, index) => {
    const by = requirement.satisfiedBy;
    const admits: readonly string[] = requirement.admits ?? [];
    const admitted = admits
      .filter((role) => !!role)
      .flatMap((role) => (role === 'person' ? PERSON : [roleName(role)]));
    return {
      id: requirement.id || `requirement-${index}`,
      reason: reasonOf(requirement) || requirement.id || 'An approval is required',
      admits: either(admitted),
      excludesAuthors: requirement.excludesAuthors === true,
      detail: detailLines(requirement.detail),
      satisfied: requirement.satisfied === true,
      satisfiedBy:
        requirement.satisfied === true && by
          ? {
              approver: by.approver?.trim() || 'someone',
              agentId: by.approverAgentId,
              roles: rolesList(by.roles),
              when: by.at ? formatRelativeTime(by.at, now) : '',
              at: by.at ? formatInstant(by.at) : '',
              kind: approvalKindName(by.kind),
              carriedFrom: carriedFrom(by.mergedSha, request.mergedSha),
            }
          : null,
    };
  });
}

/**
 * The eligibility read as the page holds it: `undefined` when it was not made (the request carries
 * no requirements), else a read that may still be on its way, may have failed, or answered.
 */
export type EligibilityRead =
  | {
      readonly status: 'loading' | 'loaded' | 'error';
      readonly value?: ApprovalEligibility;
    }
  | undefined;

/** Which decisions the viewer is offered on a request a person must answer. */
export interface ApprovalOffer {
  readonly approve: boolean;
  readonly decline: boolean;
  /**
   * Why Approve, or neither, is not offered, for the viewer to read; null when nothing holds it
   * back, or when the page draws the approval as before.
   */
  readonly note: string | null;
}

const AS_BEFORE: ApprovalOffer = { approve: true, decline: true, note: null };

/** Why Approve is held back while a review thread is unresolved (the service's 409). */
export const THREADS_NOTE =
  'Resolve the review threads first: nobody can approve while one is open.';

/** Why Approve is held back before the request has a fold commit (qits-6100). */
export const NO_FOLD_NOTE = 'Waiting for a fold commit before approving';

/** State of the top-right header dual approval toggle controls (`app-release-approval-actions`). */
export interface ApprovalActionsState {
  readonly visible: boolean;
  /** Currently active approval covering the fold (`SHA` | `REQUEST`), or `null` when unapproved. */
  readonly activeKind: ApprovalKind | null;
  /** Whether the Commit button is shown (hidden when whole-request approval is active). */
  readonly showFold: boolean;
  /** Whether the Request button is shown (hidden when fold approval is active). */
  readonly showRequest: boolean;
  /** Why approving is disabled; `null` when allowed. */
  readonly approveDisabledReason: string | null;
}

const HIDDEN_ACTIONS: ApprovalActionsState = {
  visible: false,
  activeKind: null,
  showFold: false,
  showRequest: false,
  approveDisabledReason: null,
};

/** Active approval scope covering the current fold, with fallback for an older service answer. */
export function activeApprovalKind(
  request: Pick<ReleaseRequest, 'approvedKind' | 'approvalState' | 'approvalRequirements'>,
): ApprovalKind | null {
  if (request.approvedKind === 'SHA' || request.approvedKind === 'REQUEST') {
    return request.approvedKind;
  }
  if (request.approvedKind === null) return null;
  if (request.approvalState !== 'APPROVED') return null;
  const approvals = (request.approvalRequirements ?? []).filter(
    (requirement) => requirement.id !== THREADS_RESOLVED,
  );
  if (
    approvals.length > 0 &&
    approvals.every(
      (requirement) =>
        requirement.satisfied === true && requirement.satisfiedBy?.kind === 'REQUEST',
    )
  ) {
    return 'REQUEST';
  }
  return 'SHA';
}

/**
 * Pure state of the header dual approval toggle controls (qits-6100):
 * - Visible only on open unreleased requests (`isOpenRequest`) once eligibility has resolved and
 *   admits the viewer (`eligibleRequirementIds` covers a non-thread requirement when requirements
 *   exist on a folded request, or `heldRoles.length > 0` otherwise, or fallback when eligibility
 *   failed).
 * - Hidden while eligibility is loading or on concluded/released/tagged requests.
 * - `showFold` is false while whole-request approval (`REQUEST`) is active.
 * - `showRequest` is false while fold approval (`SHA`) is active.
 * - `approveDisabledReason` disables new approvals when no fold SHA exists or review
 *   threads remain unresolved, while leaving revocation of an active approval enabled.
 */
export function approvalActionsState(
  request: ReleaseRequest,
  eligibility: EligibilityRead,
): ApprovalActionsState {
  if (!isOpenRequest(request)) return HIDDEN_ACTIONS;
  if (!eligibility || eligibility.status === 'loading') return HIDDEN_ACTIONS;

  if (eligibility.status === 'loaded' && eligibility.value) {
    const requirements = request.approvalRequirements;
    const approvals = Array.isArray(requirements)
      ? requirements.filter((requirement) => requirement.id !== THREADS_RESOLVED)
      : [];
    const eligible =
      approvals.length > 0 && !!request.mergedSha
        ? approvals.some((requirement) =>
            (eligibility.value?.eligibleRequirementIds ?? []).includes(requirement.id ?? ''),
          )
        : (eligibility.value.heldRoles ?? []).length > 0;
    if (!eligible) return HIDDEN_ACTIONS;
  }

  const activeKind = activeApprovalKind(request);
  const approveDisabledReason = !request.mergedSha
    ? NO_FOLD_NOTE
    : (unresolvedThreads(request) ?? 0) > 0
      ? THREADS_NOTE
      : null;

  return {
    visible: true,
    activeKind,
    showFold: activeKind !== 'REQUEST',
    showRequest: activeKind !== 'SHA',
    approveDisabledReason,
  };
}

/**
 * Approve only when the eligibility read names an open (unsatisfied) requirement; Decline only
 * when it names any requirement. Without requirements on the request, or without an eligibility
 * answer (the read failed, as on an older qits-projects), both are offered as before. While the
 * read is on its way, neither is.
 *
 * `threads-resolved` counts towards neither, whatever the read says of it. While it is open,
 * Approve is not offered and the note says so; Decline follows the other requirements. When it is
 * the only requirement, neither is offered.
 */
export function approvalOffer(
  request: ReleaseRequest,
  eligibility: EligibilityRead,
): ApprovalOffer {
  const requirements = request.approvalRequirements;
  if (!Array.isArray(requirements) || requirements.length === 0) return AS_BEFORE;
  const approvals = requirements.filter((requirement) => requirement.id !== THREADS_RESOLVED);
  const threadsOpen = requirements.some(
    (requirement) => requirement.id === THREADS_RESOLVED && requirement.satisfied !== true,
  );
  const offer = approvals.length
    ? offerOf(approvals, eligibility)
    : { approve: false, decline: false, note: null };
  if (!threadsOpen) return offer;
  return {
    ...offer,
    approve: false,
    note: offer.note ? `${THREADS_NOTE} ${offer.note}` : THREADS_NOTE,
  };
}

/** The offer by the requirements an approval satisfies (one at least). */
function offerOf(
  requirements: readonly ApprovalRequirement[],
  eligibility: EligibilityRead,
): ApprovalOffer {
  if (!eligibility || eligibility.status === 'error') return AS_BEFORE;
  if (eligibility.status === 'loading' || !eligibility.value) {
    return { approve: false, decline: false, note: null };
  }
  const eligible = new Set(eligibility.value.eligibleRequirementIds ?? []);
  const named = requirements.filter((requirement) => eligible.has(requirement.id ?? ''));
  const approve = named.some((requirement) => requirement.satisfied !== true);
  const decline = named.length > 0;
  return {
    approve,
    decline,
    note: decline
      ? null
      : 'You hold none of the roles these requirements admit, so you cannot decide on this fold.',
  };
}
