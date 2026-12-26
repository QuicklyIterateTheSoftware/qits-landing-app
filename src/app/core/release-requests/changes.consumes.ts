import type {
  GetReleaseRequestChangeDiffResponses,
  ListReleaseRequestChangesResponses,
  ListReleaseRequestDependencyChangesResponses,
  GetReleaseRequestSubmoduleChangesResponses,
  GetReleaseRequestContractChangesResponses,
} from '../../api/release';
import type { Consumed } from '@qits/angular';

/**
 * What the app reads from qits-release's answers about changed files: a release request's fold, a
 * submodule pin it moves (a single commit's are the githost's, `core/code/history.consumes.ts`,
 * qits-3387). `changes.operations.ts` declares these lists as its
 * operations' `consumes`, and their pact spec binds exactly them.
 */

/**
 * A changed file, as every file list reads it. `oldSha` and `newSha` are its blobs before and
 * after (null on the side an added or deleted file lacks): an image shows only the sides it has.
 */
const FILE = ['path', 'oldPath', 'changeType', 'oldSha', 'newSha'] as const;

/** A changed file that may be a submodule pin. */
const FILE_WITH_PIN = [
  ...FILE,
  'submodule.name',
  'submodule.oldSha',
  'submodule.newSha',
  'submodule.detail',
] as const;

const files = <const T extends readonly string[]>(paths: T) =>
  paths.map((path) => `files[].${path}`) as { [K in keyof T]: `files[].${T[K] & string}` };

/**
 * The files a request's fold changes, one page of them (`truncated`: more follow, `total` counts
 * all), against `base`: main as the fold took it, or the empty tree when no release came before an
 * old request. `baseTag` is the version of the release that commit is, null when it is none. A
 * changed image is read at `base` and at `mergedSha`.
 */
export const LIST_RELEASE_REQUEST_CHANGES = [
  'mergedSha',
  'base',
  'baseTag',
  ...files(FILE_WITH_PIN),
  'truncated',
  'total',
  'detail',
] as const;

/**
 * What the dependency bumps in a request's fold moved (qits-2913): per moved pin its manifest (the
 * Changes tab shows them when that file is chosen), name, the two versions and the upstream
 * repository (null for an external dependency), and the versions of the upstream releases in
 * between, as plain strings. `detail` says why the list is empty.
 */
export const LIST_RELEASE_REQUEST_DEPENDENCY_CHANGES = [
  'mergedSha',
  'dependencies[].manifestPath',
  'dependencies[].name',
  'dependencies[].from',
  'dependencies[].to',
  'dependencies[].upstreamRepository',
  'dependencies[].versions',
  'detail',
] as const;

/** One file's patch: the fold's or a submodule's. */
export const GET_FILE_DIFF = ['path', 'changeType', 'diff'] as const;

/**
 * A submodule pin the fold moves: the sibling's commits and changed files between the pins. A
 * changed image inside it is read from the sibling (`repositoryName`, a repository of the request's
 * project; null when the path names none, and then no image is read) at the two pins.
 */
export const GET_SUBMODULE_CHANGES = [
  'repositoryName',
  'oldSha',
  'newSha',
  'commits[].hash',
  'commits[].shortHash',
  'commits[].author',
  'commits[].date',
  'commits[].message',
  ...files(FILE),
  'truncated',
  'detail',
] as const;

const stateNames = <const P extends string>(path: P) =>
  [`${path}.added`, `${path}.removed`, `${path}.addedTotal`, `${path}.removedTotal`] as const;

/**
 * What the fold changes of the contracts its repository commits (qits-5227): the pacts it writes as
 * consumer, and the provider states its golden masters declare (`providerStates`; those of a pact
 * are the ones that pact relies on). Of the names and of `leftOut` the answer may hold fewer than
 * the totals say.
 */
export const GET_CONTRACT_CHANGES = [
  'state',
  'mergedSha',
  'base',
  'baseTag',
  'pacts[].change',
  'pacts[].consumer',
  'pacts[].provider',
  'pacts[].path',
  'pacts[].interactionsBefore',
  'pacts[].interactionsAfter',
  'pacts[].interactionsAdded',
  'pacts[].interactionsRemoved',
  'pacts[].interactionsChanged',
  ...stateNames('pacts[].providerStates'),
  ...stateNames('providerStates'),
  'leftOut[].path',
  'leftOut[].reason',
  'leftOutTotal',
] as const;

/** The fold's changes. */
export type ReleaseChanges = Consumed<
  ListReleaseRequestChangesResponses[200],
  typeof LIST_RELEASE_REQUEST_CHANGES
>;

/** What the fold's dependency bumps moved. */
export type ReleaseDependencyChanges = Consumed<
  ListReleaseRequestDependencyChangesResponses[200],
  typeof LIST_RELEASE_REQUEST_DEPENDENCY_CHANGES
>;

/** One changed file, possibly a submodule pin. */
export type ChangedFile = NonNullable<ReleaseChanges['files']>[number];

/** A file's patch. */
export type FileDiff = Consumed<GetReleaseRequestChangeDiffResponses[200], typeof GET_FILE_DIFF>;

/** A submodule pin move, expanded. */
export type SubmoduleChanges = Consumed<
  GetReleaseRequestSubmoduleChangesResponses[200],
  typeof GET_SUBMODULE_CHANGES
>;

/** What the fold changes of the repository's contracts. */
export type ContractChanges = Consumed<
  GetReleaseRequestContractChangesResponses[200],
  typeof GET_CONTRACT_CHANGES
>;

/** One pact the fold adds, removes or changes. */
export type PactChange = ContractChanges['pacts'][number];
