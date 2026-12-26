import { plural } from '$core/artifacts/artifact-listings';
import type { ContractChanges, PactChange } from './changes.consumes';

/** The rules of the contracts a release request changes (qits-5227), over what qits-release answers. */

type Change = PactChange['change'];

/** The changes in the order shown: what is gone first. */
const CHANGES: readonly Change[] = ['REMOVED', 'CHANGED', 'ADDED'];

/** The pacts, the removed ones first, then by path. */
export const pactsInOrder = (pacts: readonly PactChange[]): readonly PactChange[] =>
  CHANGES.flatMap((change) => pacts.filter((pact) => pact.change === change));

/** The interactions of a pact before and after, and what became of them. */
export function interactionsText(pact: PactChange): string {
  const { interactionsBefore: before, interactionsAfter: after } = pact;
  switch (pact.change) {
    case 'ADDED':
      return `${plural(after, 'interaction')}, none before`;
    case 'REMOVED':
      return `${plural(before, 'interaction')} before, none now`;
  }
  const parts = [
    [pact.interactionsRemoved, 'removed'],
    [pact.interactionsChanged, 'changed'],
    [pact.interactionsAdded, 'new'],
  ].flatMap(([count, word]) => (count ? [`${count} ${word}`] : []));
  return `${plural(before, 'interaction')} before, ${after} now: ${parts.join(', ')}`;
}

/** How many of `noun` became what: `1 pact removed, 2 new`; `''` for none. */
export function countsText(noun: string, counts: readonly (readonly [number, string])[]): string {
  const [first, ...rest] = counts.filter(([n]) => n);
  return first
    ? [`${plural(first[0], noun)} ${first[1]}`, ...rest.map(([n, word]) => `${n} ${word}`)].join(
        ', ',
      )
    : '';
}

/** What changed in all: `1 pact removed, 2 new; 1 provider state removed`; `''` for nothing. */
export function contractCounts({ pacts, providerStates }: ContractChanges): string {
  const count = (change: Change) => pacts.filter((pact) => pact.change === change).length;
  return [
    countsText('pact', [
      [count('REMOVED'), 'removed'],
      [count('CHANGED'), 'changed'],
      [count('ADDED'), 'new'],
    ]),
    countsText('provider state', [
      [providerStates.removedTotal, 'removed'],
      [providerStates.addedTotal, 'new'],
    ]),
  ]
    .filter(Boolean)
    .join('; ');
}

/** What is known of the contracts, as a sentence. */
export function contractsText(answer: ContractChanges): string {
  const counts = contractCounts(answer);
  switch (answer.state) {
    case 'NOT_FOLDED':
      return 'Nothing is known of the contracts before the request is folded.';
    case 'COMMIT_GONE':
      return 'The contracts cannot be compared: the commit of this request, or the one it is compared with, is no longer there.';
    case 'NO_CONTRACTS':
      return 'This repository commits no contracts: no pact and no provider state.';
    case 'NOTHING_CHANGED':
      return 'No pact and no provider state changed.';
    case 'INCOMPLETE':
      return counts
        ? `At least ${counts}.`
        : 'No change was found in what could be compared, but not everything could be.';
  }
  return `${counts}.`;
}

type LeftOut = ContractChanges['leftOut'][number];

const REASONS: Readonly<Record<LeftOut['reason'], string>> = {
  TOO_LARGE: 'it is too large to read',
  NOT_JSON: 'it is not valid JSON',
  NOT_A_CONTRACT: 'it reads neither as a pact nor as a list of provider states',
  TOO_MANY_FILES: 'too many pacts changed to compare them all',
  TIME: 'there was no time left to compare it',
  TOO_MANY_STATES: 'it has more provider states than are named here',
  CHANGES_CUT: 'the list of changed files is too long, so pacts may be missing here',
};

/** Why a file was left out; a reason this app does not know yet stays the service's word. */
export const leftOutReason = ({ reason }: LeftOut): string => REASONS[reason] ?? reason;
