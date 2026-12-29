import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, PLATFORM_ID } from '@angular/core';
import {
  exit,
  outcomes,
  QitsApiError,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
} from '@qits/angular';
import { QitsBadge } from '$ui/components/badge/badge';
import {
  affectsDeploymentRequests,
  COMPLETED_SHOWN,
  DEPLOYMENT_REQUEST_EVENTS,
  deploymentOutcome,
  formatDayTime,
  gateLabel,
  gateTone,
  isCompletedRequest,
  priorityLabel,
  priorityTone,
  statusLabel,
  statusTone,
  type ShownDeploymentRequests,
} from '$core/deployments/deployment-requests';
import { followDeployments } from '$core/deployments/deployments-live';
import type { DeploymentRequestRow } from '$core/deployments/deployments.consumes';
import { PROJECT_DEPLOYMENT_REQUESTS } from '$core/deployments/deployments.operations';
import { followChanged, readSettled } from '$core/events/live-changes';
import { isAway } from '$core/events/live-subjects';
import { ProjectReleaseRequests } from '$core/projects/project-release-requests';
import { SelectedProject } from '$core/projects/selected-project';
import { formatInstant, formatRelativeTime } from '$core/release-requests/release-request-model';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** One of the page's two sections and its rows. */
interface RequestGroup {
  readonly key: 'pending' | 'completed';
  readonly rows: readonly DeploymentRequestRow[];
}

/**
 * The Deployments section's Requests page, at `/projects/<slug>/deployments/requests` (qits-2315;
 * the section's own address redirects here): every release this project asked the platform for,
 * the gate's record and what became of it. It replaces qits-deployments-frontend's
 * `deployment-requests` page.
 *
 * One read, by the open project's slug (`PROJECT_DEPLOYMENT_REQUESTS`, `listDeploymentRequests`
 * `?projectId=`): qits-deployments answers every request it has not finished with and the ten
 * newest settled ones, newest first. The page splits them along `isCompletedRequest` (the server's
 * own `RequestLifecycle` rule): Pending, and Completed ("The last 10, newest first."). A project
 * with none at all says so once instead of drawing two empty sections.
 *
 * Each row: the version, the priority the release announced (blank when none), the application,
 * when it was asked (day and time in UTC, and how long ago), the gate's word, the status of the
 * deployment it handed off to (or what became of it when there is none), and Open, the request's
 * own page (`deployments/requests/<id>`, qits-2322) through the exit `open-deployment-request`.
 *
 * The read runs in the browser only (the server has no session), through `qitsResource`. A refusal
 * (403: only `qits:admin`, `qits:admin-agent`, `qits:desk-admin`, `qits:desk`, `qits:agent` and
 * `qits:system` may read deployment requests) is said as such; any other failure offers Retry.
 * Marks (qits-2141): both tables are the one read, each row a request by its id.
 *
 * Staleness (qits-5603): the project's live stream of qits-deployments names an application of which
 * something changed (`followDeployments`) → the whole list, at most every 2 s, and once when the
 * stream is ready again. While there is no stream (`isAway`): the resource's `refreshOn`,
 * `DEPLOYMENT_REQUEST_EVENTS` narrowed by `affectsDeploymentRequests`, debounced 1 s. A deployment event
 * (`DeploymentQueued`, `DeploymentStarted`, `DeploymentActive`, `DeploymentFailed`,
 * `DeploymentSkipped`) names an
 * application and a version, never a project: it counts when its `applicationName` is one on screen,
 * or while a request is pending (the new deployment may be that one's). `DeploymentRequestDeclined`
 * counts when its `deploymentRequestId` is on screen. `SoftwareRelease` (which asks for a new
 * deployment) counts when it released a repository of the project's that a request on screen or one
 * of the project's release requests names (`ProjectReleaseRequests`, which the shell already read). No
 * event says that a gate settled as a refusal or as a hold; the stream does.
 */
@Component({
  selector: 'app-deployment-requests-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LoadFailure,
    PageLayoutComponent,
    QitsBadge,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Deployment requests" [actions]="actions">
        <p class="mt-0 mb-4 text-sm text-fg-soft">
          Every release this project asked the platform for: the gate’s record, and what became of
          it.
        </p>
        <p
          class="m-0 mb-4 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
          role="alert"
          [class.hidden]="!refusal()"
        >
          Reading deployment requests needs qits:admin, qits:admin-agent, qits:desk-admin,
          qits:desk, qits:agent or qits:system.
        </p>
        <ui-load-failure
          message="The project’s deployment requests could not be read."
          [class.hidden]="state() !== 'error' || refusal()"
          (retry)="requests.reload()"
        />
        <ui-spinner [state]="state()" class="min-h-32" [class.hidden]="state() === 'error'">
          <p
            class="m-0 px-3 py-8 text-center text-sm text-fg-muted"
            [class]="state() === 'loaded' && rows().length === 0 ? 'block' : 'hidden'"
          >
            No deployment requests yet: no release of this project has asked the platform for a
            deployment.
          </p>
          <div [class.hidden]="rows().length === 0" [qitsEntityList]="requests">
            @for (group of groups(); track group.key) {
              <section class="mb-8" [attr.aria-labelledby]="'deployment-requests-' + group.key">
                @if (group.key === 'pending') {
                  <h2 class="m-0 text-base font-semibold text-fg" id="deployment-requests-pending">
                    Pending
                  </h2>
                  <p class="mt-0.5 mb-3 text-xs text-fg-muted">
                    Everything the platform has not finished with.
                  </p>
                } @else {
                  <h2
                    class="m-0 text-base font-semibold text-fg"
                    id="deployment-requests-completed"
                  >
                    Completed
                  </h2>
                  <p class="mt-0.5 mb-3 text-xs text-fg-muted">
                    The last {{ completedShown }}, newest first.
                  </p>
                }
                @if (group.rows.length === 0) {
                  <p
                    class="m-0 rounded-md border border-dashed border-line px-3 py-4 text-center text-sm text-fg-muted"
                  >
                    @if (group.key === 'pending') {
                      Nothing is in flight.
                    } @else {
                      No release of this project has settled here yet.
                    }
                  </p>
                } @else {
                  <div class="relative overflow-x-auto rounded-md border border-line bg-surface">
                    <table class="w-full border-collapse text-left text-sm">
                      <thead class="bg-surface-muted text-xs text-fg-muted">
                        <tr>
                          <th scope="col" class="px-3 py-2 font-semibold">Version</th>
                          <th scope="col" class="px-3 py-2 font-semibold">Priority</th>
                          <th scope="col" class="px-3 py-2 font-semibold">Application</th>
                          <th scope="col" class="px-3 py-2 font-semibold">Asked</th>
                          <th scope="col" class="px-3 py-2 font-semibold">Gate</th>
                          <th scope="col" class="px-3 py-2 font-semibold">Deployment</th>
                          <th scope="col" class="px-3 py-2"><span class="sr-only">Open</span></th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-line">
                        @for (request of group.rows; track request.id) {
                          <tr class="align-baseline" [qitsEntity]="request" entityKey="id">
                            <td class="px-3 py-2">
                              <code
                                class="font-mono text-xs whitespace-nowrap text-fg"
                                [fieldOf]="request"
                                qitsField="version"
                                >{{ request.version }}</code
                              >
                            </td>
                            <td class="px-3 py-2">
                              @if (priority(request); as label) {
                                <qits-badge
                                  [label]="label"
                                  [tone]="priorityTone(request.priority)"
                                  [fieldOf]="request"
                                  [qitsField]="{ derived: ['priority'] }"
                                />
                              }
                            </td>
                            <td
                              class="px-3 py-2 whitespace-nowrap text-fg"
                              [fieldOf]="request"
                              qitsField="applicationName"
                            >
                              {{ request.applicationName }}
                            </td>
                            <td
                              class="px-3 py-2 whitespace-nowrap text-fg"
                              [title]="instant(request.createdAt)"
                              [fieldOf]="request"
                              [qitsField]="{ derived: ['createdAt'] }"
                            >
                              {{ dayTime(request.createdAt) }}
                              <span class="ml-1 text-xs text-fg-muted">{{
                                age(request.createdAt)
                              }}</span>
                            </td>
                            <td class="px-3 py-2">
                              <qits-badge
                                [label]="gate(request)"
                                [tone]="gateToneOf(request)"
                                [fieldOf]="request"
                                [qitsField]="{
                                  derived: [
                                    'qualityGate',
                                    'gateSettledAt',
                                    'deployHold',
                                    'gateDetail',
                                    'autoResolve',
                                  ],
                                }"
                              />
                            </td>
                            <td class="px-3 py-2">
                              @if (request.deploymentStatus; as status) {
                                <qits-badge
                                  [label]="statusWord(status)"
                                  [tone]="statusTone(status)"
                                  [fieldOf]="request"
                                  [qitsField]="{ derived: ['deploymentStatus'] }"
                                />
                              } @else {
                                <span
                                  class="text-xs text-fg-muted"
                                  [fieldOf]="request"
                                  [qitsField]="{
                                    derived: ['deploymentStatus', 'qualityGate', 'gateSettledAt'],
                                  }"
                                  >{{ outcome(request) }}</span
                                >
                              }
                            </td>
                            <td class="px-3 py-2 text-right">
                              @if (request.id; as id) {
                                <a
                                  class="text-accent no-underline hover:underline"
                                  [qitsExit]="opening.request"
                                  [exitParams]="{ slug: slug(), requestId: id }"
                                  [fieldOf]="request"
                                  [qitsField]="{ derived: ['id'] }"
                                  >Open</a
                                >
                              }
                            </td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                }
              </section>
            }
          </div>
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class DeploymentRequestsPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly selected = inject(SelectedProject);
  private readonly releaseRequests = inject(ProjectReleaseRequests);

  /** The open project's slug, in the browser only: the read waits for the project list. */
  private readonly projectId = computed(() =>
    this.browser ? this.selected.project()?.slug : undefined,
  );

  /** The live stream of the project's deployments. */
  private readonly live = followDeployments(() => this.projectId());

  /** The open project's deployment requests; read again when one of them changed. */
  protected readonly requests = qitsResource(
    readSettled(PROJECT_DEPLOYMENT_REQUESTS, () => this.live()),
    () => {
      const slug = this.slug();
      return this.projectId() && slug ? { query: { projectId: slug } } : undefined;
    },
    {
      refreshOn: {
        names: DEPLOYMENT_REQUEST_EVENTS,
        when: (event) => isAway(this.live()) && affectsDeploymentRequests(event, this.shown()),
        debounceMs: 1_000,
      },
    },
  );

  constructor() {
    followChanged(this.live, this.requests);
  }

  /** The answer's requests, newest first; none until it answered. */
  protected readonly rows = computed((): readonly DeploymentRequestRow[] =>
    this.requests.hasValue() ? (this.requests.value()?.deploymentRequests ?? []) : [],
  );

  /** The two sections, split as qits-deployments splits them. */
  protected readonly groups = computed((): readonly RequestGroup[] => [
    { key: 'pending', rows: this.rows().filter((request) => !isCompletedRequest(request)) },
    { key: 'completed', rows: this.rows().filter(isCompletedRequest) },
  ]);

  /** What the staleness rule narrows by: the rows, and the repositories a release of concerns. */
  private readonly shown = computed((): ShownDeploymentRequests => ({
    requests: this.rows(),
    project: this.projectId(),
    repositories: new Set(
      [
        ...this.rows().map((request) =>
          request.projectSlug === this.slug() ? request.repositoryName : undefined,
        ),
        ...this.releaseRequests.requests().map((request) => request.repoName),
      ].filter((name): name is string => !!name),
    ),
  }));

  protected readonly state = computed((): LoadState => loadState(this.requests));

  /** Whether the read was refused for the viewer's roles. */
  protected readonly refusal = computed(() => {
    if (this.requests.status() !== 'error') return false;
    const error = this.requests.error();
    return error instanceof QitsApiError && error.status === 403;
  });

  /** Refresh: reads the requests again (a gate settling as a refusal or a hold sends no event). */
  protected readonly actions: readonly Action[] = [
    { label: 'Refresh', variant: 'muted', callback: () => this.requests.reload() },
  ];

  protected readonly completedShown = COMPLETED_SHOWN;
  protected readonly priorityTone = priorityTone;
  protected readonly statusTone = statusTone;
  protected readonly dayTime = formatDayTime;
  protected readonly instant = formatInstant;

  protected priority(request: DeploymentRequestRow): string {
    return priorityLabel(request.priority);
  }

  protected age(createdAt: string | undefined): string {
    return formatRelativeTime(createdAt);
  }

  protected gate(request: DeploymentRequestRow): string {
    return gateLabel(request);
  }

  protected gateToneOf(request: DeploymentRequestRow) {
    return gateTone(request);
  }

  protected statusWord(status: string): string {
    return statusLabel(status);
  }

  protected outcome(request: DeploymentRequestRow): string {
    return deploymentOutcome(request);
  }

  protected readonly slug = computed(() => this.selected.slug() ?? '');

  /** A row's Open: the request's own page (qits-2322), a declared exit (epic qits-2000). */
  protected readonly opening = outcomes('open-deployment-request', {
    request: exit('projects/:slug/deployments/requests/:requestId'),
  });
}
