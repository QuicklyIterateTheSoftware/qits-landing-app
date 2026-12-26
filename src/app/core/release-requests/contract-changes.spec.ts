import type { ReleaseRequestContractChangesDto } from '../../api/release';
import { releaseGoldenMasters } from '../../../testing/golden-masters';
import { contractsText, interactionsText, leftOutReason, pactsInOrder } from './contract-changes';

const answer = (
  state: string,
  over: Partial<ReleaseRequestContractChangesDto> = {},
): ReleaseRequestContractChangesDto => ({
  ...releaseGoldenMasters.body<ReleaseRequestContractChangesDto>(
    state,
    'getReleaseRequestContractChanges',
  ),
  ...over,
});
const CHANGED = 'a release request that changes the contracts of its repository';
const IN_PART = 'a release request whose contract changes are compared in part';

describe('contract changes', () => {
  it('orders the pacts, what is gone first, with their interactions before and now', () => {
    const pacts = pactsInOrder(answer(CHANGED).pacts);
    expect(pacts.map((pact) => [pact.provider, interactionsText(pact)])).toEqual([
      ['mail-service', '1 interaction before, none now'],
      ['bookings-service', '3 interactions before, 3 now: 1 removed, 1 changed, 1 new'],
      ['calendar-service', '2 interactions, none before'],
    ]);
  });

  it('says every state in words', () => {
    expect(contractsText(answer(CHANGED))).toBe(
      '1 pact removed, 1 changed, 1 new; 1 provider state removed, 1 new.',
    );
    expect(contractsText(answer(IN_PART))).toBe('At least 1 pact changed.');
    expect(contractsText(answer(IN_PART, { pacts: [] }))).toBe(
      'No change was found in what could be compared, but not everything could be.',
    );
    const said = (state: ReleaseRequestContractChangesDto['state']) =>
      contractsText(answer(IN_PART, { state }));
    expect(said('NO_CONTRACTS')).toBe(
      'This repository commits no contracts: no pact and no provider state.',
    );
    expect(said('NOTHING_CHANGED')).toBe('No pact and no provider state changed.');
    expect(said('NOT_FOLDED')).toContain('before the request is folded');
    expect(said('COMMIT_GONE')).toContain('is no longer there');
  });

  it('names a reason in words, and one it does not know as the service does', () => {
    expect(answer(IN_PART).leftOut.map(leftOutReason)).toEqual(['it is not valid JSON']);
    expect(leftOutReason({ path: null, reason: 'NEW_REASON' as 'TIME' })).toBe('NEW_REASON');
  });
});
