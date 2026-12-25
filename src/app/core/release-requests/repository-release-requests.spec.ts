import type { ReleaseRequestState } from '../../api/release';
import { repositoryHistory } from '../../../testing/release-request';
import { RELEASE_REQUEST_STATES } from '$core/projects/release-request-states';
import { filterRequests, requestFilterOf, stateQueryOf } from './repository-release-requests';

describe('repository release request filters', () => {
  it('reads ?state=, all by default', () => {
    expect(requestFilterOf(null)).toBe('all');
    expect(requestFilterOf('nonsense')).toBe('all');
    expect(requestFilterOf('closed')).toBe('closed');
  });

  it('asks the door for the open ones by default, else the whole history', () => {
    expect(stateQueryOf('open')).toBeUndefined();
    expect(stateQueryOf('all')).toBe('all');
    expect(stateQueryOf('released')).toBe('all');
    expect(stateQueryOf('closed')).toBe('all');
  });

  it('narrows the history in its order', () => {
    // rr-3 withdrawn, rr-2 released, rr-1 finalized.
    const ids = (filter: Parameters<typeof filterRequests>[1]) =>
      filterRequests(repositoryHistory(), filter).map((request) => request.qualifiedId);
    expect(ids('all')).toEqual(['csa-rr-3', 'csa-rr-2', 'csa-rr-1']);
    expect(ids('released')).toEqual(['csa-rr-2', 'csa-rr-1']);
    expect(ids('closed')).toEqual(['csa-rr-3']);
    expect(ids('open')).toEqual([]);
  });

  it('keeps every state in a filter besides all, a rejected one as open and as rejected', () => {
    const [request] = repositoryHistory();
    const all = [...Object.keys(RELEASE_REQUEST_STATES), 'RECONCILING'].map((state) => ({
      ...request,
      state: state as ReleaseRequestState,
    }));
    const states = (filter: Parameters<typeof filterRequests>[1]) =>
      filterRequests(all, filter).map(({ state }) => state);
    expect(states('open')).toEqual([
      'QUEUED',
      'PENDING',
      'FOLDED',
      'CONFLICTED',
      'SOURCE_MISSING',
      'REJECTED',
      'READY',
      'FAILED',
      'RECONCILING',
    ]);
    expect(states('released')).toEqual(['RELEASED', 'FINALIZED']);
    expect(states('closed')).toEqual(['REJECTED', 'OBSOLETE', 'WITHDRAWN']);
  });
});
