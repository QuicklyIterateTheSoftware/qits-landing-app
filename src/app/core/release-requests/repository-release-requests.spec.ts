import { repositoryHistory } from '../../../testing/release-request';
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
});
