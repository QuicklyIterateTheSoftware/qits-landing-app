import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, PLATFORM_ID } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import {
  exit,
  outcomes,
  QitsEntityList,
  QitsExit,
  qitsResource,
  type QitsDomainEvent,
} from '@qits/angular';
import { repositoryNamed } from '$core/repositories/repository-named';
import { SelectedProject } from '$core/projects/selected-project';
import { PROJECT_REPOSITORY_PAGE } from '$core/repositories/repository-records.operations';
import { movesWrapper } from '$core/repositories/wrapper-commits';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { CommitChangesView } from '$patterns/release-requests/commit-changes/commit-changes';
import type { Action } from '$ui/components/action-button/action';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';
import { rereadAfterFollowLag } from '$core/events/reread-after-follow-lag';
import { repositoryRef, sameRepository } from '$core/repositories/repository-ref';

/**
 * One commit, at `/projects/<slug>/components/<repo>/commits/<sha>` (qits-3051, the commit page of
 * qits-githost-frontend): the files it changes against its first parent and the chosen file's
 * patch (`app-commit-changes`, the same view a release request's commit opens). `?branch=` is the
 * branch whose commits the reader came from: Commits goes back there (`open-repository-commits`),
 * and Browse this commit opens the Code page at the commit (`open-repository-code`). A released
 * request's “The released commit” links here.
 *
 * Reads the project's repositories (`PROJECT_REPOSITORY_PAGE`, in the browser only) for the
 * repository's id; `app-commit-changes` reads the commit itself. A commit never changes.
 *
 * Staleness (qits-1270): a wrapper commit → the project's repositories.
 */
@Component({
  selector: 'app-repository-commit-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommitChangesView, LoadFailure, PageLayoutComponent, QitsEntityList, QitsExit, Spinner],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[80rem] px-6 pt-8 pb-12">
      <app-page-layout [title]="'Commit ' + shortSha()" [actions]="actions">
        <div class="mb-4 flex flex-wrap items-center gap-3">
          <a
            class="rounded-md border border-line bg-surface px-3 py-1 text-sm font-semibold text-fg no-underline hover:bg-surface-muted"
            [qitsExit]="toCommits.commits"
            [exitParams]="{ slug: slug(), repo: repo() }"
            [exitQueryParams]="{ branch: branch() }"
            [exitCurrent]="null"
            data-to-commits
            >Commits</a
          >
          <a
            class="rounded-md border border-line bg-surface px-3 py-1 text-sm font-semibold text-fg no-underline hover:bg-surface-muted"
            [qitsExit]="toCode.commit"
            [exitParams]="{ slug: slug(), repo: repo() }"
            [exitQueryParams]="{ commit: sha() }"
            [exitCurrent]="null"
            data-to-code
            >Browse this commit</a
          >
          <code class="font-mono text-xs break-all text-fg-muted">{{ sha() }}</code>
        </div>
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
        <ui-spinner
          [state]="repositoriesState()"
          class="min-h-32"
          [class.hidden]="repositoriesState() === 'error' || unknown()"
          [qitsEntityList]="repositories"
        >
          @if (repository(); as named) {
            <app-commit-changes [repository]="named" [sha]="sha()" />
          }
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class RepositoryCommitPage {
  private readonly selected = inject(SelectedProject);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly route = inject(ActivatedRoute);

  private readonly paramMap = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  private readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  protected readonly repo = computed(() => this.paramMap().get('repo') ?? '');
  protected readonly sha = computed(() => this.paramMap().get('sha') ?? '');
  protected readonly shortSha = computed(() => this.sha().slice(0, 10));
  protected readonly branch = computed(() => this.query().get('branch') || null);

  protected readonly slug = computed(
    () => this.selected.slug() ?? this.paramMap().get('slug') ?? '',
  );

  /** Commits: the branch the reader came from, else the default branch. */
  protected readonly toCommits = outcomes('open-repository-commits', {
    commits: exit('projects/:slug/components/:repo/commits'),
  });

  /** Browse this commit: the Code page at the commit. */
  protected readonly toCode = outcomes('open-repository-code', {
    commit: exit('projects/:slug/components/:repo/code'),
  });

  private readonly projectSlug = computed(() =>
    this.browser ? this.selected.project()?.slug : undefined,
  );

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

  /** The repository by its name and the project's slug, once found (qits-4946). */
  protected readonly repository = computed(
    () =>
      repositoryRef(
        this.projectSlug(),
        repositoryNamed(this.repositoryAnswer()?.entries ?? [], this.repo())?.name,
      ),
    { equal: sameRepository },
  );

  protected readonly unknown = computed(() => !!this.repositoryAnswer() && !this.repository());

  protected readonly repositoriesState = computed((): LoadState => loadState(this.repositories));

  protected readonly actions: readonly Action[] = [
    { label: 'Refresh', variant: 'muted', callback: () => this.repositories.reload() },
  ];

  /** Whether a commit is to the wrapper's main branch, as the repositories read names them. */
  private commitsToWrapper(event: QitsDomainEvent): boolean {
    return movesWrapper(event, this.repositoryAnswer());
  }
}
