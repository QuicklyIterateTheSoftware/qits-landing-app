import type { ReleaseRequestState } from '../../api/release';
import { releaseGoldenMasters } from '../../../testing/golden-masters';
import { recordedRequest, releaseRequest } from '../../../testing/release-request';
import type { ReleaseRequest } from './release-request.consumes';
import {
  departureLine,
  departureReason,
  goneUpstreams,
  holdingUpstreams,
} from './upstream-departures';

// Pure rules, so requests changed by hand from recorded ones, typed as the contract has them.

/** The recorded request PENDING on its upstream-in-flight gate, held by csl-rr-1. */
const waiting = (): ReleaseRequest =>
  recordedRequest('a release request waiting for an upstream request');

/** The recorded answer to overriding csl-rr-1: the gate PASSED, naming it ("Overridden: …"). */
const overridden = (): ReleaseRequest =>
  releaseGoldenMasters.body<{ request: ReleaseRequest }>(
    'a release request held by an upstream request',
    'overrideReleaseRequestUpstream',
  ).request;

/** `request` with its upstream-in-flight gate changed by `gate`. */
const withGate = (
  request: ReleaseRequest,
  gate: Partial<ReleaseRequest['qualityGates'][number]>,
): ReleaseRequest => ({
  ...request,
  qualityGates: request.qualityGates.map((entry) =>
    entry.kind === 'upstream-in-flight' ? { ...entry, ...gate } : entry,
  ),
});

/** The recorded waiting request held by `checks`. */
const heldBy = (...checks: string[]) => withGate(waiting(), { state: 'PENDING', checks });

/** The recorded green build's verdict, in `state`. */
const verdict = (state: string): NonNullable<ReleaseRequest['buildVerdict']> => ({
  ...releaseRequest().buildVerdict!,
  state,
});

/** Held by no upstream: the gate PASSED without checks, no build at the fold. */
const unheld = () => withGate(waiting(), { state: 'PASSED', checks: [], detail: null });

describe('holdingUpstreams', () => {
  it('names the checks of the PENDING upstream-in-flight gate', () => {
    expect(holdingUpstreams(waiting())).toEqual(['csl-rr-1']);
    expect(holdingUpstreams(heldBy('csl-rr-1', 'csd-rr-4'))).toEqual(['csl-rr-1', 'csd-rr-4']);
  });

  it('names none once the gate PASSED, overridden or not', () => {
    expect(holdingUpstreams(overridden())).toEqual([]);
    expect(holdingUpstreams(unheld())).toEqual([]);
  });

  it('names none for a request without the gate', () => {
    expect(holdingUpstreams(releaseRequest({ qualityGates: [] }))).toEqual([]);
  });
});

describe('goneUpstreams', () => {
  it('names an upstream that held before and holds no longer', () => {
    expect(goneUpstreams(['csl-rr-1', 'csd-rr-4'], heldBy('csd-rr-4'))).toEqual(['csl-rr-1']);
    expect(goneUpstreams(['csl-rr-1'], unheld())).toEqual(['csl-rr-1']);
  });

  it('names none while every one still holds', () => {
    expect(goneUpstreams(['csl-rr-1'], waiting())).toEqual([]);
    expect(goneUpstreams([], heldBy('csl-rr-1'))).toEqual([]);
  });

  it('leaves out one the PASSED gate names: it says who overrode it already', () => {
    expect(goneUpstreams(['csl-rr-1'], overridden())).toEqual([]);
    expect(
      goneUpstreams(
        ['csl-rr-1', 'csd-rr-4'],
        withGate(overridden(), { checks: ['csl-rr-1'], state: 'PASSED' }),
      ),
    ).toEqual(['csd-rr-4']);
  });

  it('names none once the request’s own build started', () => {
    const building = {
      ...unheld(),
      buildVerdict: verdict('RUNNING'),
    };
    expect(goneUpstreams(['csl-rr-1'], building)).toEqual([]);
  });

  it('still names one while the request’s build waits (a WAITING verdict has not started)', () => {
    const waiting = { ...unheld(), buildVerdict: verdict('WAITING') };
    expect(goneUpstreams(['csl-rr-1'], waiting)).toEqual(['csl-rr-1']);
  });

  it('names none when the answer reports no upstream-in-flight gate', () => {
    expect(goneUpstreams(['csl-rr-1'], releaseRequest({ qualityGates: [] }))).toEqual([]);
  });
});

describe('departureReason', () => {
  const upstream = (state: ReleaseRequestState, build: string | null = null) => ({
    ...releaseRequest(),
    state,
    buildVerdict: build === null ? null : verdict(build),
  });

  it('says it was overridden here, whatever the upstream is', () => {
    expect(departureReason(undefined, true)).toBe('was overridden');
    expect(departureReason(upstream('RELEASED'), true)).toBe('was overridden');
  });

  it.each([
    ['RELEASED', null, 'was released'],
    ['FINALIZED', 'GREEN', 'was released'],
    ['FOLDED', null, 'folded again; its build has not started'],
    ['FOLDED', 'GREEN', 'folded again; its build has not started'],
    ['FOLDED', 'RUNNING', 'was overridden'],
    ['READY', 'GREEN', 'was overridden'],
    ['REJECTED', 'RED', 'was rejected'],
    ['CONFLICTED', null, 'was conflicted'],
    ['FAILED', 'GREEN', 'was failed'],
    ['WITHDRAWN', null, 'was withdrawn'],
    ['OBSOLETE', null, 'was obsolete'],
  ] as const)('words an upstream %s (build %s): %s', (state, build, reason) => {
    expect(departureReason(upstream(state, build), false)).toBe(reason);
  });

  it('gives no reason when the upstream could not be read', () => {
    expect(departureReason(undefined, false)).toBeNull();
  });
});

describe('departureLine', () => {
  it('says the upstream and why', () => {
    expect(departureLine('csl-rr-1', 'was released')).toBe(
      'csl-rr-1 no longer holds this request: it was released.',
    );
  });

  it('says the upstream alone without a reason', () => {
    expect(departureLine('csl-rr-1', null)).toBe('csl-rr-1 no longer holds this request.');
  });
});
