import { isPlatformBrowser } from '@angular/common';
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
import {
  asBranches,
  asFile,
  asTags,
  asTree,
  branchOptions,
  codeRev,
  fileLines,
  requestedRev,
  revOf,
  revQuery,
  revValue,
  tagOptions,
  unrenderable,
  type CodeRev,
} from '$core/code/code';
import {
  REPOSITORY_BRANCHES,
  REPOSITORY_FILE,
  REPOSITORY_TAGS,
  REPOSITORY_TREE,
} from '$core/code/code.operations';
import { parseRange } from '$core/code/line-range';
import { ancestorDirs, buildTree, flatten, type TreeRow } from '$core/code/tree-model';
import { SelectedProject } from '$core/projects/selected-project';
import { PROJECT_REPOSITORY_PAGE } from '$core/repositories/repository-records.operations';
import { movesWrapper } from '$core/repositories/wrapper-commits';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { FileTree } from '$ui/components/file-tree/file-tree';
import { FileView } from '$ui/components/file-view/file-view';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';
import { rereadAfterFollowLag } from '$core/events/reread-after-follow-lag';
import {
  githostAddress,
  namesRepository,
  repositoryRef,
  sameRepository,
} from '$core/repositories/repository-ref';

/**
 * A repository's committed files, at `/projects/<slug>/components/<repo>/code` (qits-3051, the
 * Code page of qits-githost-frontend, which no backend serves any more): the tree at a rev on the
 * left, the chosen file on the right (below it on a narrow screen).
 *
 * The address is the state: the rev is `?branch=`, `?tag=` or `?commit=` (none is the default
 * branch), the file `?path=`, and its marked lines `?lines=12-20`. A tag is asked for as
 * `refs/tags/<tag>`, so a tag that shares a branch's name is still the tag. The Rev select lists
 * the branches and the tags, and keeps the shown rev when no list holds it (a commit, a deleted
 * branch). Commits opens the branch's commits (`open-repository-commits`).
 *
 * Reads, in the browser only, each through its own `qitsResource`: the project's repositories
 * (`PROJECT_REPOSITORY_PAGE`, where the address's name gives the repository's id), and from
 * qits-githost by that id its branches (`REPOSITORY_BRANCHES`), its tags (`REPOSITORY_TAGS`), the
 * tree at the rev (`REPOSITORY_TREE`) and the chosen file (`REPOSITORY_FILE`). A tags read that
 * fails leaves the select with the branches alone. A 404 on the branches is a repository the git
 * host does not hold yet; on the tree, a rev that does not exist, with a way to the default branch.
 *
 * Staleness (qits-1270): `SCMPublishCommit` naming the repository → the branches and the tree (a
 * push moves a branch); `SCMPublishTag` naming it → the tags; a wrapper commit → the project's
 * repositories. A file at a commit never changes. Refresh reads them all again.
 */
@Component({
  selector: 'app-repository-code-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    EmptyText,
    FileTree,
    FileView,
    LoadFailure,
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
    <div class="mx-auto max-w-[80rem] px-6 pt-8 pb-12">
      <app-page-layout title="Code" [actions]="actions">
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
                Rev
                <select
                  aria-label="Rev"
                  class="h-8 max-w-72 rounded-md border border-line bg-surface px-2 font-mono text-sm text-fg"
                  [qitsTriggers]="[picking.rev]"
                  [fieldOf]="branchesRead"
                  [qitsField]="marks.revs"
                  (change)="pickRev(selectValue($event))"
                >
                  <optgroup label="Branches">
                    @for (option of branchChoices(); track option.value) {
                      <option [value]="option.value" [selected]="option.value === shownValue()">
                        {{ option.label }}
                      </option>
                    }
                  </optgroup>
                  @if (tagChoices().length) {
                    <optgroup label="Tags" [qitsEntityList]="tags">
                      @for (option of tagChoices(); track option.value) {
                        <option [value]="option.value" [selected]="option.value === shownValue()">
                          {{ option.label }}
                        </option>
                      }
                    </optgroup>
                  }
                </select>
              </label>
              <a
                class="rounded-md border border-line bg-surface px-3 py-1 text-sm font-semibold text-fg no-underline hover:bg-surface-muted"
                [qitsExit]="toCommits.commits"
                [exitParams]="{ slug: slug(), repo: repo() }"
                [exitQueryParams]="{ branch: commitsBranch() }"
                [exitCurrent]="null"
                data-to-commits
                >Commits</a
              >
              <span
                class="font-mono text-xs text-fg-muted"
                [qitsEntityList]="tree"
                [fieldOf]="listing()"
                [qitsField]="marks.sha"
                data-commit
                >{{ shortSha() }}</span
              >
            </div>
            @if (missingRev()) {
              <div
                class="rounded-md border border-line bg-surface-muted px-3 py-3 text-sm"
                role="alert"
              >
                <p class="m-0 mb-2">
                  There is no <code class="font-mono">{{ rev().name }}</code> in this repository. It
                  may have been deleted, or the address mistyped.
                </p>
                <button
                  type="button"
                  class="cursor-pointer rounded-md border border-line bg-surface px-3 py-1 text-sm font-semibold text-fg hover:bg-surface-muted"
                  [qitsTriggers]="[picking.rev]"
                  (click)="pickRev('')"
                >
                  Go to the default branch
                </button>
              </div>
            } @else {
              <ui-load-failure
                message="The tree at this rev could not be read."
                [class.hidden]="treeState() !== 'error'"
                (retry)="tree.reload()"
              />
              <ui-spinner
                [state]="treeState()"
                class="min-h-32"
                [class.hidden]="treeState() === 'error'"
                [qitsEntityList]="tree"
              >
                @let shownTree = listing();
                <div class="grid gap-4 md:grid-cols-[minmax(14rem,20rem)_minmax(0,1fr)]">
                  <ui-file-tree
                    class="max-h-[40rem] overflow-auto rounded-md border border-line bg-surface p-1"
                    label="Repository files"
                    [rows]="rows()"
                    [selected]="path()"
                    [qitsTriggers]="[opening.file]"
                    [fieldOf]="shownTree"
                    [qitsField]="{ derived: ['paths'] }"
                    (openFile)="openFile($event)"
                    (toggleDir)="toggleDir($event)"
                  />
                  <section aria-label="File" [qitsEntityList]="file" data-file>
                    @if (!path()) {
                      <p class="m-0 px-3 py-8 text-center text-sm text-fg-muted" data-no-file>
                        Choose a file to see its contents.
                      </p>
                    } @else {
                      <ui-load-failure
                        [message]="'Could not read ' + path() + '.'"
                        [class.hidden]="fileState() !== 'error'"
                        (retry)="file.reload()"
                      />
                      <ui-spinner
                        [state]="fileState()"
                        class="min-h-24"
                        [class.hidden]="fileState() === 'error'"
                      >
                        @let shownFile = opened();
                        <h2
                          class="m-0 mb-2 font-mono text-sm font-semibold break-all text-fg"
                          [qitsEntity]="shownFile"
                          entityKey="path"
                          [fieldOf]="shownFile"
                          qitsField="path"
                        >
                          {{ shownFile.path }}
                        </h2>
                        @if (shownFile.binary) {
                          <p
                            class="m-0 text-sm text-fg-muted"
                            role="status"
                            [fieldOf]="shownFile"
                            [qitsField]="{ derived: ['binary', 'size'] }"
                          >
                            {{ unrenderable(shownFile.size) }}
                          </p>
                        } @else if (lines().length === 0) {
                          <p
                            uiEmptyText
                            class="m-0 text-sm text-fg-muted"
                            role="status"
                            [fieldOf]="shownFile"
                            [qitsField]="{ derived: ['content'] }"
                          >
                            This file is empty.
                          </p>
                        } @else {
                          <ui-file-view
                            [lines]="lines()"
                            [startLine]="range()?.startLine ?? null"
                            [endLine]="range()?.endLine ?? null"
                            [fieldOf]="shownFile"
                            [qitsField]="{ derived: ['content'] }"
                          />
                        }
                      </ui-spinner>
                    }
                  </section>
                </div>
              </ui-spinner>
            }
          }
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class RepositoryCodePage {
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
    revs: { derived: ['branches', 'defaultBranch'] },
    sha: { derived: ['commitSha'] },
  } as const;

  /** The rev the query names. */
  protected readonly rev = computed((): CodeRev => codeRev(this.query()));

  /** The open file's path, if any. */
  protected readonly path = computed(() => this.query().get('path') || null);

  /** The marked lines. */
  protected readonly range = computed(() => parseRange(this.query().get('lines')));

  /** The Rev select and the missing rev's way back: this page at another rev. */
  protected readonly picking = outcomes('pick-code-rev', {
    rev: exit('projects/:slug/components/:repo/code'),
  });

  /** A file in the tree: this page with that file open. */
  protected readonly opening = outcomes('open-code-file', {
    file: exit('projects/:slug/components/:repo/code'),
  });

  /** Commits: the branch's commits. */
  protected readonly toCommits = outcomes('open-repository-commits', {
    commits: exit('projects/:slug/components/:repo/commits'),
  });

  /** The open project's slug once it is known, in the browser only. */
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

  /** Whether the repositories are read and none has the address's name. */
  protected readonly unknown = computed(() => !!this.repositoryAnswer() && !this.found());

  /** The branches, read again after a push to the repository. */
  protected readonly branches = qitsResource(REPOSITORY_BRANCHES, this.address, {
    refreshOn: { names: ['SCMPublishCommit'], when: (event) => this.names(event) },
  });

  /** The tags, read again after a tag in the repository. */
  protected readonly tags = qitsResource(REPOSITORY_TAGS, this.address, {
    refreshOn: { names: ['SCMPublishTag'], when: (event) => this.names(event) },
  });

  /** The branches' answer, checked; empty until read. */
  protected readonly described = computed(() =>
    asBranches(this.branches.hasValue() ? this.branches.value() : undefined),
  );

  /** The rev the tree and file reads ask for; undefined until it can be spelled. */
  private readonly asked = computed(() =>
    this.branches.hasValue()
      ? requestedRev(this.rev(), this.described().defaultBranch ?? undefined)
      : undefined,
  );

  /** The tree at the rev, read again after a push to the repository. */
  protected readonly tree = qitsResource(
    REPOSITORY_TREE,
    () => {
      const address = this.address();
      const rev = this.asked();
      return address && rev && !this.empty()
        ? { path: address.path, query: { ...address.query, rev } }
        : undefined;
    },
    { refreshOn: { names: ['SCMPublishCommit'], when: (event) => this.names(event) } },
  );

  /** The tree's answer, checked. */
  protected readonly listing = computed(() =>
    asTree(this.tree.hasValue() ? this.tree.value() : undefined),
  );

  /** The open file at the rev. */
  protected readonly file = qitsResource(REPOSITORY_FILE, () => {
    const address = this.address();
    const rev = this.asked();
    const path = this.path();
    return address && rev && path
      ? { path: address.path, query: { ...address.query, rev, path } }
      : undefined;
  });

  /** The file's answer, checked. */
  protected readonly opened = computed(() =>
    asFile(this.file.hasValue() ? this.file.value() : undefined),
  );

  protected readonly lines = computed(() => fileLines(this.opened().content));

  protected readonly unrenderable = unrenderable;

  /** Directories the reader opened, by path; a deep-linked file's ancestors open with it. */
  private readonly expanded = linkedSignal<string | null, ReadonlySet<string>>({
    source: this.path,
    computation: (path, previous) =>
      new Set([...(previous?.value ?? []), ...ancestorDirs(path ?? '')]),
  });

  protected readonly rows = computed((): readonly TreeRow[] =>
    flatten(buildTree(this.listing().paths ?? []), this.expanded()),
  );

  protected readonly shortSha = computed(() => (this.listing().commitSha ?? '').slice(0, 10));

  /** Whether the repository has no branch at all. */
  protected readonly empty = computed(
    () => this.branches.hasValue() && (this.described().branches ?? []).length === 0,
  );

  /** Whether the git host answered 404 for the repository. */
  protected readonly notOnHost = computed(() => notFound(this.branches));

  /** Whether the tree's rev does not exist. */
  protected readonly missingRev = computed(() => notFound(this.tree));

  protected readonly branchChoices = computed(() =>
    branchOptions(this.described().branches ?? [], this.shownRev()),
  );

  protected readonly tagChoices = computed(() =>
    tagOptions(
      (asTags(this.tags.hasValue() ? this.tags.value() : undefined).tags ?? []).flatMap((tag) =>
        tag.name ? [tag.name] : [],
      ),
      this.shownRev(),
    ),
  );

  /** The rev shown: the default branch by its name once known. */
  private readonly shownRev = computed((): CodeRev => {
    const rev = this.rev();
    const fallback = this.described().defaultBranch;
    return rev.kind === 'default' && fallback ? { kind: 'branch', name: fallback } : rev;
  });

  protected readonly shownValue = computed(() => revValue(this.shownRev()));

  /** The branch Commits opens: the shown branch, else the default one. */
  protected readonly commitsBranch = computed(() => {
    const rev = this.shownRev();
    return rev.kind === 'branch' ? rev.name : (this.described().defaultBranch ?? null);
  });

  protected readonly repositoriesState = computed((): LoadState => loadState(this.repositories));
  protected readonly branchesState = computed((): LoadState => loadState(this.branches));

  /** The page's spinner: the repositories, then the branches. */
  protected readonly pageState = computed((): LoadState => {
    const repositories = this.repositoriesState();
    if (repositories !== 'loaded') return repositories;
    return this.notOnHost() ? 'error' : this.branchesState();
  });

  protected readonly treeState = computed((): LoadState => loadState(this.tree));
  protected readonly fileState = computed((): LoadState => loadState(this.file));

  protected readonly actions: readonly Action[] = [
    {
      label: 'Refresh',
      variant: 'muted',
      callback: () => {
        this.repositories.reload();
        this.branches.reload();
        this.tags.reload();
        this.tree.reload();
        this.file.reload();
      },
    },
  ];

  /** A Rev pick: this page at that rev, no file open. */
  protected pickRev(value: string): void {
    void this.picking.rev.go(
      { slug: this.slug(), repo: this.repo() },
      { queryParams: { ...revQuery(revOf(value)), path: null, lines: null } },
    );
  }

  /** A file pressed in the tree: open it at the same rev. */
  protected openFile(path: string): void {
    void this.opening.file.go(
      { slug: this.slug(), repo: this.repo() },
      { queryParams: { ...revQuery(this.rev()), path, lines: null } },
    );
  }

  /** A directory pressed: open or close it, with every folded directory of its row. */
  protected toggleDir(row: { readonly path: string }): void {
    const shown = this.rows().find((entry) => entry.path === row.path);
    if (!shown) return;
    const expanded = new Set(this.expanded());
    for (const path of shown.chain) {
      if (shown.open) expanded.delete(path);
      else expanded.add(path);
    }
    this.expanded.set(expanded);
  }

  protected selectValue(event: Event): string {
    return (event.target as HTMLSelectElement).value;
  }

  /** Whether an event is about this repository (`namesRepository`). */
  private names(event: QitsDomainEvent): boolean {
    return namesRepository(event, this.found());
  }

  /** Whether a commit is to the wrapper's main branch, as the repositories read names them. */
  private commitsToWrapper(event: QitsDomainEvent): boolean {
    return movesWrapper(event, this.repositoryAnswer());
  }
}

/** Whether a read failed with a 404. */
function notFound(read: { status(): string; error(): unknown }): boolean {
  if (read.status() !== 'error') return false;
  const error = read.error();
  return error instanceof QitsApiError && error.status === 404;
}
