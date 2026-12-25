import { isReleasedState, requestStateLabel } from '$core/projects/release-request-states';
import { currentGates, isUpstreamInFlightGate } from './release-lifecycle';
import type { ReleaseRequest } from './release-request.consumes';

/**
 * Which upstream requests stopped holding a request between two of its answers (qits-5166), and
 * why, in words. Pure; the request's page keeps the names of the answer before and says each
 * departure on the upstream-in-flight step.
 *
 * The upstream-in-flight gate (epic qits-897) as qits-release answers it: while anything holds it,
 * PENDING, its checks the qualified ids of the upstream requests holding it now (one already
 * overridden is left out); when nothing holds but some were overridden, PASSED, its checks those
 * overridden ("Overridden: X (who)."); when nothing was in flight, or once the request's own build
 * started, PASSED without checks. An upstream is in flight while READY, or FOLDED with its fold's
 * build RUNNING.
 */

/** What these rules read of a request: its gates and its build verdict. */
export type DepartureRequest = Pick<ReleaseRequest, 'qualityGates' | 'pipeline' | 'buildVerdict'>;

/** What the reason is worded from: the upstream request's state and its fold's build. */
export type DepartedRequest = Pick<ReleaseRequest, 'state' | 'buildVerdict'>;

const upstreamGate = (request: DepartureRequest) =>
  currentGates(request).find(isUpstreamInFlightGate);

const checksOf = (gate: ReturnType<typeof upstreamGate>): readonly string[] =>
  (gate?.checks ?? []).filter((name) => !!name);

/**
 * The request's own build started: a verdict at its fold that is not WAITING, the rule qits-release's
 * gate applies (`upstreamGate`: a WAITING verdict is a build the gates still hold).
 */
const buildStarted = (request: DepartureRequest): boolean => {
  const state = request.buildVerdict?.state;
  return !!state && state !== 'WAITING';
};

/** The upstream requests holding `request` now: its PENDING upstream-in-flight gate's checks. */
export function holdingUpstreams(request: DepartureRequest): readonly string[] {
  const gate = upstreamGate(request);
  return gate?.state === 'PENDING' ? checksOf(gate) : [];
}

/**
 * The names of `before` (the upstreams holding the answer before, {@link holdingUpstreams}) that
 * no longer hold `after`. None once `after`'s own build started (its gate PASSED without checks and
 * a build verdict at its fold that is not WAITING: no upstream holds a build that runs), and none when `after` reports
 * no upstream-in-flight gate at all. A name among `after`'s PASSED checks is left out: the gate
 * names it already, with who overrode it.
 */
export function goneUpstreams(before: readonly string[], after: DepartureRequest): string[] {
  const gate = upstreamGate(after);
  if (!gate) return [];
  const checks = checksOf(gate);
  if (gate.state === 'PASSED' && !checks.length && buildStarted(after)) return [];
  const holding = new Set(holdingUpstreams(after));
  const named = new Set(gate.state === 'PASSED' ? checks : []);
  return before.filter((name) => !holding.has(name) && !named.has(name));
}

/**
 * Why `upstream` stopped holding, as the end of "it …": overridden on this page; released; folded
 * again with no build running, so not in flight; still in flight (READY, or FOLDED with its build
 * RUNNING), so somebody overrode it elsewhere; else its state ("was rejected", "was withdrawn").
 * Null when the upstream is not known (its read failed, or it is gone): then no reason is given.
 */
export function departureReason(
  upstream: DepartedRequest | undefined,
  overriddenHere: boolean,
): string | null {
  if (overriddenHere) return 'was overridden';
  if (!upstream) return null;
  const running = upstream.buildVerdict?.state === 'RUNNING';
  if (isReleasedState(upstream.state)) return 'was released';
  if (upstream.state === 'FOLDED' && !running) return 'folded again; its build has not started';
  if (upstream.state === 'READY' || upstream.state === 'FOLDED') return 'was overridden';
  return `was ${requestStateLabel(upstream.state)}`;
}

/** The sentence of one departure: "csl-rr-1 no longer holds this request: it was released." */
export function departureLine(upstream: string, reason: string | null): string {
  return reason
    ? `${upstream} no longer holds this request: it ${reason}.`
    : `${upstream} no longer holds this request.`;
}
