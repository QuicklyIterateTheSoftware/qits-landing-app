import type { ReleaseRequestDto } from '../../api/release';
import type { ReleaseTone } from './release-requests';

/** What the app decides by a release request's state. */
interface StateFacts {
  /**
   * How far the request is: `open` takes changes to its sources, `released` has its tag and still
   * has to publish, deploy and reach `main`, `finalized` is through, `ended` will never release.
   */
  readonly phase: 'open' | 'released' | 'finalized' | 'ended';
  /** The colour of its chip. */
  readonly tone: ReleaseTone;
  /** It moves again only when somebody acts: a push, a rerun, a decision. */
  readonly stopped: boolean;
  /** Its fold is the one a person approves or declines. */
  readonly decidable: boolean;
  /**
   * A phase of it may be run again. Not while no fold of it stands (its sources do not fold, or it
   * is queued): qits-release answers a rerun with a 409 then (qits-5232).
   */
  readonly rerunnable: boolean;
}

/**
 * Every state of a release request, as qits-release has them (`AllStates` in its
 * `internal/requests/requests.go`; `open` is its `OpenStates`), and what the app decides by each
 * (qits-5171). The only list of them: every other rule asks the functions below, so a new state is
 * one entry here, which does not compile until each fact is given.
 *
 * The contract still types `state` as a string. Once it is an enum, `satisfies` fails the build for
 * each state missing here; until then `release-request-states.spec.ts` fails on a recorded one.
 */
export const RELEASE_REQUEST_STATES = {
  /** Waits behind a frozen request and folds nothing. */
  QUEUED: { phase: 'open', tone: 'waiting', stopped: false, decidable: false, rerunnable: false },
  PENDING: { phase: 'open', tone: 'waiting', stopped: false, decidable: true, rerunnable: true },
  FOLDED: { phase: 'open', tone: 'waiting', stopped: false, decidable: true, rerunnable: true },
  CONFLICTED: { phase: 'open', tone: 'failed', stopped: true, decidable: false, rerunnable: false },
  /** A source branch is not on the git host; a push of it folds again. */
  SOURCE_MISSING: {
    phase: 'open',
    tone: 'failed',
    stopped: true,
    decidable: false,
    rerunnable: false,
  },
  REJECTED: { phase: 'open', tone: 'failed', stopped: true, decidable: false, rerunnable: true },
  READY: { phase: 'open', tone: 'ok', stopped: false, decidable: false, rerunnable: true },
  FAILED: { phase: 'open', tone: 'failed', stopped: true, decidable: false, rerunnable: true },
  RELEASED: { phase: 'released', tone: 'ok', stopped: false, decidable: false, rerunnable: true },
  FINALIZED: { phase: 'finalized', tone: 'ok', stopped: false, decidable: false, rerunnable: true },
  OBSOLETE: { phase: 'ended', tone: 'neutral', stopped: false, decidable: false, rerunnable: true },
  WITHDRAWN: {
    phase: 'ended',
    tone: 'neutral',
    stopped: false,
    decidable: false,
    rerunnable: true,
  },
} as const satisfies Record<ReleaseRequestDto['state'], StateFacts>;

/** A state as an answer gives it: a newer service may send one the app does not know. */
type State = string | null | undefined;

const factsOf = (state: State): StateFacts | undefined =>
  (RELEASE_REQUEST_STATES as Readonly<Record<string, StateFacts>>)[state ?? ''];

/** A state in words, `source missing`; an unknown one too. `unknown` when there is none. */
export function requestStateLabel(state: State): string {
  return (state || 'unknown').toLowerCase().replaceAll('_', ' ');
}

/** A request's state as a tone: on its way or done, waiting, or stuck; neutral when not known. */
export function requestTone(state: State): ReleaseTone {
  return factsOf(state)?.tone ?? 'neutral';
}

/** The tag has been cut: RELEASED or FINALIZED. */
export function isReleasedState(state: State): boolean {
  const phase = factsOf(state)?.phase;
  return phase === 'released' || phase === 'finalized';
}

/** The request will never release: OBSOLETE or WITHDRAWN. */
export function isEndedState(state: State): boolean {
  return factsOf(state)?.phase === 'ended';
}

/** The request is work still to do: anything but finalized or ended, so an unknown state too. */
export function isUnfinishedState(state: State): boolean {
  return factsOf(state)?.phase !== 'finalized' && !isEndedState(state);
}

/** Nothing moves the request until somebody acts: a push, a rerun, a decision. */
export function isStoppedState(state: State): boolean {
  return factsOf(state)?.stopped ?? false;
}

/** The request's fold is one a person approves or declines: PENDING or FOLDED. */
export function isDecidableState(state: State): boolean {
  return factsOf(state)?.decidable ?? false;
}

/**
 * qits-release may run a phase of the request again; it decides by the phase. A state the app does
 * not know is asked for, and the refusal shown.
 */
export function isRerunnableState(state: State): boolean {
  return factsOf(state)?.rerunnable ?? true;
}

/**
 * The request takes changes: its sources, its comments, its deploy hold. The service's `isOpen`: an
 * open state without a version (a FAILED request that has one failed after its tag).
 */
export function isOpenRequest(request: {
  readonly state?: string;
  readonly version?: string | null;
}): boolean {
  return factsOf(request.state)?.phase === 'open' && !request.version;
}
