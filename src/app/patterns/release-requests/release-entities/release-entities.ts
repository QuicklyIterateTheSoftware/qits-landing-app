import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  Injector,
  input,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import { plural } from '$core/artifacts/artifact-listings';
import { asFile, asTree, FILE_CONTENT_CAP_BYTES } from '$core/code/code';
import { REPOSITORY_FILE, REPOSITORY_TREE } from '$core/code/code.operations';
import { releaseChangePages } from '$core/release-requests/release-change-pages';
import { RELEASE_CHANGES } from '$core/release-requests/changes.operations';
import {
  compareDatabases,
  databaseText,
  DATABASE_DOCS,
  descriptionFiles,
  isDescription,
  migrationsOf,
  undescribedText,
  type DescriptionFile,
  type DescriptionSide,
  type TableChangeKind,
  type TableDrawing,
} from '$core/release-requests/database-changes';
import { comparedWithMain } from '$core/release-requests/release-changes';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import { readAddressOf, sameAddress } from '$core/release-requests/release-request-writes';
import {
  askedKey,
  githostAddress,
  sameRepository,
  type AskedRepository,
} from '$core/repositories/repository-ref';
import { loadState } from '$core/resources/load-state';
import { isMissing, ResourceFamily } from '$core/resources/resource-family';
import { ReleasedVersion } from '$patterns/release-requests/released-version/released-version';
import { Chip } from '$ui/components/chip/chip';
import { EntityGraph, type EntitySign } from '$ui/components/entity-graph/entity-graph';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner } from '$ui/components/spinner/spinner';

/** At most this many descriptions are read, both sides of each, so many reads at a time. */
const MOST_FILES = 12;
const PARALLEL = 4;
/** The largest description that is compared, in characters; the largest of today has 16 thousand. */
const MOST_TEXT = 256 * 1024;
/** At most this many of each are drawn: the text is the repository's, of any length. */
const MOST = { tables: 100, columns: 200, migrations: 6, leftOut: 20, graph: 40 } as const;

/** How a change is shown: never by its colour alone. */
const KINDS: Readonly<Record<TableChangeKind, EntitySign>> = {
  REMOVED: { sign: '−', word: 'REMOVED', tone: 'failed' },
  CHANGED: { sign: '~', word: 'CHANGED', tone: 'neutral' },
  ADDED: { sign: '+', word: 'NEW', tone: 'ok' },
};

/**
 * The database tables a release request changes, on its Reports tab (qits-5227): each table that is
 * removed, changed or new with its columns before and after, and a graph of them among the tables a
 * foreign key joins them to. What is gone comes first. Information only, never a gate.
 *
 * No service works this out: the section reads the list of changed files (`RELEASE_CHANGES`, all its
 * pages), then both sides of the ones that describe a database (`docs/database/*.md`) from
 * qits-githost, and compares them (`database-changes.ts`). One file describes a whole database, so the
 * neighbours in the graph cost no read. Without such a file it reads the fold's tree once, to tell a
 * repository that describes no database from one whose description stayed.
 */
@Component({
  selector: 'app-release-entities',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Chip,
    EntityGraph,
    LoadFailure,
    QitsEntityList,
    QitsField,
    ReleasedVersion,
    RouterLink,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <section
      class="rounded-md border border-line bg-surface px-3 py-2 text-sm"
      aria-labelledby="release-entities"
      [qitsEntityList]="changes"
    >
      <h2 id="release-entities" class="m-0 mb-1 text-base font-semibold">Entities</h2>
      <ui-load-failure
        message="The changed files of this request could not be read."
        [class.hidden]="state() !== 'error'"
        (retry)="changes.reload()"
      />
      <ui-spinner [state]="state()" class="min-h-8" [class.hidden]="state() === 'error'">
        @if (answer(); as set) {
          <p class="m-0 font-semibold" [fieldOf]="set" [qitsField]="marks.files" data-entities>
            {{ text() }}
          </p>
          @if (set.baseTag; as version) {
            <p class="m-0 text-fg-soft" [fieldOf]="set" [qitsField]="marks.base">
              Compared with
              <app-released-version
                [version]="version"
                [repoName]="request().repoName"
                [slug]="slug()"
                [repo]="repo()"
              />.
            </p>
          } @else if (set.base) {
            <p class="m-0 text-fg-soft" [fieldOf]="set" [qitsField]="marks.base">
              {{ withMain(set.base) }}
            </p>
          }
          @if (pages.stopped()) {
            <ui-load-failure
              class="mt-2"
              message="The list of changed files was not read to its end, so tables may be missing here."
              (retry)="pages.retry()"
            />
          }
          @if (unread()) {
            <ui-load-failure
              class="mt-2"
              message="Not every description of the tables could be read."
              (retry)="again()"
            />
          }

          @if (migrations().length) {
            <p
              class="m-0 mt-1 break-words"
              [fieldOf]="set"
              [qitsField]="marks.files"
              data-migrations
            >
              Migrations in this request:
              @for (file of migrations().slice(0, most.migrations); track file.path) {
                <span class="inline-block max-w-full"
                  ><a
                    class="font-mono text-xs break-all text-accent no-underline hover:underline"
                    [routerLink]="[]"
                    [queryParams]="{ tab: 'changes', path: file.path, files: null, lines: null }"
                    queryParamsHandling="merge"
                    [title]="file.path"
                    >{{ file.name }}</a
                  >
                  ({{ file.change }}){{ $last ? '' : ',' }}</span
                >&ngsp;
              }
              @if (migrations().length > most.migrations) {
                and {{ migrations().length - most.migrations }} more
              }
            </p>
          }

          @if (changed(); as found) {
            @for (path of found.gone; track path) {
              <p
                class="m-0 mt-1 break-words text-warning-strong"
                [fieldOf]="set"
                [qitsField]="marks.files"
                data-gone
              >
                <span class="font-mono text-xs break-all">{{ path }}</span> is removed, so all its
                tables count as removed. The database itself may still have them.
              </p>
            }
            @if (leftOut().length) {
              <details
                class="mt-2 rounded-md border border-warning-line px-3 py-2"
                [open]="leftOut().length <= 5"
                data-left-out
              >
                <summary
                  class="cursor-pointer font-semibold text-warning-strong"
                  [fieldOf]="set"
                  [qitsField]="marks.files"
                >
                  Not compared, or not in full ({{ leftOut().length }})
                </summary>
                <ul class="m-0 mt-1 list-none p-0">
                  @for (file of leftOut().slice(0, most.leftOut); track $index) {
                    <li class="py-0.5 break-words" [fieldOf]="set" [qitsField]="marks.files">
                      <span class="font-mono text-xs break-all">{{ file.path }}</span
                      >, {{ file.reason }}
                    </li>
                  }
                  @if (leftOut().length > most.leftOut) {
                    <li class="py-0.5 text-fg-muted" [fieldOf]="set" [qitsField]="marks.files">
                      and {{ leftOut().length - most.leftOut }} more, not named here
                    </li>
                  }
                </ul>
              </details>
            }

            @if (found.tables.length) {
              <ul
                class="m-0 mt-2 flex list-none flex-col divide-y divide-line-subtle rounded border border-line-subtle p-0"
                aria-label="Tables"
              >
                @for (table of found.tables.slice(0, most.tables); track $index) {
                  <li
                    class="px-2 py-1.5"
                    [attr.data-table-change]="table.change"
                    [fieldOf]="set"
                    [qitsField]="marks.files"
                  >
                    <div class="flex flex-wrap items-baseline gap-x-2">
                      <ui-chip
                        [label]="kinds[table.change].word"
                        [tone]="kinds[table.change].tone"
                      />
                      <bdi class="min-w-0 font-mono font-semibold break-all">{{ table.name }}</bdi>
                      <a
                        class="font-mono text-xs break-all text-accent no-underline hover:underline"
                        [routerLink]="[]"
                        [queryParams]="{
                          tab: 'changes',
                          path: table.path,
                          files: null,
                          lines: null,
                        }"
                        queryParamsHandling="merge"
                        [attr.aria-label]="table.name + ' in ' + table.path"
                        >{{ table.path }}</a
                      >
                    </div>
                    @if (table.change === 'CHANGED') {
                      <ul class="m-0 mt-0.5 list-none p-0" [attr.aria-label]="columnsOf(table)">
                        @for (column of table.columns.slice(0, most.columns); track column.name) {
                          <li
                            class="flex items-baseline gap-x-2 py-0.5"
                            [attr.data-column-change]="column.change"
                          >
                            <span
                              class="w-20 shrink-0 text-xs font-semibold"
                              [class]="tones[column.change]"
                              ><span class="inline-block w-3" aria-hidden="true">{{
                                kinds[column.change].sign
                              }}</span>
                              {{ words[column.change] }}</span
                            >&ngsp;<span class="min-w-0 break-words text-fg-soft"
                              ><bdi
                                class="mr-2 text-fg font-mono text-xs font-semibold break-all"
                                >{{ column.name }}</bdi
                              >
                              {{ column.text }}</span
                            >
                          </li>
                        }
                      </ul>
                    } @else if (table.columns.length) {
                      <details data-columns>
                        <summary
                          class="cursor-pointer text-fg-soft"
                          [attr.aria-label]="columnsOf(table)"
                        >
                          {{ count(table.columns.length, 'column') }}
                        </summary>
                        <ul class="m-0 list-none py-0.5 pl-4">
                          @for (column of table.columns.slice(0, most.columns); track column.name) {
                            <li class="flex flex-wrap items-baseline gap-x-2 py-0.5">
                              <bdi class="min-w-0 font-mono text-xs font-semibold break-all">{{
                                column.name
                              }}</bdi>
                              <span class="min-w-0 break-words text-fg-soft">{{
                                column.text
                              }}</span>
                            </li>
                          }
                        </ul>
                      </details>
                    } @else {
                      <p class="m-0 text-fg-muted">
                        Only a foreign key names it; its columns are not described.
                      </p>
                    }
                    @if (table.columns.length > most.columns) {
                      <p class="m-0 text-fg-muted">
                        and {{ count(table.columns.length - most.columns, 'more column') }}, not
                        shown here
                      </p>
                    }
                  </li>
                }
                @if (found.tables.length > most.tables) {
                  <li class="px-2 py-1.5 text-fg-muted" [fieldOf]="set" [qitsField]="marks.files">
                    and {{ count(found.tables.length - most.tables, 'more table') }}, not shown here
                  </li>
                }
              </ul>
              <p class="m-0 mt-1 text-xs text-fg-muted">
                A renamed table or column shows as removed and new. The description names no
                default, no index and no check constraint: only the migrations say what changed of
                those.
              </p>

              @if (drawings().length) {
                <h3 class="mt-3 mb-1 text-sm font-semibold">
                  The changed tables and those next to them
                </h3>
                @for (drawing of drawings(); track drawing.path) {
                  @if (drawings().length > 1) {
                    <p
                      class="m-0 mt-2 mb-1 font-mono text-xs break-all text-fg-soft"
                      [fieldOf]="set"
                      [qitsField]="marks.files"
                    >
                      {{ drawing.path }}
                    </p>
                  }
                  @if (drawing.tables.length <= most.graph) {
                    <ui-entity-graph
                      [tables]="drawing.tables"
                      [relations]="drawing.relations"
                      [signs]="drawing.signs"
                      [fieldOf]="set"
                      [qitsField]="marks.files"
                      data-graph
                    />
                  } @else {
                    <p class="m-0 text-fg-soft" [fieldOf]="set" [qitsField]="marks.files">
                      Not drawn: {{ drawing.tables.length }} tables are too many to read here.
                    </p>
                  }
                }
                <p class="m-0 mt-1 text-xs text-fg-muted">
                  + new, ~ changed, − removed; a table without a sign stays as it is. A line leads
                  from a foreign key to the table it points at; a dashed one may be empty. Only the
                  lines at a changed table are drawn.
                </p>
              }
            }
          }
        }
      </ui-spinner>
    </section>
  `,
})
export class ReleaseEntities {
  /** The request on show. */
  readonly request = input.required<ReleaseRequest>();
  /** The request's repository, as the git host is asked for its files; undefined while not known. */
  readonly repository = input.required<AskedRepository | undefined>();
  /** The open project's slug. */
  readonly slug = input.required<string>();
  /** The repository the page is opened under; undefined under the project. */
  readonly repo = input<string | undefined>(undefined);

  private readonly address = computed(() => readAddressOf(this.request()), { equal: sameAddress });
  private readonly fold = computed(() => this.request().mergedSha ?? '');
  private readonly from = computed(() => this.repository(), { equal: sameRepository });

  /** Read once per fold: the same params object would count as a reload. */
  protected readonly changes = qitsResource(RELEASE_CHANGES, () => {
    const address = this.address();
    this.fold();
    return address && { ...address };
  });
  protected readonly pages = releaseChangePages(this.changes, this.address);
  protected readonly answer = computed(() =>
    this.changes.hasValue() ? this.changes.value() : undefined,
  );

  /** Every changed file, once the list is read as far as it goes. */
  private readonly files = computed(() => {
    const set = this.answer();
    return !set || this.pages.reading() ? undefined : [...set.files, ...this.pages.more()];
  });
  private readonly described = computed(() => descriptionFiles(this.files() ?? []));
  protected readonly migrations = computed(() => migrationsOf(this.files() ?? []));

  /** The two commits compared; undefined where one is not known. */
  private readonly commits = computed(() => {
    const set = this.answer();
    return set?.mergedSha && set.base ? { before: set.base, after: set.mergedSha } : undefined;
  });

  /** Each side to read of each description. */
  private readonly sides = computed(() => {
    const [commits, repository] = [this.commits(), this.from()];
    if (!commits || !repository) return [];
    return this.described()
      .slice(0, MOST_FILES)
      .flatMap((file) =>
        (['before', 'after'] as const).flatMap((side) => {
          const path = file[side];
          return path ? [{ repository, rev: commits[side], path }] : [];
        }),
      );
  });

  private readonly reads = new ResourceFamily(REPOSITORY_FILE, inject(Injector));

  /** The fold's files, asked for only when no description changed. */
  private readonly tree = qitsResource(REPOSITORY_TREE, () => {
    const [commits, repository] = [this.commits(), this.from()];
    if (!this.files() || this.described().length || !commits || !repository) return undefined;
    const { path, query } = githostAddress(repository);
    return { path, query: { ...query, rev: commits.after } };
  });

  /** Both sides of a file, once read or failed; undefined while one is on its way. */
  private side(rev: string, path: string | null): DescriptionSide | undefined {
    if (!path) return null;
    const repository = this.from();
    const read = repository && this.reads.get(sideKey({ repository, rev, path }));
    if (!read) return undefined;
    if (read.status() === 'error') {
      return { problem: isMissing(read) ? 'it is not there at that commit' : UNREAD };
    }
    if (!read.hasValue()) return undefined;
    const { binary, size, content } = asFile(read.value());
    const long = binary ? (size ?? 0) > FILE_CONTENT_CAP_BYTES : (content?.length ?? 0) > MOST_TEXT;
    if (long) return { problem: 'it is too large to compare' };
    return binary || content == null ? { problem: 'it is no text' } : { text: content };
  }

  /** What the descriptions say; undefined while one is read, or when none changed. */
  protected readonly changed = computed(() => {
    const [files, commits] = [this.described(), this.commits()];
    if (!files.length || !commits) return undefined;
    const read = files.slice(0, MOST_FILES).map((file: DescriptionFile) => ({
      ...file,
      before: this.side(commits.before, file.before),
      after: this.side(commits.after, file.after),
    }));
    const sides = read.flatMap(({ before, after }, at) =>
      before === undefined || after === undefined
        ? []
        : [{ ...files[at], sides: { before, after } }],
    );
    return sides.length < read.length ? undefined : compareDatabases(sides);
  });

  protected readonly leftOut = computed(() => [
    ...(this.changed()?.leftOut ?? []),
    ...this.described()
      .slice(MOST_FILES)
      .map(({ path }) => ({ path, reason: 'too many descriptions changed to compare them all' })),
  ]);

  protected readonly drawings = computed(() =>
    (this.changed()?.drawings ?? []).map((drawing: TableDrawing) => ({
      ...drawing,
      signs: new Map([...drawing.changes].map(([table, change]) => [table, KINDS[change]])),
    })),
  );

  protected readonly state = computed(() => {
    const state = loadState(this.changes);
    return state === 'loaded' && this.compares() ? 'loading' : state;
  });

  /** Whether something the changed files ask for is on its way. */
  private compares(): boolean {
    if (!this.commits()) return false;
    if (!this.files()) return true;
    return this.described().length ? !this.changed() : loadState(this.tree) === 'loading';
  }

  /** A read of the git host failed, which reading again may change. */
  protected readonly unread = computed(
    () =>
      (this.tree.status() === 'error' && !this.described().length) ||
      this.sides().some((side) => {
        const read = this.reads.get(sideKey(side));
        return read?.status() === 'error' && !isMissing(read);
      }),
  );

  protected readonly text = computed(() => {
    const set = this.answer();
    if (!set?.mergedSha) return 'Nothing is known of the tables before the request is folded.';
    if (!this.commits()) return 'The tables cannot be compared: it is not known with what.';
    const changed = this.changed();
    if (changed) return databaseText(changed, !this.leftOut().length && !this.pages.stopped());
    if (this.pages.stopped()) return 'No description of a table is among the changed files read.';
    if (!this.tree.hasValue()) {
      return `No file in ${DATABASE_DOCS} changed. Whether this repository describes a database at all could not be read.`;
    }
    const paths = asTree(this.tree.value()).paths ?? [];
    return undescribedText(paths.some(isDescription), this.migrations().length);
  });

  constructor() {
    // A few reads at a time: the next ones start as the earlier ones end.
    effect(() => {
      const open = this.sides().filter((side) => {
        const read = this.reads.get(sideKey(side));
        return !read || loadState(read) === 'loading';
      });
      untracked(() => open.slice(0, PARALLEL).forEach((side) => this.read(side)));
    });
  }

  private read(side: AskedSide): void {
    const { path, query } = githostAddress(side.repository);
    this.reads.read(sideKey(side), { path, query: { ...query, rev: side.rev, path: side.path } });
  }

  /** Reads what failed again. */
  protected again(): void {
    if (this.tree.status() === 'error') this.tree.reload();
    this.sides().forEach((side) => {
      if (this.reads.get(sideKey(side))?.status() === 'error') this.read(side);
    });
  }

  protected readonly marks = MARKS;
  protected readonly most = MOST;
  protected readonly kinds = KINDS;
  protected readonly words = { REMOVED: 'removed', CHANGED: 'changed', ADDED: 'new' } as const;
  protected readonly tones = {
    REMOVED: 'text-danger-strong',
    CHANGED: 'text-fg',
    ADDED: 'text-success-strong',
  } as const;
  protected readonly count = plural;
  protected readonly columnsOf = ({
    name,
    change,
    columns,
  }: {
    readonly name: string;
    readonly change: TableChangeKind;
    readonly columns: readonly unknown[];
  }) =>
    change === 'CHANGED'
      ? `Changed columns of ${name}`
      : `${plural(columns.length, 'column')} of ${name}`;
  protected readonly withMain = comparedWithMain;
}

const UNREAD = 'it could not be read';

/** One side of a description, as the git host is asked for it. */
interface AskedSide {
  readonly repository: AskedRepository;
  readonly rev: string;
  readonly path: string;
}
const sideKey = ({ repository, rev, path }: AskedSide) => `${askedKey(repository)}@${rev}#${path}`;

/** All is derived from the list of changed files and the two commits it names. */
const MARKS = {
  files: { derived: ['files', 'base', 'mergedSha'] },
  base: { derived: ['base', 'baseTag'] },
} as const;
