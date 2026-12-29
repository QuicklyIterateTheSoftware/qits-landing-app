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
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
} from '@qits/angular';
import { readSettled } from '$core/events/live-changes';
import { isAway } from '$core/events/live-subjects';
import { repositoryNamed } from '$core/repositories/repository-named';
import { mayNameRepository, RELEASE_REQUEST_EVENTS } from '$core/projects/release-request-events';
import { followPlaces } from '$core/release/live-places';
import { followProjects } from '$core/release/release-live';
import { releaseEventName, RELEASE_STEP_EVENTS } from '$core/release/release-step-events';
import { queueChip, queueForecastAt } from '$core/release/release-steps';
import { requestStateLabel, requestTone } from '$core/projects/release-request-states';
import { requestItems, requestTitle } from '$core/projects/release-requests';
import { sameProjects } from '$core/projects/project-scope';
import { SelectedProject } from '$core/projects/selected-project';
import { formatInstant, formatRelativeTime } from '$core/release-requests/release-request-model';
import {
  filterRequests,
  REQUEST_FILTERS,
  requestFilterOf,
  REQUESTS_CHUNK,
  stateQueryOf,
} from '$core/release-requests/repository-release-requests';
import type {
  RepositoryReleaseRequest,
  RepositoryReleaseRequests,
} from '$core/release-requests/repository-release-requests.consumes';
import { REPOSITORY_RELEASE_REQUESTS } from '$core/release-requests/repository-release-requests.operations';
import { PROJECT_REPOSITORY_PAGE } from '$core/repositories/repository-records.operations';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';
import { AgentName } from '$patterns/agents/agent-name/agent-name';
import { ReleaseWithdraw } from '$patterns/release-requests/release-withdraw/release-withdraw';
import { projectOfItem } from '$core/work/work-ids';

/** No requests yet. */
const NO_REQUESTS: RepositoryReleaseRequests = { requests: [] };

/**
 * One repository's release requests, at `/projects/<slug>/repositories/<repo>/release-requests`
 * (qits-2506), the repository sidebar's Release requests entry: in the order qits-release answers
 * them (qits-3953: running, next, waiting, then ended, newest first; never sorted here), each with
 * its logical id (opening it under the repository, `open-repository-release-request`), state,
 * place in the queue (`running`, `next #2`, `waiting` with its reason, the predicted start and
 * finish), version, approval (who, when), the branches it carries (`requestItems`, each work item one
 * names linked) and when it last changed.
 *
 * Reads, in the browser only: the project's repositories (`PROJECT_REPOSITORY_PAGE`), which
 * say whether they hold the address's repository (an unknown name says so), then its requests by the
 * project's slug and the repository's name (`REPOSITORY_RELEASE_REQUESTS`,
 * `listRepositoryReleaseRequests?project=`). The state filter is `?state=`
 * (`requestFilterOf`): all (the default, `state=all`, so past released requests show without a
 * click), open (the door's default), released (RELEASED, FINALIZED) or rejected and withdrawn,
 * the last two narrowed from `state=all` in the page. A long history shows in chunks of
 * `REQUESTS_CHUNK`, "Show more" adding the next.
 *
 * Each row that can still be called off has Withdraw (`app-release-withdraw`, qits-3087, from
 * qits-projects-frontend's list): an optional reason, a second press to confirm, then the requests
 * are read again.
 *
 * Staleness (qits-5566): the project's live stream of qits-release names the requests that moved;
 * the places of those shown are read and put on their rows (`followPlaces`), and the requests are
 * read again when one ended, when the stream is ready again, and on `ReleaseRequestStateChanged`
 * naming the repository, which also tells a new one. While there is no stream (`isAway`):
 * `RELEASE_REQUEST_EVENTS` and the step events (`RELEASE_STEP_EVENTS`, qits-3953) naming the
 * repository (`mayNameRepository`) → its requests, debounced. Refresh reads both again.
 */
@Component({
  selector: 'app-repository-release-requests-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AgentName,
    Chip,
    LoadFailure,
    PageLayoutComponent,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    ReleaseWithdraw,
    RouterLink,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Release requests" [actions]="actions">
        <p class="mt-0 mb-4 text-sm text-fg-soft">
          {{ repo() }}’s release requests, in the order they run.
        </p>
        <nav class="mb-4 flex flex-wrap gap-1" aria-label="State">
          @for (option of filters; track option.key) {
            <a
              class="flex h-7 items-center rounded-md border px-2 text-xs font-semibold no-underline"
              [class]="filter() === option.key ? on : off"
              [attr.aria-current]="filter() === option.key ? 'true' : null"
              [routerLink]="[]"
              [queryParams]="{ state: option.key === 'all' ? null : option.key }"
              queryParamsHandling="merge"
              >{{ option.label }}</a
            >
          }
        </nav>
        @if (unknown()) {
          <p class="m-0 px-3 py-8 text-center text-sm text-fg-muted" data-unknown>
            This project has no repository {{ repo() }}.
          </p>
        }
        <ui-load-failure
          message="This repository’s release requests could not be read."
          [class.hidden]="state() !== 'error' || unknown()"
          (retry)="retry()"
        />
        <ui-spinner
          [state]="state()"
          class="min-h-32"
          [class.hidden]="state() === 'error' || unknown()"
        >
          <ul
            class="m-0 flex list-none flex-col divide-y divide-line rounded-md border border-line bg-surface p-0 text-sm"
            aria-label="Release requests"
            [class.hidden]="shown().length === 0"
            [qitsEntityList]="requests"
          >
            @for (request of shown(); track request.qualifiedId) {
              <li
                class="grid grid-cols-[10rem_7rem_minmax(0,1fr)_minmax(0,12rem)_6rem] items-baseline gap-x-3 gap-y-1 px-3 py-2 max-md:grid-cols-1"
                [qitsEntity]="request"
                entityKey="qualifiedId"
              >
                <a
                  class="font-mono font-semibold text-accent no-underline hover:underline"
                  [qitsExit]="opening.request"
                  [exitParams]="{
                    slug: slug(),
                    repo: repo(),
                    requestId: request.qualifiedId ?? '',
                  }"
                  [fieldOf]="request"
                  [qitsField]="{ derived: ['qualifiedId'] }"
                  >{{ request.qualifiedId }}</a
                >
                <span class="flex flex-wrap items-baseline gap-x-2">
                  <ui-chip
                    [label]="stateLabel(request.state)"
                    [tone]="tone(request)"
                    [fieldOf]="request"
                    [qitsField]="{ derived: ['state'] }"
                  />
                  @if (place(request.queue); as place) {
                    <ui-chip
                      [label]="place.label"
                      [tone]="place.tone"
                      [fieldOf]="request"
                      [qitsField]="{ derived: ['queue'] }"
                      data-queue
                    />
                  }
                  <span class="font-mono text-xs text-fg" [fieldOf]="request" qitsField="version">{{
                    request.version ?? ''
                  }}</span>
                </span>
                <span
                  class="min-w-0 truncate text-fg-soft"
                  [attr.title]="title(request)"
                  [fieldOf]="request"
                  [qitsField]="itemsMark"
                  data-items
                >
                  @for (item of items(request); track item.key) {
                    @if (!$first) {
                      <span>, </span>
                    }
                    @if (item.qualifiedId) {
                      <a
                        class="text-accent no-underline hover:underline"
                        [qitsExit]="opening.workItem"
                        [exitParams]="{ id: item.qualifiedId }"
                        >{{ item.text }}</a
                      >
                    } @else {
                      <span>{{ item.text }}</span>
                    }
                  } @empty {
                    —
                  }
                </span>
                <span
                  class="text-xs text-fg-muted"
                  [attr.title]="instant(request.approvedAt)"
                  [fieldOf]="request"
                  [qitsField]="{
                    derived: ['approvalState', 'approvedBy', 'approvedByAgentId', 'approvedAt'],
                  }"
                  >{{ approval(request) }}
                  @if (request.approvalState === 'APPROVED') {
                    @if (request.approvedBy; as by) {
                      by
                      <app-agent-name [name]="by" [agentId]="request.approvedByAgentId" />
                    }
                    @if (request.approvedAt; as at) {
                      <span>, {{ ago(at) }}</span>
                    }
                  }
                </span>
                <span
                  class="text-xs text-fg-muted tabular-nums md:text-right"
                  [attr.title]="instant(request.updatedAt)"
                  [fieldOf]="request"
                  [qitsField]="{ derived: ['updatedAt'] }"
                  >{{ ago(request.updatedAt) }}</span
                >
                @if (request.queue?.reason || forecast(request.queue)) {
                  <p
                    class="m-0 flex flex-wrap gap-x-3 text-xs break-words text-fg-soft md:col-span-5"
                    [fieldOf]="request"
                    [qitsField]="{ derived: ['queue', 'queue.reason'] }"
                    data-queue-note
                  >
                    @if (request.queue?.reason) {
                      <span>{{ request.queue?.reason }}</span>
                    }
                    @if (forecast(request.queue); as forecast) {
                      <span class="text-fg-muted">{{ forecast }}</span>
                    }
                  </p>
                }
                <app-release-withdraw
                  class="md:col-span-5"
                  [request]="request"
                  [fieldOf]="request"
                  [qitsField]="{ derived: ['state', 'sources'] }"
                  (withdrawn)="requests.reload()"
                />
              </li>
            }
          </ul>
          <button
            type="button"
            class="mt-3 rounded-md border border-line bg-surface px-3 py-1.5 text-sm font-semibold text-fg hover:bg-surface-muted"
            [class.hidden]="kept().length <= shown().length"
            (click)="more()"
          >
            Show more
          </button>
          <p
            class="m-0 px-3 py-8 text-center text-sm text-fg-muted"
            [class]="state() === 'loaded' && kept().length === 0 ? 'block' : 'hidden'"
            data-empty
          >
            No release request of {{ repo() }} matches this filter.
          </p>
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class RepositoryReleaseRequestsPage {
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

  protected readonly slug = computed(
    () => this.selected.slug() ?? this.paramMap().get('slug') ?? '',
  );

  /** The slug of the item's own project, for its link; the open one's when the id names none. */
  protected itemSlug(qualifiedId: string): string {
    return projectOfItem(qualifiedId) ?? this.slug();
  }

  /** The state filter (`?state=`). */
  protected readonly filter = computed(() => requestFilterOf(this.query().get('state')));

  protected readonly filters = REQUEST_FILTERS;
  protected readonly on = 'border-accent-line bg-accent-soft text-accent';
  protected readonly off = 'border-line bg-surface text-fg-soft';

  /**
   * Where a row leads: the request, under the repository (qits-2506), and the work item a branch it
   * carries names (qits-5158).
   */
  protected readonly opening = outcomes('open-repository-release-request', {
    request: exit('projects/:slug/components/:repo/release-requests/:requestId'),
    workItem: exit('work/detail/:id'),
  });

  private readonly projectSlug = computed(() =>
    this.browser ? this.selected.project()?.slug : undefined,
  );

  /** The project's repositories, whose names the address's repository is one of. */
  protected readonly repositories = qitsResource(PROJECT_REPOSITORY_PAGE, () => {
    const project = this.projectSlug();
    return project ? { path: { project } } : undefined;
  });

  private readonly found = computed(() =>
    repositoryNamed(
      (this.repositories.hasValue() ? this.repositories.value() : undefined)?.entries ?? [],
      this.repo(),
    ),
  );

  /** Whether the project's repositories are read and none has the address's name. */
  protected readonly unknown = computed(() => this.repositories.hasValue() && !this.found());

  /** The open project, as the reads of several take it. */
  private readonly projects = computed(
    () => {
      const project = this.projectSlug();
      return project ? [project] : undefined;
    },
    { equal: sameProjects },
  );

  /** The project's live stream. */
  private readonly live = followProjects(this.projects);

  /** The repository's requests, as the filter asks the door. */
  protected readonly requests = qitsResource(
    readSettled(REPOSITORY_RELEASE_REQUESTS, () => this.live()),
    () => {
      const project = this.projectSlug();
      const repository = this.found()?.name;
      if (!project || !repository) return undefined;
      const state = stateQueryOf(this.filter());
      return { path: { repoId: repository }, query: state ? { project, state } : { project } };
    },
    {
      refreshOn: {
        names: [...new Set([...RELEASE_REQUEST_EVENTS, ...RELEASE_STEP_EVENTS])],
        when: (event) =>
          (isAway(this.live()) || releaseEventName(event) === 'ReleaseRequestStateChanged') &&
          mayNameRepository(event, this.projectSlug(), this.found()?.name),
      },
    },
  );

  constructor() {
    followPlaces<RepositoryReleaseRequest>(this.live, {
      projects: this.projects,
      resource: this.requests,
      rows: () => (this.requests.hasValue() ? (this.requests.value()?.requests ?? []) : undefined),
      put: (requests) => this.requests.set({ ...this.requests.value(), requests }),
    });
  }

  private readonly answer = computed(
    (): RepositoryReleaseRequests =>
      (this.requests.hasValue() ? this.requests.value() : undefined) ?? NO_REQUESTS,
  );

  /** The requests the filter keeps. */
  protected readonly kept = computed((): readonly RepositoryReleaseRequest[] =>
    filterRequests(this.answer().requests ?? [], this.filter()),
  );

  /** How many rows show; back to one chunk when the filter changes. */
  private readonly limit = linkedSignal({ source: this.filter, computation: () => REQUESTS_CHUNK });

  protected readonly shown = computed(() => this.kept().slice(0, this.limit()));

  protected readonly state = computed((): LoadState => {
    const reads = [loadState(this.repositories), loadState(this.requests)];
    if (reads.includes('error')) return 'error';
    return reads.every((read) => read === 'loaded') ? 'loaded' : 'loading';
  });

  protected readonly actions: readonly Action[] = [
    {
      label: 'Refresh',
      variant: 'muted',
      callback: () => {
        this.repositories.reload();
        this.requests.reload();
      },
    },
  ];

  protected more(): void {
    this.limit.update((limit) => limit + REQUESTS_CHUNK);
  }

  protected retry(): void {
    if (this.repositories.status() === 'error') this.repositories.reload();
    if (this.requests.status() === 'error') this.requests.reload();
  }

  /** What a request carries, from its source branches (qits-5158). */
  protected readonly items = requestItems;
  protected readonly itemsMark = { derived: ['sources'] } as const;
  protected readonly title = requestTitle;
  protected readonly place = queueChip;
  protected readonly forecast = queueForecastAt;

  protected readonly stateLabel = requestStateLabel;

  protected tone(request: RepositoryReleaseRequest) {
    return requestTone(request.state);
  }

  protected approval(request: RepositoryReleaseRequest): string {
    if (request.approvalState === 'NOT_REQUIRED' || !request.approvalState) return 'no approval';
    return request.approvalState.toLowerCase().replace(/_/g, ' ');
  }

  protected ago(iso: string | null | undefined): string {
    return formatRelativeTime(iso);
  }

  protected instant(iso: string | null | undefined): string {
    return formatInstant(iso);
  }
}
