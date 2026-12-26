import { plural } from '$core/artifacts/artifact-listings';
import type { ChangedCoverage } from './test-report.consumes';

/** The rules of the changed lines no test ran (qits-5227), over what qits-release answers. */

/**
 * The files a tool writes and nobody tests by hand, as this estate's repositories name them:
 * oapi-codegen's and openapi-ts' `*.gen.*`, and sqlc's `*.sql.go` with its `db.go` and `models.go`.
 * Only the path tells: `linguist-generated` is set in two repositories and not for these Go files,
 * and the "Code generated" line stands in the file, which would be one more read for each.
 */
const GENERATED = [/\.gen\.[a-z]+$/, /\.sql\.go$/, /(^|\/)internal\/store\/(db|models)\.go$/];

/** Whether the file at `path` is written by a tool. */
export const isGenerated = (path: string): boolean => GENERATED.some((rule) => rule.test(path));

/** Some neighbouring lines, as shown (`6–8`) and as an address names them (`6-8`). */
export interface UncoveredRange {
  readonly text: string;
  readonly lines: string;
}

/** A file with changed lines no test ran. */
export interface UncoveredFile {
  readonly path: string;
  readonly count: number;
  readonly ranges: readonly UncoveredRange[];
}

/** The files a person wrote apart from the generated ones, each list with its number of lines. */
export interface UncoveredFiles {
  readonly written: readonly UncoveredFile[];
  readonly writtenLines: number;
  readonly generated: readonly UncoveredFile[];
  readonly generatedLines: number;
}

const linesOf = (files: readonly UncoveredFile[]) =>
  files.reduce((sum, { count }) => sum + count, 0);

export function uncoveredFiles(answer: Pick<ChangedCoverage, 'files'>): UncoveredFiles {
  const rows = answer.files.map(({ path, uncovered }): UncoveredFile => ({
    path,
    count: uncovered.reduce((sum, [first, last]) => sum + last - first + 1, 0),
    ranges: uncovered.map(([first, last]) =>
      first === last
        ? { text: `${first}`, lines: `${first}` }
        : { text: `${first}–${last}`, lines: `${first}-${last}` },
    ),
  }));
  const written = rows.filter(({ path }) => !isGenerated(path));
  const generated = rows.filter(({ path }) => isGenerated(path));
  return {
    written,
    writtenLines: linesOf(written),
    generated,
    generatedLines: linesOf(generated),
  };
}

type Reason = ChangedCoverage['leftOut'][number]['reason'];

const REASONS: Readonly<Record<Reason, string>> = {
  TOO_MANY_FILES: 'too many files changed to compare them all',
  TIME: 'there was no time left to compare it',
  PATCH_TOO_LARGE: 'its diff is too large',
  SUBMODULE: 'it is in a submodule, whose changes are not compared',
  CHANGES_CUT: 'the list of changed files is too long to say whether it changed',
};

/** Why a file was not compared; a reason this app does not know yet stays the service's word. */
export const notComparedReason = (reason: Reason): string => REASONS[reason] ?? reason;

/** The reasons of files that count as measured: the others were never found among the changes. */
const MEASURED: readonly Reason[] = ['TOO_MANY_FILES', 'TIME', 'PATCH_TOO_LARGE'];

/** What is known of the changed lines, in a sentence or two. */
export function changedLinesText(answer: ChangedCoverage): string {
  const { changedFiles, measuredFiles, leftOut } = answer;
  switch (answer.state) {
    case 'NO_REPORT':
      return 'Nothing is known of the changed lines before a build stores a test report.';
    case 'PRUNED':
      return 'Which changed lines no test ran is not known any more: only the figures of this report are kept.';
    case 'NO_COVERAGE':
      return 'Whether a test ran the changed lines is not known: the build measured no line.';
    case 'COMMIT_GONE':
      return 'Whether a test ran the changed lines cannot be told: the commit of the report, or the one it is compared with, is no longer there.';
  }
  const { written, writtenLines, generated } = uncoveredFiles(answer);
  if (writtenLines) {
    const atLeast = leftOut.some(({ path }) => !isGenerated(path)) ? 'At least ' : '';
    return `${atLeast}${plural(writtenLines, 'changed line')} in ${plural(written.length, 'file')} ran in no test.`;
  }
  if (!measuredFiles) {
    return changedFiles
      ? `None of the ${plural(changedFiles, 'changed file')} was measured, so nothing is known of their lines.`
      : 'No file changed.';
  }
  const compared = measuredFiles - leftOut.filter(({ reason }) => MEASURED.includes(reason)).length;
  if (compared <= 0) {
    return 'No measured file could be compared, so nothing is known of the changed lines.';
  }
  const where = [
    ...(leftOut.length ? ['in the files that could be compared'] : []),
    ...(generated.length ? ['outside generated files'] : []),
  ].join(', ');
  return `A test ran every changed line that was measured${where ? ` ${where}` : ''}.`;
}

/** How many of the changed files the figures speak of; `''` where the text above says it. */
export function measuredText({ state, changedFiles, measuredFiles }: ChangedCoverage): string {
  if (!['UNCOVERED', 'NOTHING_UNCOVERED', 'INCOMPLETE'].includes(state) || !changedFiles) return '';
  const others = changedFiles - measuredFiles;
  const measured = `${measuredFiles} of ${plural(changedFiles, 'changed file')} ${measuredFiles === 1 ? 'was' : 'were'} measured`;
  if (others <= 0) return `${measured}.`;
  const why = 'coverage names no test, no document and no file that no test loads';
  return measuredFiles
    ? `${measured}. Nothing is known of the other ${others === 1 ? 'one' : others}: ${why}.`
    : `${why[0].toUpperCase()}${why.slice(1)}.`;
}
