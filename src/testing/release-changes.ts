import type {
  ChangedFile,
  FileDiff,
  ReleaseChanges,
  ReleaseDependencyChanges,
  SubmoduleChanges,
} from '$core/release-requests/changes.consumes';
import type { ReleaseCommits } from '$core/release-requests/release-request.consumes';
import { releaseGoldenMasters } from './golden-masters';

/**
 * What a release request's fold changes, for the unit specs, from qits-release's own recordings
 * and in the types the app reads (qits-5158). The recorded folds hold neither a moved submodule
 * pin, an image nor a `pom.xml`, so a case names those over the recorded answer.
 */

const FOLDED = 'a folded release request with two branches';
const BUMP = 'a release request carrying a dependency bump';

/** The recorded fold of a dependency bump: one file, its `package.json`, MODIFIED. */
export const recordedChanges = (): ReleaseChanges =>
  releaseGoldenMasters.body<ReleaseChanges>(BUMP, 'listReleaseRequestChanges');

/** The file `path`, changed as the recorded one (MODIFIED, a blob on both sides). */
export const changedFile = (path: string, overrides: Partial<ChangedFile> = {}): ChangedFile => ({
  ...recordedChanges().files[0],
  path,
  ...overrides,
});

const PIN_BEFORE = 'edf350dfabb86b68f03f6d9448036d47924efc0a';
const PIN_AFTER = 'cb9776855921387be1951de5bbbf0914aa54b1bf';

/** The submodule pin at `path`, moved; its submodule is named by the last segment. */
export const movedPin = (path: string): ChangedFile =>
  changedFile(path, {
    oldSha: PIN_BEFORE,
    newSha: PIN_AFTER,
    submodule: {
      name: path.slice(path.lastIndexOf('/') + 1),
      oldSha: PIN_BEFORE,
      newSha: PIN_AFTER,
      detail: null,
    },
  });

/** The recorded fold with `files` changed instead. */
export const releaseChanges = (
  files: ChangedFile[],
  overrides: Partial<ReleaseChanges> = {},
): ReleaseChanges => ({ ...recordedChanges(), files, total: files.length, ...overrides });

/** The patch of a README MODIFIED: three lines before, five after. */
export const readmeDiff = (): FileDiff => ({
  ...releaseGoldenMasters.body<FileDiff>(BUMP, 'getReleaseRequestChangeDiff'),
  path: 'README.md',
  diff: [
    'diff --git a/README.md b/README.md',
    'index dab97c3..0f79179 100644',
    '--- a/README.md',
    '+++ b/README.md',
    '@@ -1,3 +1,5 @@',
    ' # contract-suite-app',
    ' ',
    ' The contract suite: one pin per component.',
    '+',
    '+A person approves every release of the suite.',
  ].join('\n'),
});

/**
 * The recorded answer for a pin, which moved nothing, with `files` changed between its pins and
 * the recorded fold's commits.
 */
export const submoduleChanges = (
  files: ChangedFile[],
  overrides: Partial<SubmoduleChanges> = {},
): SubmoduleChanges => ({
  ...releaseGoldenMasters.body<SubmoduleChanges>(FOLDED, 'getReleaseRequestSubmoduleChanges'),
  repositoryName: 'contract-service',
  oldSha: PIN_BEFORE,
  newSha: PIN_AFTER,
  detail: null,
  commits: releaseGoldenMasters.body<ReleaseCommits>(FOLDED, 'listReleaseRequestCommits').commits,
  files,
  ...overrides,
});

/** The patch of `path`, one line, added inside a pin: the recorded answer holds no patch. */
export const addedInPinDiff = (path: string): FileDiff => ({
  ...releaseGoldenMasters.body<FileDiff>(FOLDED, 'getReleaseRequestSubmoduleChangeDiff'),
  path,
  changeType: 'ADDED',
  diff: [
    `diff --git a/${path} b/${path}`,
    'new file mode 100644',
    'index 0000000..ee9055c',
    '--- /dev/null',
    `+++ b/${path}`,
    '@@ -0,0 +1 @@',
    '+Export a quarter of invoices as CSV.',
  ].join('\n'),
});

/** The recorded dependency changes: `@qits/ui-components` in the root `package.json`. */
export const recordedDependencyChanges = (): ReleaseDependencyChanges =>
  releaseGoldenMasters.body<ReleaseDependencyChanges>(BUMP, 'listReleaseRequestDependencyChanges');
