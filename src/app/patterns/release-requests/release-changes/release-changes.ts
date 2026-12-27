import {
  afterNextRender,
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  QitsEntity,
  QitsEntityList,
  QitsField,
  qitsResource,
  sourceMark,
  type QitsResourceRef,
} from '@qits/angular';
import { QitsCommitMessage } from '$ui/components/work-refs/commit-message';
import { map } from 'rxjs';
import type {
  ChangedFile,
  FileDiff,
  ReleaseChanges,
  ReleaseDependencyChanges,
  SubmoduleChanges,
} from '$core/release-requests/changes.consumes';
import {
  RELEASE_CHANGES,
  RELEASE_DEPENDENCY_CHANGES,
  RELEASE_FILE_DIFF,
  SUBMODULE_CHANGES,
  SUBMODULE_FILE_DIFF,
} from '$core/release-requests/changes.operations';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import {
  type AskedAnchor,
  type FileThreads,
  takesComments,
  threadsOnFile,
} from '$core/release-requests/release-threads';
import type { ReviewThread, ReviewThreads } from '$core/release-requests/release-threads.consumes';
import {
  formatInstant,
  formatRelativeTime,
  shortShaOrNone,
} from '$core/release-requests/release-request-model';
import {
  changeCounts,
  countByFilter,
  FILE_FILTERS,
  fileFilterOf,
  fileKind,
  type FileFilter,
  generatedName,
} from '$core/release-requests/changed-files';
import { parseRange } from '$core/code/line-range';
import { releaseChangePages } from '$core/release-requests/release-change-pages';
import {
  changeRows,
  changesLede,
  gitlinkOf,
  hoistedFile,
  isManifestPath,
  manifestDependencies,
  namedRows,
} from '$core/release-requests/release-changes';
import {
  baselineHint,
  baselinePicturePath,
  isShownAsPicture,
  withBaselineLabels,
} from '$core/githost/baseline-ref';
import { imageReads, type ImageChange } from '$core/githost/raw-image';
import { ChangedPictures } from '$core/githost/changed-pictures';
import { loadState } from '$core/resources/load-state';
import { ResourceFamily } from '$core/resources/resource-family';
import { ReleaseDependencyChangesView } from '$patterns/release-requests/release-dependency-changes/release-dependency-changes';
import { ReleasedVersion } from '$patterns/release-requests/released-version/released-version';
import { ReleaseThreadView } from '$patterns/release-requests/release-thread/release-thread';
import {
  ReleaseThreadStart,
  threadDraft,
} from '$patterns/release-requests/release-thread/release-thread-start';
import { ChangeList, type ChangeEntry } from '$ui/components/change-list/change-list';
import { type DiffRange, DiffViewer, shownNewLines } from '$ui/components/diff-viewer/diff-viewer';
import { ImageDiff } from '$ui/components/image-diff/image-diff';
import { Spinner } from '$ui/components/spinner/spinner';
import { repositoryRef, type AskedRepository } from '$core/repositories/repository-ref';
import { readAddressOf, sameAddress } from '$core/release-requests/release-request-writes';

/** A file without threads. */
const NO_THREADS: FileThreads = { inline: new Map(), listed: [] };

/**
 * The Changes tab of a release request (ported from qits-projects-frontend's
 * `release-request-changes`): what the fold changes against its base, which the first sentence
 * names, as a file list beside the chosen file's diff. The chosen file rides in `?path=`, so it
 * is a link of its own and survives a tab switch.
 *
 * All files are listed (qits-5227): the pages after the first are read while the tab is in use
 * (`releaseChangePages`). `?files=` filters them (`changed-files.ts`), the source changes unless
 * the address says otherwise, so generated pictures do not cover them. An open picture has Previous
 * and Next, also on the arrow keys, through the pictures of the filter. `?lines=` (`12`, `12-20`)
 * marks lines of the chosen file's diff, in the fold's numbers, and brings the reader there: the
 * Reports tab's coverage links them.
 *
 * A submodule pin is not a file: choosing one shows the two pins and the sibling's commits between
 * them, and once its files are read they are nested directly under the pin's row, indented and
 * shown relative to the submodule, while each nested row still selects and links by the full
 * `<gitlink>/<file>` path; choosing one of those shows its diff inside the sibling. A file no
 * longer in the fold (the fold moved) says so.
 *
 * Every read is the component's own and per fold (qits-2146): the fold's files through a
 * `qitsResource` over `RELEASE_CHANGES`, read again only for a new fold; each pin asked for through
 * one `SUBMODULE_CHANGES` read per pin and fold (a `ResourceFamily`, kept while the tab is open, so
 * an expanded pin stays nested); the chosen file's patch through `RELEASE_FILE_DIFF`, or
 * `SUBMODULE_FILE_DIFF` inside a pin. No event reads one again: each is a fact about a fold.
 *
 * An image (`isImagePath`, qits-734) shows as images instead of its diff, which would only say the
 * binary differs: the fold's own image read in the request's repository at the base release
 * (`base`) and at the fold (`mergedSha`), one inside a pin in the sibling (`repositoryName`) at the
 * two pins, through `RawImages`. Its text diff is not asked for. A screenshot baseline held as a
 * store reference (`.baselines/<image>.ref` in the repository holding it, qits-3013) is listed and
 * shown as the image it stands for, read from the artifact store through `RawImages`, under a line
 * saying git holds its reference; a frozen page (`….html.ref`, qits-5501) the
 * same way, drawn as the page; a reference to anything else keeps its text diff.
 *
 * A manifest the fold's dependency bumps moved (qits-2913: a `pom.xml` or `package.json` some
 * dependency's `manifestPath` names, through one `RELEASE_DEPENDENCY_CHANGES` read per fold) shows
 * what they moved (`app-release-dependency-changes`) instead of its diff, with a control to the
 * text diff and back. A manifest the read names nothing in shows its diff, under the read's
 * `detail` when it answered none (qits-maintenance did not answer, no bump in the fold); a failed
 * read leaves the diff as it was.
 *
 * A pin's commit messages name work items (`feat(qits-1897): …`): each id is a
 * reference, a work item's with its brief (`<qits-commit-message>`, qits-1897).
 *
 * Review threads (qits-3668): `threads`, the page's read of them, shows on the fold's own files, never
 * on a pin or inside one. A thread is drawn under its last line in the diff when it is anchored on
 * the fold the patch is of and the diff has that line (`threadsOnFile`). Every other one (outdated,
 * on another fold, on a line the diff leaves out) is listed above, and so are all threads of a file
 * without a text diff: a manifest's dependency changes, an image, a file the fold no longer changes.
 * They wait for the patch, so none is listed first and moved into the diff after.
 *
 * Staleness: a patch does not name its fold, so it counts as one of the files' answer
 * (`mergedSha`), read just before it, never of `request.mergedSha`, which can be newer or older.
 * Lines can be chosen (`selectable`) only while the two agree, the request takes comments and the
 * threads are read. The chosen range opens `app-release-thread-start` under its last line; it goes
 * with Cancel, a started thread, another file or another fold. What is typed lives in `draft`, one
 * per file, so it survives a longer range (which draws the box anew under another line), a quiet
 * read again and a new fold. While a comment is being sent the range stays as it was sent. The box
 * takes the focus when it opens, and gives it back to its line's button when it closes. A thread
 * the service anchored on another fold says so until another range or file is chosen.
 *
 * Marks (qits-2141): the tab is the fold's changes (`qitsEntityList`), the list and the lede
 * derived from its files; a pin's commits name their read (`data-qits-source`, a read kept by
 * key); the patch is the chosen file (`qitsEntity` by `path`) of its own read; each review thread is
 * an entity of the page's threads read (`qitsEntityList`), in the diff and above it.
 */
@Component({
  selector: 'app-release-changes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ChangeList,
    DiffViewer,
    ReleaseDependencyChangesView,
    ReleaseThreadStart,
    ReleaseThreadView,
    ReleasedVersion,
    ImageDiff,
    QitsCommitMessage,
    QitsEntity,
    QitsEntityList,
    QitsField,
    RouterLink,
    Spinner,
  ],
  host: {
    class: 'block',
    '(document:keydown.arrowleft)': 'onArrow($event, -1)',
    '(document:keydown.arrowright)': 'onArrow($event, 1)',
  },
  template: `
    @let set = answer() ?? noChanges;
    <ui-spinner
      [state]="changesState()"
      class="min-h-24"
      [qitsEntityList]="changes"
      [qitsEntity]="set"
      entityKey="mergedSha"
    >
      @let said = lede();
      <p class="m-0 mb-2 text-sm text-fg-soft" [fieldOf]="set" [qitsField]="ledeMark" data-lede>
        @if (said.version; as version) {
          {{ said.before
          }}<app-released-version
            [version]="version"
            [repoName]="request().repoName"
            [slug]="slug()"
            [repo]="repo()"
          />{{ said.after }}
        } @else {
          {{ said.before }}
        }
      </p>
      <p
        class="m-0 text-sm text-fg-soft"
        [class.mb-2]="pages.reading()"
        role="status"
        [fieldOf]="set"
        [qitsField]="{ derived: ['files', 'total'] }"
        data-reading
      >
        {{
          pages.reading()
            ? 'Reading the list: ' + files().length + ' of ' + set.total + ' files.'
            : ''
        }}
      </p>
      @if (pages.stopped()) {
        <p
          class="m-0 mb-2 text-sm text-danger-strong"
          role="alert"
          [fieldOf]="set"
          [qitsField]="{ derived: ['files', 'total'] }"
          data-stopped
        >
          Only {{ files().length }} of {{ set.total }} files could be read.
          <button
            type="button"
            class="cursor-pointer border-0 bg-transparent p-0 text-accent hover:underline"
            (click)="pages.retry()"
          >
            Read the list again
          </button>
        </p>
      }
      @if (filters(); as options) {
        <nav class="mb-2 flex flex-wrap items-center gap-1" aria-label="Files shown">
          @for (option of options; track option.key) {
            <a
              class="flex h-7 items-center rounded-md border px-2 text-xs font-semibold no-underline"
              [class]="
                filter() === option.key
                  ? 'border-accent-line bg-accent-soft text-accent'
                  : 'border-line bg-surface text-fg-soft'
              "
              [attr.aria-current]="filter() === option.key ? 'true' : null"
              [routerLink]="[]"
              [queryParams]="option.query"
              queryParamsHandling="merge"
              [fieldOf]="set"
              [qitsField]="{ derived: ['files'] }"
              >{{ option.label }}&ngsp;<span class="ml-1 font-normal tabular-nums">{{
                option.count
              }}</span></a
            >
          }
        </nav>
      }
      @if (pictureCounts(); as counts) {
        <p
          class="m-0 mb-2 text-sm text-fg-soft"
          [fieldOf]="set"
          [qitsField]="{ derived: ['files'] }"
          data-picture-counts
        >
          {{ counts }}.
        </p>
      }
      <div class="grid gap-3 md:grid-cols-[minmax(14rem,22rem)_minmax(0,1fr)]">
        <!-- The list scrolls by itself, so the file beside or below it stays in sight. -->
        <aside
          #list
          class="relative -m-1 max-h-72 min-w-0 p-1 overflow-y-auto md:sticky md:top-[calc(var(--app-pin-top,0px)+0.5rem)] md:max-h-[calc(100dvh-6rem)] md:self-start"
          aria-label="Changed files"
        >
          <p
            class="m-0 mb-1 text-sm text-fg-soft"
            [class]="set.detail && !set.truncated ? 'block' : 'hidden'"
            [fieldOf]="set"
            qitsField="detail"
          >
            {{ set.detail }}
          </p>
          <p
            class="m-0 text-sm text-fg-muted"
            [class]="
              changesState() === 'loaded' && !set.files?.length && !set.detail ? 'block' : 'hidden'
            "
          >
            This fold changes no files.
          </p>
          <p
            class="m-0 text-sm text-fg-muted"
            [class]="
              set.files?.length && !pages.reading() && !entries().length ? 'block' : 'hidden'
            "
            data-none-of-kind
          >
            This fold changes none of these.
          </p>
          <ui-change-list
            label="Files this release changes"
            [entries]="entries()"
            [selected]="path()"
            (select)="open($event)"
            [fieldOf]="set"
            [qitsField]="{ derived: ['files'] }"
          />
        </aside>

        <section class="min-w-0">
          @let moved = dependencyAnswer() ?? noDependencyChanges;
          @if (textDiffShown()) {
            <p class="m-0 mb-2 text-sm">
              <button
                type="button"
                class="cursor-pointer border-0 bg-transparent p-0 text-accent hover:underline"
                (click)="textDiffOf.set('')"
              >
                Show the dependency changes
              </button>
            </p>
          } @else if (dependencyNote()) {
            <p
              class="m-0 mb-2 text-sm text-fg-soft"
              [qitsEntityList]="dependencyChanges"
              [qitsEntity]="moved"
              entityKey="mergedSha"
              [fieldOf]="moved"
              qitsField="detail"
            >
              {{ moved.detail }}
            </p>
          }
          <p
            class="m-0 text-sm text-fg-soft"
            [class.mb-2]="draft().refolded()"
            role="status"
            data-refolded
          >
            {{ draft().refolded() ? 'The request folded again; the lines may have moved.' : '' }}
          </p>
          @if (threads(); as read) {
            @if (fileThreads().listed; as listed) {
              @if (listed.length) {
                <section
                  class="mb-3 flex flex-col gap-2"
                  aria-labelledby="listed-threads"
                  [qitsEntityList]="read"
                  data-listed-threads
                >
                  <h3 id="listed-threads" class="m-0 text-sm font-semibold">
                    Comments on this file outside the diff
                  </h3>
                  @for (thread of listed; track thread.id) {
                    <app-release-thread
                      [thread]="thread"
                      [threads]="read"
                      [request]="request()"
                      [project]="slug()"
                    />
                  }
                </section>
              }
            }
          }
          @if (path() && pin(); as ref) {
            <h3 class="m-0 mb-1 font-mono text-sm font-semibold break-all">{{ path() }}</h3>
            <p
              class="m-0 mb-2 font-mono text-sm"
              [fieldOf]="set"
              [qitsField]="{ derived: ['files'] }"
            >
              <span [title]="pinOld() ?? ''">{{ short(pinOld()) }}</span>
              <span class="text-fg-faint" aria-hidden="true"> → </span>
              <span [title]="pinNew() ?? ''">{{ short(pinNew()) }}</span>
            </p>
            @if (ref.detail) {
              <p
                class="m-0 text-sm text-fg-soft"
                [fieldOf]="set"
                [qitsField]="{ derived: ['files'] }"
              >
                {{ ref.detail }}
              </p>
            } @else {
              <ui-spinner
                [state]="expansionState()"
                class="min-h-12"
                [attr.data-qits-source]="pinSource"
              >
                @if (expansion(); as moved) {
                  <p
                    class="m-0 mb-1 text-sm text-fg-soft"
                    [class]="moved.detail ? 'block' : 'hidden'"
                    [qitsEntity]="moved"
                    entityKey="newSha"
                    [fieldOf]="moved"
                    [qitsField]="{ derived: ['detail'] }"
                  >
                    {{ moved.detail }}
                  </p>
                  <p
                    class="m-0 text-sm text-fg-muted"
                    [class]="!moved.commits?.length && !moved.detail ? 'block' : 'hidden'"
                  >
                    This pin move brings in no commits.
                  </p>
                  <ul class="m-0 flex list-none flex-col gap-1 p-0">
                    @for (commit of moved.commits ?? []; track commit.hash) {
                      <li
                        class="flex flex-wrap items-baseline gap-2 text-sm"
                        [qitsEntity]="commit"
                        entityKey="hash"
                      >
                        <span
                          class="font-mono text-fg-soft"
                          [title]="commit.hash ?? ''"
                          [fieldOf]="commit"
                          qitsField="shortHash"
                          >{{ commit.shortHash }}</span
                        >
                        <span
                          class="min-w-48 flex-1 break-words"
                          [fieldOf]="commit"
                          [qitsField]="{ derived: ['message'] }"
                          ><qits-commit-message [message]="commit.message ?? ''" [project]="slug()"
                        /></span>
                        <span class="text-xs text-fg-muted" [fieldOf]="commit" qitsField="author">{{
                          commit.author
                        }}</span>
                        <span
                          class="text-xs text-fg-muted"
                          [title]="instant(commit.date)"
                          [fieldOf]="commit"
                          [qitsField]="{ derived: ['date'] }"
                          >{{ ago(commit.date) }}</span
                        >
                      </li>
                    }
                  </ul>
                }
              </ui-spinner>
            }
          } @else if (dependencyView()) {
            <app-release-dependency-changes
              [read]="dependencyChanges"
              [path]="path()"
              (showDiff)="textDiffOf.set(path())"
            />
          } @else if (path() && !inChangeSet() && !pages.reading() && !pages.stopped()) {
            <p class="m-0 p-3 text-sm break-words text-fg-muted">
              @if (renamedTo(); as renamed) {
                {{ path() }} was renamed to
                <a
                  class="text-accent no-underline hover:underline"
                  [routerLink]="[]"
                  [queryParams]="{ path: renamed, lines: null }"
                  queryParamsHandling="merge"
                  [fieldOf]="set"
                  [qitsField]="{ derived: ['files'] }"
                  >{{ renamed }}</a
                >.
              } @else {
                {{ path() }} is not changed by this fold.
              }
            </p>
          } @else if (image(); as shown) {
            @if (place(); as at) {
              <div class="mb-2 flex flex-wrap items-center gap-2 text-sm" data-stepper>
                <button
                  type="button"
                  [class]="stepClass"
                  aria-keyshortcuts="ArrowLeft"
                  [attr.aria-disabled]="!at.previous"
                  (click)="step(at.previous)"
                >
                  <span aria-hidden="true">←</span> Previous<span class="sr-only"> picture</span>
                </button>
                <button
                  type="button"
                  [class]="stepClass"
                  aria-keyshortcuts="ArrowRight"
                  [attr.aria-disabled]="!at.next"
                  (click)="step(at.next)"
                >
                  Next<span class="sr-only"> picture</span>&ngsp;<span aria-hidden="true">→</span>
                </button>
                <p
                  class="m-0 text-fg-soft tabular-nums"
                  role="status"
                  [fieldOf]="set"
                  [qitsField]="{ derived: ['files'] }"
                >
                  {{ at.number }} of {{ at.count }}
                  <span class="sr-only">{{ named()?.name ?? path() }}</span>
                </p>
              </div>
            }
            @if (named(); as shot) {
              <h3
                class="m-0 text-sm font-semibold break-words"
                [fieldOf]="set"
                [qitsField]="{ derived: ['files'] }"
              >
                {{ shot.name }}
              </h3>
              <p
                class="m-0 text-sm break-all text-fg-soft"
                [fieldOf]="set"
                [qitsField]="{ derived: ['files'] }"
              >
                {{ shot.subject }}
              </p>
              <p
                class="m-0 mb-2 text-xs break-all text-fg-muted"
                [fieldOf]="set"
                [qitsField]="{ derived: ['files'] }"
              >
                {{ baseline() ? hint(repoPath()) : path() }}
              </p>
            } @else if (baseline(); as stored) {
              <h3
                class="m-0 font-mono text-sm font-semibold break-all"
                [fieldOf]="set"
                [qitsField]="{ derived: ['files'] }"
              >
                {{ stored }}
              </h3>
              <p
                class="m-0 mb-2 text-xs break-all text-fg-muted"
                [fieldOf]="set"
                [qitsField]="{ derived: ['files'] }"
              >
                {{ hint(repoPath()) }}
              </p>
            } @else {
              <h3 class="m-0 mb-2 font-mono text-sm font-semibold break-all">{{ path() }}</h3>
            }
            <ui-image-diff
              [changeType]="shown.changeType"
              [before]="shown.before"
              [after]="shown.after"
              [fieldOf]="set"
              [qitsField]="imageMark"
            />
          } @else {
            <ui-spinner [state]="diffState()" class="min-h-12">
              @let patch = diffAnswer() ?? noDiff;
              <ui-diff-viewer
                [patch]="patch.diff ?? ''"
                [path]="diffRead() ? path() : ''"
                [selectable]="selectable()"
                [selection]="range()"
                [marked]="marked()"
                (selectionChange)="choose($event)"
                [below]="below"
                [belowLines]="belowLines()"
                [qitsEntity]="patch"
                entityKey="path"
                [entitySource]="diffRead()"
                [fieldOf]="patch"
                [qitsField]="{ derived: ['diff', 'path'] }"
              />
              <ng-template #below let-line>
                @if (threads(); as read) {
                  <div
                    class="flex flex-col gap-2 border-y border-line bg-surface-muted p-2"
                    [qitsEntityList]="read"
                  >
                    @for (thread of threadsUnder(line); track thread.id) {
                      <app-release-thread
                        [thread]="thread"
                        [threads]="read"
                        [request]="request()"
                        [project]="slug()"
                      />
                    }
                    @if (range()?.end === line) {
                      <app-release-thread-start
                        [request]="request()"
                        [threads]="read"
                        [anchor]="anchor()"
                        [project]="slug()"
                        [draft]="draft()"
                        (started)="close()"
                        (cancelled)="cancel()"
                      />
                    }
                  </div>
                }
              </ng-template>
            </ui-spinner>
          }
        </section>
      </div>
    </ui-spinner>
  `,
})
export class ReleaseChangesView {
  private readonly pictureReads = inject(ChangedPictures);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly request = input.required<ReleaseRequest>();

  /** The request's repository, as the githost is asked for an image's bytes (qits-4946). */
  readonly repository = input.required<AskedRepository | undefined>();
  /** The project's slug: the pin's commit messages are its texts (qits-1897). */
  readonly slug = input<string>('');

  /** The page's read of the request's review threads (qits-3668). */
  readonly threads = input<QitsResourceRef<ReviewThreads> | undefined>(undefined);

  protected readonly short = shortShaOrNone;
  protected readonly instant = formatInstant;
  protected readonly ago = (iso: string | null) => formatRelativeTime(iso);

  /**
   * An image's sides are derived from the fold's file and the commits around it (the base release
   * and the fold), read in the request's repository.
   */
  protected readonly imageMark = { derived: ['files', 'base', 'mergedSha'] } as const;

  /** The read a pin's commits come from, as their data mark names it. */
  protected readonly pinSource = sourceMark(SUBMODULE_CHANGES);

  /** The repository the page is opened under (qits-2506); undefined under the project. */
  readonly repo = input<string | undefined>(undefined);

  /** What the address says: the chosen file (`''` for none), the filter and the marked lines. */
  private readonly asked = toSignal(
    this.route.queryParamMap.pipe(
      map((params) => ({
        path: params.get('path') ?? '',
        filter: fileFilterOf(params.get('files')),
        lines: parseRange(params.get('lines')),
      })),
    ),
    { initialValue: { path: '', filter: undefined, lines: null } },
  );

  /**
   * The chosen file; `''` for none. With the screenshots or the frozen pages asked for and none named, the first one:
   * they are there to be gone through.
   */
  protected readonly path = computed(() => {
    const { path, filter } = this.asked();
    return (
      path || (filter === 'screenshots' || filter === 'pages' ? this.firstPicture(filter) : '')
    );
  });

  /** A method, as the chosen file is state of the address, no value of the answer it is found in. */
  private firstPicture(kind: 'screenshots' | 'pages'): string {
    return (
      this.files().find(({ path }) => fileKind(path) === kind && isShownAsPicture(path))?.path ?? ''
    );
  }

  /**
   * The request as its reads are addressed; undefined while none is known. A read hands on a copy:
   * the same params object counts as a reload, which keeps the old fold's answer on show.
   */
  private readonly address = computed(() => readAddressOf(this.request()), { equal: sameAddress });
  private readonly fold = computed(() => this.request().mergedSha ?? '');

  /** The fold's files, read once per fold. */
  protected readonly changes = qitsResource(RELEASE_CHANGES, () => {
    const address = this.address();
    this.fold();
    return address && { ...address };
  });

  /** The files after `changes`' own, read page by page (qits-5227). */
  protected readonly pages = releaseChangePages(this.changes, this.address);

  /** The fold's files have been read. */
  protected readonly read = computed(() => this.changes.hasValue());

  /** The fold's changes, once read; undefined before. */
  protected readonly answer = computed(() =>
    this.changes.hasValue() ? this.changes.value() : undefined,
  );

  /** What the template marks while an answer is not there: an entity without a field. */
  protected readonly noChanges: Partial<ReleaseChanges> = {};
  protected readonly noDependencyChanges: Partial<ReleaseDependencyChanges> = {};
  protected readonly noDiff: Partial<FileDiff> = {};

  protected readonly changesState = computed(() => loadState(this.changes));

  /** What the fold's dependency bumps moved, read once per fold. A failure shows nothing. */
  protected readonly dependencyChanges = qitsResource(RELEASE_DEPENDENCY_CHANGES, () => {
    const address = this.address();
    this.fold();
    return address && { ...address };
  });

  /** The dependency changes, once read; undefined before, or when the read failed. */
  protected readonly dependencyAnswer = computed(() =>
    this.dependencyChanges.hasValue() ? this.dependencyChanges.value() : undefined,
  );

  /** The dependencies moved in the chosen file, when it is a manifest a bump moved. */
  private readonly manifestMoves = computed(() =>
    this.pin() ? [] : manifestDependencies(this.dependencyAnswer(), this.path()),
  );

  /** The manifest whose text diff was asked for instead of its dependency changes; `''` for none. */
  protected readonly textDiffOf = signal('');

  /** The chosen manifest's dependency changes are shown, not its diff. */
  protected readonly dependencyView = computed(
    () => this.manifestMoves().length > 0 && this.textDiffOf() !== this.path(),
  );

  /** The chosen manifest's text diff is shown in place of its dependency changes. */
  protected readonly textDiffShown = computed(
    () => this.manifestMoves().length > 0 && this.textDiffOf() === this.path(),
  );

  /** Why a chosen manifest shows no dependency changes: the read's `detail`, when it named none. */
  protected readonly dependencyNote = computed(() => {
    const answer = this.dependencyAnswer();
    return (
      !this.pin() && isManifestPath(this.path()) && !answer?.dependencies.length && !!answer?.detail
    );
  });

  protected readonly files = computed<readonly ChangedFile[]>(() => [
    ...(this.answer()?.files ?? []),
    ...this.pages.more(),
  ]);

  private readonly counts = computed(() => countByFilter(this.files()));

  /**
   * The files listed: as the address asks, else those like the file it names, else the source
   * changes, or the generated files when nothing else changed.
   */
  protected readonly filter = computed((): FileFilter => {
    const { path, filter } = this.asked();
    if (filter) return filter;
    if (path) return this.wantedPin() ? 'source' : fileKind(path);
    const counts = this.counts();
    if (counts.source || this.pages.reading()) return 'source';
    return counts.screenshots ? 'screenshots' : counts.pages ? 'pages' : 'source';
  });

  /** The filters with something to show, each as its address; none while all files are source. */
  protected filters() {
    return this.filterLinks();
  }

  private readonly filterLinks = computed(() => {
    const counts = this.counts();
    const shown = this.filter();
    if (counts.source === counts.all && shown === 'source') return undefined;
    const path = this.asked().path;
    return FILE_FILTERS.filter(({ key }) => counts[key] || key === shown).map((option) => ({
      ...option,
      count: counts[option.key],
      query: {
        files: option.key,
        // The open file stays open where it is listed.
        path: path && (option.key === 'all' || option.key === fileKind(path)) ? path : null,
      },
    }));
  });

  protected readonly pictureCounts = computed(() => {
    const pages = this.filter() === 'pages';
    const counts = changeCounts(this.files(), pages ? 'pages' : 'screenshots');
    return counts && `${pages ? 'Frozen pages' : 'Screenshots'}: ${counts}`;
  });

  /** The submodule pins the fold moves, by path. */
  private readonly gitlinks = computed(
    () =>
      new Map(
        this.files().flatMap((file) =>
          file.submodule ? [[file.path ?? '', file.submodule] as const] : [],
        ),
      ),
  );

  /** The chosen pin, when the chosen path is one. */
  protected readonly pin = computed(() => this.gitlinks().get(this.path()) ?? null);

  /** The expandable pin the chosen path is, or lies under. */
  private readonly wantedPin = computed(() => gitlinkOf(this.path(), this.gitlinks()));

  /** Each pin asked for, by `<fold>#<gitlink>`: its two pins and the sibling's commits. */
  private readonly pins = new ResourceFamily(SUBMODULE_CHANGES, this.injector);

  /** The read of `gitlink`'s pin move in the current fold, once asked for. */
  private pinRead(gitlink: string): QitsResourceRef<SubmoduleChanges> | undefined {
    return this.pins.get(`${this.fold()}#${gitlink}`);
  }

  /** Each expandable pin's expansion that has been read, by path. */
  private readonly expansions = computed(() => {
    const found = new Map<string, SubmoduleChanges>();
    for (const [gitlink, ref] of this.gitlinks()) {
      if (ref.detail) continue;
      const read = this.pinRead(gitlink);
      const value = read?.hasValue() ? read.value() : undefined;
      if (value) found.set(gitlink, value);
    }
    return found;
  });

  /** The wanted pin's expansion, once read. */
  protected readonly expansion = computed(() => {
    const gitlink = this.wantedPin();
    const read = gitlink ? this.pinRead(gitlink) : undefined;
    return read?.hasValue() ? read.value() : undefined;
  });

  /** How the wanted pin's read stands, as its spinner shows it. */
  protected readonly expansionState = computed(() => this.pinState());

  private pinState() {
    const gitlink = this.wantedPin();
    const read = gitlink ? this.pinRead(gitlink) : undefined;
    return read ? loadState(read) : 'loading';
  }

  protected readonly pinOld = computed(() => this.expansion()?.oldSha ?? this.pin()?.oldSha);
  protected readonly pinNew = computed(() => this.expansion()?.newSha ?? this.pin()?.newSha);

  protected readonly entries = computed<readonly ChangeEntry[]>(() => {
    const filter = this.filter();
    const files = this.files();
    const listed =
      filter === 'all' ? files : files.filter((file) => fileKind(file.path) === filter);
    const rows = changeRows(listed, this.expansions());
    // Among other files a generated one keeps its path; among its like it has its name.
    return withBaselineLabels(
      filter === 'screenshots' || filter === 'pages' ? namedRows(rows) : rows,
    );
  });

  /** The pictures of the list, in its order. */
  private readonly pictures = computed(() =>
    this.entries().flatMap(({ path }) => (path && isShownAsPicture(path) ? [path] : [])),
  );

  /** Where the open picture stands among them; null when it is not listed. */
  protected readonly place = computed(() => {
    const pictures = this.pictures();
    const at = pictures.indexOf(this.path());
    if (at < 0) return null;
    return {
      number: at + 1,
      count: pictures.length,
      previous: pictures[at - 1],
      next: pictures[at + 1],
    };
  });

  /** The open picture's name as a person reads it, where its path gives one. */
  protected readonly named = computed(() => generatedName(this.repoPath()));

  protected readonly stepClass =
    'h-7 cursor-pointer rounded-md border border-line-strong bg-surface px-2 text-xs font-semibold text-fg-soft hover:bg-surface-muted hover:text-fg aria-disabled:cursor-default aria-disabled:opacity-60';

  private readonly list = viewChild<ElementRef<HTMLElement>>('list');

  /** A file inside an expanded pin, as (pin, file); null for the fold's own files. */
  private readonly hoisted = computed(() => hoistedFile(this.path(), this.expansions()));

  /** The chosen path in the repository holding it: inside a pin, relative to the submodule. */
  protected readonly repoPath = computed(() => this.hoisted()?.file ?? this.path());

  /**
   * The image the chosen file stands for when it is a baseline reference (qits-3013), as the
   * heading names it (under its pin's path inside one); null otherwise.
   */
  protected readonly baseline = computed(() => {
    const image = baselinePicturePath(this.repoPath());
    const inside = this.hoisted();
    return image && inside ? `${inside.gitlink}/${image}` : image;
  });

  protected readonly hint = baselineHint;

  protected readonly inChangeSet = computed(() => {
    const path = this.path();
    return this.files().some((file) => file.path === path) || !!this.hoisted();
  });

  /** Where the chosen path is now, when the fold renamed that file. */
  protected readonly renamedTo = computed(() => {
    const path = this.path();
    return this.files().find((file) => file.changeType === 'RENAMED' && file.oldPath === path)
      ?.path;
  });

  /**
   * A chosen manifest waits for the dependency read, which decides whether its dependency changes
   * or its diff are shown; any other file does not.
   */
  private readonly dependenciesKnown = computed(
    () => !isManifestPath(this.path()) || !this.dependencyChanges.isLoading(),
  );

  /**
   * The chosen path is a file to draw as a patch: known to the fold, no pin, no image, and no
   * manifest whose dependency changes are shown instead.
   */
  private readonly patchable = computed(() => {
    const path = this.path();
    return (
      !!path &&
      !this.pin() &&
      this.inChangeSet() &&
      !isShownAsPicture(this.repoPath()) &&
      this.dependenciesKnown() &&
      !this.dependencyView()
    );
  });

  /** The chosen file's patch in the fold, when it is one of the fold's own files. */
  private readonly releaseDiff = qitsResource(RELEASE_FILE_DIFF, () => {
    const address = this.address();
    const path = this.path();
    this.fold();
    return this.patchable() && !this.hoisted() && address
      ? { ...address, query: { ...address.query, path } }
      : undefined;
  });

  /** The chosen file's patch inside a pin, when it lies under one. */
  private readonly submoduleDiff = qitsResource(SUBMODULE_FILE_DIFF, () => {
    const address = this.address();
    const inside = this.hoisted();
    this.fold();
    return this.patchable() && inside && address
      ? { ...address, query: { ...address.query, path: inside.gitlink, file: inside.file } }
      : undefined;
  });

  /** The patch's read, while one is drawn: the fold's file, or a file inside a pin. */
  protected readonly diffRead = computed(() => {
    if (!this.patchable()) return undefined;
    return this.hoisted() ? this.submoduleDiff : this.releaseDiff;
  });

  /** The chosen file's patch, once read; undefined before. */
  protected readonly diffAnswer = computed((): FileDiff | undefined => {
    const read = this.diffRead();
    return read?.hasValue() ? read.value() : undefined;
  });

  /** The chosen file is not among those read, and more are on their way. */
  private mayFollow(): boolean {
    return !!this.path() && !this.inChangeSet() && this.pages.reading();
  }

  /** The patch's spinner: nothing to wait for while no patch is asked for. */
  protected readonly diffState = computed(() => {
    if (this.mayFollow()) return 'loading';
    const read = [this.releaseDiff, this.submoduleDiff].find((diff) => diff.status() !== 'idle');
    if (read) return loadState(read);
    return this.dependenciesKnown() ? 'loaded' : 'loading';
  });

  /** The fold the files, and so the patch, are of; `''` until they are read. */
  private readonly shownFold = computed(() => this.answer()?.mergedSha ?? '');

  /** The chosen path when threads can be on it: the fold's own file, no pin and not inside one. */
  private readonly ownPath = computed(() =>
    this.read() && !this.pin() && !this.wantedPin() ? this.path() : '',
  );

  /** The chosen file's threads, once its patch is read or known not to be drawn. */
  protected readonly fileThreads = computed((): FileThreads => {
    const threads = this.threads();
    const path = this.ownPath();
    if (!path || !threads?.hasValue() || this.diffState() === 'loading') return NO_THREADS;
    const patch = this.diffAnswer()?.diff ?? '';
    return threadsOnFile(
      threads.value()?.threads ?? [],
      path,
      this.shownFold(),
      shownNewLines(patch),
    );
  });

  protected threadsUnder(line: number): readonly ReviewThread[] {
    return this.fileThreads().inline.get(line) ?? [];
  }

  /**
   * Lines can be chosen: a comment on them would be taken, on the fold the patch is of. This,
   * `range` and `belowLines` are state of the viewer, no value of the patch it shows, so they are
   * methods, which `qits/data-through-fields` reads as such.
   */
  protected selectable(): boolean {
    return (
      !!this.ownPath() &&
      takesComments(this.request()) &&
      !!this.threads()?.hasValue() &&
      !!this.shownFold() &&
      this.shownFold() === this.fold()
    );
  }

  /** The file on show, as what is written about it is kept by. */
  private readonly fileKey = computed(() => `${this.request().qualifiedId ?? ''}#${this.path()}`);

  /** What is typed about the file: a new one for another file. */
  protected readonly draft = linkedSignal({
    source: this.fileKey,
    computation: () => threadDraft(),
  }).asReadonly();

  /** The range as chosen on this file and fold. */
  private readonly chosen = linkedSignal<string, DiffRange | null>({
    source: () => `${this.fileKey()}#${this.fold()}#${this.shownFold()}`,
    computation: () => null,
  });

  /** The chosen range, while lines can be chosen. */
  protected range(): DiffRange | null {
    return this.selectable() ? this.chosen() : null;
  }

  /** The lines the address names. */
  protected marked(): DiffRange | null {
    return this.markedLines();
  }

  private readonly markedLines = computed((): DiffRange | null => {
    const { path, lines } = this.asked();
    return path && lines ? { start: lines.startLine, end: lines.endLine } : null;
  });

  protected readonly anchor = computed((): AskedAnchor | undefined => {
    const range = this.range();
    return range ? { path: this.path(), lineStart: range.start, lineEnd: range.end } : undefined;
  });

  /** The lines something is drawn under: threads, and the box that starts one. */
  protected belowLines(): ReadonlySet<number> {
    return this.drawnUnder();
  }

  private readonly drawnUnder = computed((): ReadonlySet<number> => {
    const range = this.range();
    return new Set([...this.fileThreads().inline.keys(), ...(range ? [range.end] : [])]);
  });

  /**
   * The chosen image and where each side is read: the fold's file in the request's repository at
   * `base` and `mergedSha`, a file inside a pin in the sibling, a repository of the
   * same project, at the two pins (no side when the pin names no such repository). Null for anything
   * that is not an image, or until the list naming it is read.
   */
  private readonly imageChange = computed(() => {
    const path = this.path();
    if (!isShownAsPicture(this.repoPath()) || this.pin()) return null;
    const inside = this.hoisted();
    if (inside) {
      const moved = this.expansions().get(inside.gitlink);
      const file = moved?.files?.find((entry) => entry.path === inside.file);
      const sibling = repositoryRef(this.slug(), moved?.repositoryName);
      return file ? this.planned(file, sibling, moved?.oldSha, moved?.newSha) : null;
    }
    const set = this.answer();
    const file = this.files().find((entry) => entry.path === path);
    return file ? this.planned(file, this.repository(), set?.base, set?.mergedSha) : null;
  });

  /** The chosen image's sides, as `ui-image-diff` draws them; null when no image is chosen. */
  protected readonly image = computed(() => {
    const change = this.imageChange();
    if (!change) return null;
    return {
      changeType: change.changeType,
      before: this.pictureReads.side(change.reads.before),
      after: this.pictureReads.side(change.reads.after),
    };
  });

  protected readonly lede = computed(() => changesLede(this.answer(), this.files()));
  protected readonly ledeMark = { derived: ['files', 'total', 'base', 'baseTag'] } as const;

  constructor() {
    this.keepChosenInSight();
    this.goToMarkedLines();
    // A pin's read and an image's bytes are kept by key, so they start here, outside a reactive
    // context; the computeds read them by key.
    effect(() => {
      const address = this.address();
      const fold = this.fold();
      const gitlink = this.wantedPin();
      const image = this.patchableImage();
      untracked(() => {
        if (!address) return;
        if (gitlink) {
          this.pins.read(`${fold}#${gitlink}`, {
            ...address,
            query: { ...address.query, path: gitlink },
          });
        }
        // An image is read as bytes, never as a diff.
        for (const read of [image?.reads.before, image?.reads.after]) {
          if (read) this.pictureReads.start(read);
        }
      });
    });
  }

  /** The chosen image to read, once the file is known to the fold and is no pin. */
  private readonly patchableImage = computed(() =>
    this.inChangeSet() && !this.pin() ? this.imageChange() : null,
  );

  private planned(
    file: ImageChange,
    repository: AskedRepository | null | undefined,
    before: string | null | undefined,
    after: string | null | undefined,
  ) {
    return { changeType: file.changeType, reads: imageReads(file, repository, before, after) };
  }

  /** Takes the next range, unless a comment on the present one is being sent. */
  protected choose(range: DiffRange): void {
    const draft = this.draft();
    if (draft.writing()) return;
    const opens = !this.range();
    draft.refolded.set(false);
    this.chosen.set(range);
    // A longer range leaves the focus on the pressed line, from where it can grow on.
    if (opens) this.focusNext('app-release-thread-start textarea');
  }

  /** Closes the box: its thread was started. */
  protected close(): void {
    const end = this.range()?.end;
    this.chosen.set(null);
    if (end) this.focusNext(`[data-new-line][aria-label="Comment on line ${end}"]`);
  }

  /** Closes the box and drops what was typed. */
  protected cancel(): void {
    const draft = this.draft();
    draft.body.set('');
    draft.failure.set(null);
    this.close();
  }

  /** Focuses what `selector` finds once the change under way is drawn. */
  private focusNext(selector: string): void {
    afterNextRender(
      { read: () => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus() },
      { injector: this.injector },
    );
  }

  protected open(path: string, replaceUrl = false): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { path, lines: null },
      queryParamsHandling: 'merge',
      replaceUrl,
    });
  }

  /** Goes to the picture before or after; the browser's Back leaves the pictures at once. */
  protected step(path: string | undefined): void {
    if (path) this.open(path, true);
  }

  /** The arrow keys do what Previous and Next do, unless they mean something else where they go. */
  protected onArrow(event: Event, by: -1 | 1): void {
    const { defaultPrevented, repeat, altKey, ctrlKey, metaKey, shiftKey } = event as KeyboardEvent;
    if (defaultPrevented || repeat || altKey || ctrlKey || metaKey || shiftKey) return;
    const target = event.target as HTMLElement;
    if (target !== document.body && !this.host.nativeElement.contains(target)) return;
    if (target.closest('input, textarea, select, [contenteditable]')) return;
    const at = this.image() && this.place();
    const next = at && (by < 0 ? at.previous : at.next);
    if (!next) return;
    event.preventDefault();
    this.step(next);
  }

  /** Brings the reader to the marked lines, once per address, as soon as the diff has them. */
  private goToMarkedLines(): void {
    let gone = '';
    afterRenderEffect(() => {
      const lines = this.markedLines();
      const key = lines ? `${this.path()}#${lines.start}-${lines.end}` : '';
      if (!key) gone = '';
      if (key === gone || !this.diffAnswer()) return;
      const line = this.host.nativeElement.querySelector<HTMLElement>('[data-marked]');
      if (!line) return;
      gone = key;
      line.scrollIntoView?.({ block: 'center' });
      line.focus({ preventScroll: true });
    });
  }

  /** Scrolls the list, and only it, to the chosen file once per choice. */
  private keepChosenInSight(): void {
    let placed = '';
    afterRenderEffect(() => {
      const path = this.path();
      this.entries();
      const box = this.list()?.nativeElement;
      if (path === placed || !box) return;
      const row = box.querySelector<HTMLElement>('button[aria-current="true"]');
      if (!row) return;
      placed = path;
      const top = row.getBoundingClientRect().top - box.getBoundingClientRect().top;
      const below = top + row.offsetHeight - box.clientHeight;
      if (top < 0 || below > 0) box.scrollTop += top - box.clientHeight / 2;
    });
  }
}
