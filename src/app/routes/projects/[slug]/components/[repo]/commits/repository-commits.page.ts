import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  linkedSignal,
  PLATFORM_ID,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import {
  exit,
  outcomes,
  QitsApiError,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
  QitsTriggers,
  type QitsDomainEvent,
} from '@qits/angular';
import { repositoryNamed } from '$core/repositories/repository-named';
import { asBranches } from '$core/code/code';
import { REPOSITORY_BRANCHES } from '$core/code/code.operations';
import type { BranchCommit, BranchCommits } from '$core/code/history.consumes';
import { BRANCH_COMMITS } from '$core/code/history.operations';
import { SelectedProject } from '$core/projects/selected-project';
import { PROJECT_REPOSITORY_PAGE } from '$core/repositories/repository-records.operations';
import { layoutGraph } from '$core/release-requests/commit-graph';
import { movesWrapper } from '$core/repositories/wrapper-commits';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import {
  COMMIT_CARD,
  CommitGraphView,
  type GraphEntry,
} from '$ui/components/commit-graph/commit-graph';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';
import { rereadAfterFollowLag } from '$core/events/reread-after-follow-lag';
import { githostRefusal } from '$core/githost/githost-refusal';
import {
  githostAddress,
  namesRepository,
  repositoryRef,
  sameRepository,
} from '$core/repositories/repository-ref';

/** How many commits are drawn at first, and how many more each time. */
const STEP = 100;

/**
 * A branch's commits, at `/projects/<slug>/components/<repo>/commits?branch=<name>` (qits-3051, the
 * Commits page of qits-githost-frontend): on the default branch the whole history, on any other
 * only the commits its parent does not hold yet. No `?branch=` is the default branch. The commits
 * are a graph of cards (`ui-commit-graph`), the newest `STEP` first and older ones on request. A card
 * shows the commit's short sha, message, author and date (the time and how many files it touches in
 * its tooltip), and opens its own page (`open-repository-commit`); Files opens the Code page at the branch (`open-repository-code`), and
 * the Branch select another branch's commits (`pick-commits-branch`).
 *
 * Reads, in the browser only, each through its own `qitsResource`: the project's repositories
 * (`PROJECT_REPOSITORY_PAGE`, for the repository's id), its branches from qits-githost
 * (`REPOSITORY_BRANCHES`) and the branch's commits, also from qits-githost (`BRANCH_COMMITS`; from
 * qits-projects' mirror before qits-3387). A cut list (`truncated`) says so under the lede; a
 * refused read says the githost's reason (`githostRefusal`).
 *
 * Staleness (qits-1270): `SCMPublishCommit` naming the repository → its branches and the commits;
 * a wrapper commit → the project's repositories. Refresh reads them all again.
 */
@Component({
  selector: 'app-repository-commits-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommitGraphView,
    EmptyText,
    LoadFailure,
    NgTemplateOutlet,
    PageLayoutComponent,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    QitsTriggers,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Commits" [actions]="actions">
        <ui-load-failure
          message="This project’s repositories could not be read."
          [class.hidden]="repositoriesState() !== 'error'"
          (retry)="repositories.reload()"
        />
        @if (unknown()) {
          <p class="m-0 px-3 py-8 text-center text-sm text-fg-muted" data-unknown>
            This project has no repository {{ repo() }}.
          </p>
        }
        @if (notOnHost()) {
          <p class="m-0 px-3 py-8 text-center text-sm text-fg-muted" data-not-on-host>
            The git host does not hold {{ repo() }} yet. It may still be being set up.
          </p>
        }
        <ui-load-failure
          message="This repository’s branches could not be read."
          [class.hidden]="branchesState() !== 'error' || notOnHost()"
          (retry)="branches.reload()"
        />
        <ui-spinner
          [state]="pageState()"
          class="min-h-32"
          [class.hidden]="pageState() === 'error' || unknown()"
          [qitsEntityList]="branches"
        >
          @let branchesRead = described();
          @if (empty()) {
            <p
              class="m-0 px-3 py-8 text-center text-sm text-fg-muted"
              [fieldOf]="branchesRead"
              qitsField="branches"
              data-empty
            >
              Nothing has been pushed to {{ repo() }} yet.
            </p>
          } @else {
            <div class="mb-4 flex flex-wrap items-center gap-3">
              <label class="flex items-center gap-2 text-sm text-fg-soft">
                Branch
                <select
                  aria-label="Branch"
                  class="h-8 max-w-72 rounded-md border border-line bg-surface px-2 font-mono text-sm text-fg"
                  [qitsTriggers]="[picking.branch]"
                  [fieldOf]="branchesRead"
                  [qitsField]="marks.branches"
                  (change)="pickBranch(selectValue($event))"
                >
                  @for (option of branchChoices(); track option) {
                    <option [value]="option" [selected]="option === branch()">{{ option }}</option>
                  }
                </select>
              </label>
              <a
                class="rounded-md border border-line bg-surface px-3 py-1 text-sm font-semibold text-fg no-underline hover:bg-surface-muted"
                [qitsExit]="toCode.files"
                [exitParams]="{ slug: slug(), repo: repo() }"
                [exitQueryParams]="{ branch: branch() || null }"
                [exitCurrent]="null"
                data-to-code
                >Files</a
              >
            </div>
            <ui-load-failure
              [message]="commitsFailure()"
              [class.hidden]="commitsState() !== 'error'"
              (retry)="commits.reload()"
            />
            <ui-spinner
              [state]="commitsState()"
              class="min-h-32"
              [class.hidden]="commitsState() === 'error'"
              [class.invisible]="pageState() !== 'loaded'"
              [qitsEntityList]="commits"
            >
              @let commitLog = log();
              <p
                class="mt-0 mb-3 text-sm text-fg-soft"
                [class.invisible]="commitsState() !== 'loaded'"
                [fieldOf]="commitLog"
                [qitsField]="marks.lede"
                data-lede
              >
                {{ lede() }}
              </p>
              <p
                class="mt-0 mb-3 text-xs text-fg-muted"
                [class.hidden]="!commitLog.truncated"
                [fieldOf]="commitLog"
                qitsField="truncated"
                data-truncated
              >
                The list was cut: the git host gives at most 1000 commits.
              </p>
              @for (shownBranch of [branch()]; track shownBranch) {
                <ui-commit-graph
                  [graph]="graph()"
                  [entries]="entries()"
                  [scrolled]="true"
                  [cardFrame]="commitLink"
                  [project]="slug()"
                />
              }
              <ng-template #commitLink let-entry let-body="body" let-colour="colour">
                @if (commitOf().get(entry.hash); as commit) {
                  <div class="size-full" [qitsEntity]="commit" entityKey="hash">
                    <a
                      class="border-line text-fg no-underline"
                      [class]="look"
                      [style.border-left-color]="colour"
                      draggable="false"
                      [qitsExit]="opening.commit"
                      [exitParams]="{ slug: slug(), repo: repo(), sha: entry.hash }"
                      [exitQueryParams]="{ branch: branch() || null }"
                      [fieldOf]="commit"
                      [qitsField]="marks.card"
                    >
                      <ng-container [ngTemplateOutlet]="body" />
                    </a>
                  </div>
                }
              </ng-template>
              @if (older(); as count) {
                <button
                  type="button"
                  class="mt-3 cursor-pointer rounded-md border border-line bg-surface px-3 py-1 text-sm font-semibold text-fg hover:bg-surface-muted"
                  (click)="shown.set(shown() + step)"
                >
                  Show {{ count < step ? count : step }} older of {{ count }}
                </button>
              }
              @if (!entries().length) {
                <p
                  uiEmptyText
                  class="m-0 px-3 py-8 text-center text-sm text-fg-muted"
                  data-no-commits
                >
                  No commits here: everything on this branch is already on its parent.
                </p>
              }
            </ui-spinner>
          }
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class RepositoryCommitsPage {
  private readonly selected = inject(SelectedProject);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly route = inject(ActivatedRoute);

  private readonly paramMap = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  private readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  /** The address's repository name. */
  protected readonly repo = computed(() => this.paramMap().get('repo') ?? '');

  /** The open project's slug. */
  protected readonly slug = computed(
    () => this.selected.slug() ?? this.paramMap().get('slug') ?? '',
  );

  /** The data marks of what the page computes from its reads (qits-2141). */
  protected readonly marks = {
    branches: { derived: ['branches', 'defaultBranch'] },
    lede: { derived: ['branch', 'parent', 'commits'] },
    card: { derived: ['shortHash', 'message', 'author', 'date', 'files', 'parents'] },
  } as const;

  /** The Branch select: another branch's commits. */
  protected readonly picking = outcomes('pick-commits-branch', {
    branch: exit('projects/:slug/components/:repo/commits'),
  });

  /** Files: the Code page at the branch. */
  protected readonly toCode = outcomes('open-repository-code', {
    files: exit('projects/:slug/components/:repo/code'),
  });

  /** A commit: its own page. */
  protected readonly opening = outcomes('open-repository-commit', {
    commit: exit('projects/:slug/components/:repo/commits/:sha'),
  });

  private readonly projectSlug = computed(() =>
    this.browser ? this.selected.project()?.slug : undefined,
  );

  /** The open project's repositories, where the address's name is found. */
  protected readonly repositories = qitsResource(
    PROJECT_REPOSITORY_PAGE,
    () => {
      const project = this.projectSlug();
      return project ? { path: { project } } : undefined;
    },
    {
      refreshOn: {
        names: ['SCMPublishCommit'],
        when: (event) => this.commitsToWrapper(event),
      },
    },
  );

  /** Staleness: repositories once more after the githost's follow lag (qits-3387). */
  private readonly repositoriesFollowLag = rereadAfterFollowLag(this.repositories, {
    names: ['SCMPublishCommit'],
    when: (event) => this.commitsToWrapper(event),
  });

  private readonly repositoryAnswer = computed(() =>
    this.repositories.hasValue() ? this.repositories.value() : undefined,
  );

  /** The address's repository, once the project's repositories are read. */
  private readonly found = computed(() =>
    repositoryNamed(this.repositoryAnswer()?.entries ?? [], this.repo()),
  );

  /** How the git host is asked for it: its name and the project's slug (qits-4946). */
  private readonly address = computed(() => {
    const ref = this.ref();
    return ref ? githostAddress(ref) : undefined;
  });
  private readonly ref = computed(() => repositoryRef(this.projectSlug(), this.found()?.name), {
    equal: sameRepository,
  });

  protected readonly unknown = computed(() => !!this.repositoryAnswer() && !this.found());

  /** The branches, read again after a push to the repository. */
  protected readonly branches = qitsResource(REPOSITORY_BRANCHES, this.address, {
    refreshOn: { names: ['SCMPublishCommit'], when: (event) => this.names(event) },
  });

  protected readonly described = computed(() =>
    asBranches(this.branches.hasValue() ? this.branches.value() : undefined),
  );

  /** The branch shown: the query's, else the default branch once known. */
  protected readonly branch = computed(
    () => this.query().get('branch') || this.described().defaultBranch || '',
  );

  /** The select's branches, the shown one first when it is not among them. */
  protected readonly branchChoices = computed(() => {
    const branches = this.described().branches ?? [];
    const branch = this.branch();
    return branch && !branches.includes(branch) ? [branch, ...branches] : branches;
  });

  /** The branch's commits, read again after a push to the repository. */
  protected readonly commits = qitsResource(
    BRANCH_COMMITS,
    () => {
      const address = this.address();
      const branch = this.branch();
      return address && branch && !this.empty()
        ? { path: address.path, query: { ...address.query, branch } }
        : undefined;
    },
    { refreshOn: { names: ['SCMPublishCommit'], when: (event) => this.names(event) } },
  );

  protected readonly log = computed(
    (): Partial<BranchCommits> =>
      (this.commits.hasValue() ? this.commits.value() : undefined) ?? {},
  );

  /** How many commits are drawn: the newest `STEP`, more on request, from the start per branch. */
  protected readonly step = STEP;
  protected readonly shown = linkedSignal<string, number>({
    source: this.branch,
    computation: () => STEP,
  });
  private readonly drawn = computed(() =>
    (this.log().commits ?? []).filter((commit) => !!commit.hash).slice(0, this.shown()),
  );
  protected readonly older = computed(() =>
    Math.max(0, (this.log().commits?.length ?? 0) - this.shown()),
  );
  protected readonly look = COMMIT_CARD;
  protected readonly commitOf = computed(
    () => new Map(this.drawn().map((commit) => [commit.hash ?? '', commit])),
  );
  protected readonly graph = computed(() =>
    layoutGraph(
      this.drawn().map(({ hash, parents }) => ({ hash: hash ?? '', parents: parents ?? [] })),
    ),
  );
  protected readonly entries = computed(() =>
    this.drawn().map((commit): GraphEntry => ({
      hash: commit.hash ?? '',
      shortHash: commit.shortHash ?? '',
      subject: this.subject(commit),
      author: commit.author ?? '',
      when: (commit.date ?? '').slice(0, 10),
      title: `${this.dateOf(commit)}, ${this.filesOf(commit)}`,
    })),
  );

  /** What the list is, said from the answer's own `parent`. */
  protected readonly lede = computed(() => {
    const log = this.log();
    const count = log.commits?.length ?? 0;
    const commits = `${count} ${count === 1 ? 'commit' : 'commits'}`;
    return log.parent
      ? `${commits} on ${log.branch} not yet on ${log.parent}.`
      : `The whole history of ${log.branch}: ${commits}.`;
  });

  protected readonly empty = computed(
    () => this.branches.hasValue() && (this.described().branches ?? []).length === 0,
  );

  protected readonly notOnHost = computed(() => {
    if (this.branches.status() !== 'error') return false;
    const error = this.branches.error();
    return error instanceof QitsApiError && error.status === 404;
  });

  protected readonly repositoriesState = computed((): LoadState => loadState(this.repositories));
  protected readonly branchesState = computed((): LoadState => loadState(this.branches));
  protected readonly commitsState = computed((): LoadState => loadState(this.commits));

  /** Why the commits could not be read, with the githost's reason when it gave one. */
  protected readonly commitsFailure = computed(() => {
    const reason = githostRefusal(this.commits.error());
    return `This branch’s commits could not be read.${reason ? ` ${reason}` : ''}`;
  });

  protected readonly pageState = computed((): LoadState => {
    const repositories = this.repositoriesState();
    if (repositories !== 'loaded') return repositories;
    return this.notOnHost() ? 'error' : this.branchesState();
  });

  protected readonly actions: readonly Action[] = [
    {
      label: 'Refresh',
      variant: 'muted',
      callback: () => {
        this.repositories.reload();
        this.branches.reload();
        this.commits.reload();
      },
    },
  ];

  protected pickBranch(branch: string): void {
    if (!branch || branch === this.branch()) return;
    void this.picking.branch.go(
      { slug: this.slug(), repo: this.repo() },
      { queryParams: { branch } },
    );
  }

  protected selectValue(event: Event): string {
    return (event.target as HTMLSelectElement).value;
  }

  /** A commit message's first line. */
  private subject(commit: BranchCommit): string {
    return (commit.message ?? '').split('\n')[0];
  }

  /** `2026-08-25 14:12` out of git's ISO date: enough to place a commit. */
  private dateOf(commit: BranchCommit): string {
    const date = commit.date ?? '';
    return date.length >= 16 ? date.slice(0, 16).replace('T', ' ') : date;
  }

  private filesOf(commit: BranchCommit): string {
    const count = commit.files?.length ?? 0;
    return `${count} ${count === 1 ? 'file' : 'files'}`;
  }

  private names(event: QitsDomainEvent): boolean {
    return namesRepository(event, this.found());
  }

  /** Whether a commit is to the wrapper's main branch, as the repositories read names them. */
  private commitsToWrapper(event: QitsDomainEvent): boolean {
    return movesWrapper(event, this.repositoryAnswer());
  }
}
