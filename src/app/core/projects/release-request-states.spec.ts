import { globSync, readFileSync } from 'node:fs';
import {
  isDecidableState,
  isEndedState,
  isOpenRequest,
  isReleasedState,
  isRerunnableState,
  isStoppedState,
  isUnfinishedState,
  RELEASE_REQUEST_STATES,
  requestStateLabel,
  requestTone,
} from './release-request-states';

const STATES = Object.keys(RELEASE_REQUEST_STATES);
const NEWER = 'RECONCILING';

/** The state of every release request in `value`, by the fields only a request has. */
function statesIn(value: unknown): string[] {
  if (value === null || typeof value !== 'object') return [];
  const nested = Object.values(value).flatMap(statesIn);
  return 'backingBranch' in value && 'state' in value ? [String(value.state), ...nested] : nested;
}

describe('the states of a release request (qits-5171)', () => {
  it('holds every state qits-release recorded', () => {
    const recorded = new Set(
      globSync('node_modules/@qits/release-golden-masters/golden-masters/*/*.json').flatMap(
        (file) => statesIn(JSON.parse(readFileSync(file, 'utf8'))),
      ),
    );
    // Proves that the recordings were read.
    expect(recorded).toContain('QUEUED');
    expect([...recorded].filter((state) => !STATES.includes(state))).toEqual([]);
  });

  it('sorts them as the service does: OpenStates, released, ended', () => {
    expect(STATES.filter((state) => isOpenRequest({ state }))).toEqual([
      'QUEUED',
      'PENDING',
      'FOLDED',
      'CONFLICTED',
      'SOURCE_MISSING',
      'REJECTED',
      'READY',
      'FAILED',
    ]);
    expect(STATES.filter(isReleasedState)).toEqual(['RELEASED', 'FINALIZED']);
    expect(STATES.filter(isEndedState)).toEqual(['OBSOLETE', 'WITHDRAWN']);
    // The service's ListedOpenStates.
    expect(STATES.filter((state) => !isUnfinishedState(state))).toEqual([
      'FINALIZED',
      'OBSOLETE',
      'WITHDRAWN',
    ]);
  });

  it('takes no changes once there is a version: a FAILED request may have failed after its tag', () => {
    expect(isOpenRequest({ state: 'FAILED', version: null })).toBe(true);
    expect(isOpenRequest({ state: 'FAILED', version: '2026.101.1' })).toBe(false);
  });

  it('shows a queued request as a wait and one without its branch as stopped', () => {
    expect([requestTone('QUEUED'), isStoppedState('QUEUED')]).toEqual(['waiting', false]);
    expect([requestTone('SOURCE_MISSING'), isStoppedState('SOURCE_MISSING')]).toEqual([
      'failed',
      true,
    ]);
    expect(STATES.filter(isStoppedState)).toEqual([
      'CONFLICTED',
      'SOURCE_MISSING',
      'REJECTED',
      'FAILED',
    ]);
    expect(STATES.filter(isDecidableState)).toEqual(['PENDING', 'FOLDED']);
  });

  it('offers no rerun while no fold stands, as the service refuses it (qits-5232)', () => {
    expect(STATES.filter((state) => !isRerunnableState(state))).toEqual([
      'QUEUED',
      'CONFLICTED',
      'SOURCE_MISSING',
    ]);
    expect(isRerunnableState(NEWER)).toBe(true);
  });

  it('shows a state it does not know as work still to do, in its own words', () => {
    expect(isUnfinishedState(NEWER)).toBe(true);
    expect(requestTone(NEWER)).toBe('neutral');
    expect(requestStateLabel('SOME_NEW_STATE')).toBe('some new state');
    expect(requestStateLabel(undefined)).toBe('unknown');
    expect(isOpenRequest({ state: NEWER })).toBe(false);
  });
});
