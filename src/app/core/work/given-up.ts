import type { EntityDetail } from './work-detail.consumes';

/** One given-up branch of a work item (qits-5025), as the item's own read carries it. */
export type GivenUpBranch = NonNullable<EntityDetail['givenUpBranches']>[number];

/**
 * A word as a shell takes it: as it is, or in single quotes when it holds more than a plain name.
 * git allows `;`, `$` or `(` in a branch name, and these commands are made to be pasted.
 */
const shellWord = (word: string): string =>
  /^[\w./:@+-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;

/**
 * The two commands that take a given-up branch back, in a clone of its repository: its last commit
 * from the ref the git host keeps, pushed as the branch again. The same as qits-projects' comment on
 * the item's thread names.
 */
export function takeBackCommands(given: Pick<GivenUpBranch, 'branch' | 'keptRef'>): string {
  return [
    `git fetch origin ${shellWord(given.keptRef)}`,
    `git push origin ${shellWord(`FETCH_HEAD:refs/heads/${given.branch}`)}`,
  ].join('\n');
}
