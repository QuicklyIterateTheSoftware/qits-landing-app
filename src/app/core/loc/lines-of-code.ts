import { isPlatformBrowser } from '@angular/common';
import { computed, inject, Injectable, PLATFORM_ID, signal } from '@angular/core';
import { qitsResource } from '@qits/angular';
import {
  repositoryKey,
  repositoryRef,
  type RepositoryRef,
} from '$core/repositories/repository-ref';
import type { LocEntry } from './loc.consumes';
import { LOC_LIST } from './loc.operations';

/** One language's lines, summed over some repositories. */
export interface LanguageLines {
  readonly language: string;
  readonly main: number;
  readonly test: number;
}

/** A sum of lines over some repositories. */
export interface LineTotals {
  readonly main: number;
  readonly test: number;
  /** Some of the repositories were never counted (`PENDING`): they are left out of the sums. */
  readonly uncounted: boolean;
  /**
   * How many of the repositories the git host cannot read (`UNREADABLE`, qits-4766): the sums hold
   * their last count, or nothing when they were never counted, so they are not complete.
   */
  readonly unreadable: number;
  /** The same sums per language, largest (main + test) first, then by name. */
  readonly languages: readonly LanguageLines[];
}

/** Each of `entries` that names its repository and its project, by the two (`repositoryKey`). */
export function linesByRepository(entries: readonly LocEntry[]): ReadonlyMap<string, LocEntry> {
  return new Map(
    entries.flatMap((entry) => {
      const ref = repositoryRef(entry.projectSlug, entry.repository);
      return ref ? [[repositoryKey(ref), entry] as const] : [];
    }),
  );
}

/**
 * The lines of `repositories`, from each repository's row (`byRepository`, by `repositoryKey`), in
 * all and per language. Only CODE languages count: data (JSON, YAML, XML, …) and docs (Markdown) are left out,
 * so the numbers are lines people wrote as code. A repository qits-githost does not hold, or holds
 * without a commit (`EMPTY`), adds nothing; one counted at an older commit (`STALE`) adds that
 * count; one never counted (`PENDING`) adds nothing and makes the totals `uncounted`; one the git
 * host cannot read (`UNREADABLE`) adds its last count, if any, and is counted in `unreadable`.
 */
export function lineTotals(
  byRepository: ReadonlyMap<string, LocEntry>,
  repositories: readonly RepositoryRef[],
): LineTotals {
  let main = 0;
  let test = 0;
  let uncounted = false;
  let unreadable = 0;
  const perLanguage = new Map<string, { main: number; test: number }>();
  for (const repository of repositories) {
    const entry = byRepository.get(repositoryKey(repository));
    if (entry?.status === 'PENDING') uncounted = true;
    if (entry?.status === 'UNREADABLE') unreadable++;
    for (const lines of entry?.languages ?? []) {
      if (lines.category !== 'CODE') continue;
      const name = lines.language ?? 'Unknown';
      const sum = perLanguage.get(name) ?? { main: 0, test: 0 };
      sum.main += lines.mainLines ?? 0;
      sum.test += lines.testLines ?? 0;
      perLanguage.set(name, sum);
      main += lines.mainLines ?? 0;
      test += lines.testLines ?? 0;
    }
  }
  const languages = [...perLanguage]
    .map(([language, sum]) => ({ language, ...sum }))
    .sort((a, b) => b.main + b.test - (a.main + a.test) || a.language.localeCompare(b.language));
  return { main, test, uncounted, unreadable, languages };
}

/** What one repository's lines say when the git host cannot read it; undefined when it can. */
export function unreadableRepository(lines: LineTotals): string | undefined {
  if (!lines.unreadable) return undefined;
  return lines.languages.length
    ? 'The git host cannot read this repository: these are its lines as last counted.'
    : 'The git host cannot read this repository.';
}

/**
 * What a project's lines say when the git host cannot read some of its repositories; undefined when
 * it can read all. `totals` are the parts of the project's sum.
 */
export function unreadableRepositories(...totals: readonly LineTotals[]): string | undefined {
  const count = totals.reduce((sum, part) => sum + part.unreadable, 0);
  if (!count) return undefined;
  const which = count === 1 ? '1 repository' : `${count} repositories`;
  const lines = count === 1 ? 'its lines are' : 'their lines are';
  return totals.some((part) => part.languages.length)
    ? `Not complete: the git host cannot read ${which}, so ${lines} old or missing.`
    : `The git host cannot read ${which}.`;
}

/** How many languages a lines table names before it sums the rest as "Other". */
export const LANGUAGES_SHOWN = 4;

/**
 * The rows of a lines table: the largest `shown` languages as they are, and the rest summed as one
 * "Other" row. Fewer languages than `shown + 1` are all shown, so "Other" never stands for one.
 */
export function languageRows(
  languages: readonly LanguageLines[],
  shown = LANGUAGES_SHOWN,
): readonly LanguageLines[] {
  if (languages.length <= shown) return languages;
  const rest = languages.slice(shown);
  return [
    ...languages.slice(0, shown),
    {
      language: 'Other',
      main: rest.reduce((sum, row) => sum + row.main, 0),
      test: rest.reduce((sum, row) => sum + row.test, 0),
    },
  ];
}

/** The name of the row that sums the lines of a project's archived repositories. */
export const ARCHIVED_ROW = 'Archived';

/**
 * The rows of a project's lines table: its live repositories' languages as `languageRows` cuts
 * them, then one {@link ARCHIVED_ROW} row summing every language of its archived repositories. An
 * archived repository is code the project replaced, so its lines stay out of the language rows;
 * the row is left out when the archived repositories hold no lines.
 */
export function projectLineRows(
  live: LineTotals,
  archived: LineTotals,
  shown = LANGUAGES_SHOWN,
): readonly LanguageLines[] {
  const rows = languageRows(live.languages, shown);
  if (archived.main + archived.test <= 0) return rows;
  return [...rows, { language: ARCHIVED_ROW, main: archived.main, test: archived.test }];
}

/** How many languages a tech stack names at most. */
export const STACK_SIZE = 3;

/** The smallest share of the code lines (main and test) a language needs to be in a tech stack. */
export const STACK_SHARE = 0.1;

/**
 * A repository's tech stack (qits-3653): the names of its largest CODE languages, at most
 * {@link STACK_SIZE}, largest first, each holding at least {@link STACK_SHARE} of all its code lines
 * (main and test). A smaller language is left out, so a few build scripts do not make a Java
 * repository a Shell one. No lines: no stack.
 */
export function techStack(lines: LineTotals): readonly string[] {
  const total = lines.main + lines.test;
  if (total <= 0) return [];
  return lines.languages
    .filter((row) => (row.main + row.test) / total >= STACK_SHARE)
    .slice(0, STACK_SIZE)
    .map((row) => row.language);
}

/**
 * The lines of code of every repository, from qits-githost, in ONE read for the whole app: a
 * `qitsResource` over `LOC_LIST` (qits-2146; it was `LocStore`'s), `listLoc` without a filter,
 * which answers every repository qits-githost holds. Filtering by the repositories the cards know
 * would mean waiting for every project's repositories first, and 52 names in a URL.
 *
 * A row is found by its project's slug and its repository's name together (qits-4946): two projects
 * may each have a repository of one name. A row that names no repository or no project is nobody's.
 *
 * - `load()` starts the read, in the browser only (the server render has no session to send), and
 *   reads again after a failure. Nothing calls it on its own: a project card does, the first time
 *   its languages section opens; the Components page and a repository's page do when they open,
 *   as their tiles show each repository's tech stack (qits-3653).
 * - A repository whose tip qits-githost has not counted yet comes back `STALE`, with the count of
 *   an older commit: it counts like `COUNTED`. Rough and slightly outdated beats nothing. A
 *   repository never counted at all (`PENDING`) adds nothing; nothing asks again. One the git host
 *   cannot read (`UNREADABLE`) adds its last count, and every view of the lines says so.
 * - `totals(repositories)` sums the lines of those repositories ({@link lineTotals}), once the read
 *   answered.
 *
 * Staleness (qits-1270): no event → read once. qits-githost emits no event when it has counted a
 * commit; `SCMPublishCommit` only says a count is about to go `STALE`, and reading then would bring
 * back the same older count. So nothing reads it again; a gap until qits-githost announces a count.
 */
@Injectable({ providedIn: 'root' })
export class LinesOfCode {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** Whether a card asked for the lines yet: the read waits for it. */
  private readonly wanted = signal(false);

  /** Every repository's lines, once a card asked. */
  readonly lines = qitsResource(LOC_LIST, () => (this.browser && this.wanted() ? {} : undefined));

  /** Where the read stands: `idle` until a card asked. */
  readonly status = computed((): 'idle' | 'loading' | 'loaded' | 'error' => {
    if (this.lines.status() === 'error') return 'error';
    if (this.lines.hasValue()) return 'loaded';
    return this.wanted() ? 'loading' : 'idle';
  });

  /** Each repository's row, by its project and name (`repositoryKey`). */
  private readonly byRepository = computed((): ReadonlyMap<string, LocEntry> => {
    return linesByRepository(this.lines.hasValue() ? (this.lines.value()?.entries ?? []) : []);
  });

  /** Starts the read once, and again after a failure. */
  load(): void {
    if (!this.wanted()) this.wanted.set(true);
    else if (this.lines.status() === 'error') this.lines.reload();
  }

  /** The lines of `repositories`, or undefined until the read answered. */
  totals(repositories: readonly RepositoryRef[]): LineTotals | undefined {
    return this.status() === 'loaded' ? lineTotals(this.byRepository(), repositories) : undefined;
  }
}
