import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  Injector,
  linkedSignal,
  PLATFORM_ID,
  untracked,
} from '@angular/core';
import { exit, outcomes, QitsApiError, QitsExit, qitsResource } from '@qits/angular';
import {
  buildDeploymentTiles,
  hasMultipleEnvironments,
  selectDeploymentTile,
} from '$core/deployments/deployment-graph';
import { followDeployments } from '$core/deployments/deployments-live';
import {
  DEPLOYED_APPLICATIONS,
  PROJECT_TIER_DEPLOYMENTS,
  SERVICE_HOMES,
} from '$core/deployments/deployments.operations';
import { followChanged, followChanges, readSettled } from '$core/events/live-changes';
import { isAway } from '$core/events/live-subjects';
import { PROJECT_PACT_EDGES } from '$core/maintenance/maintenance.operations';
import { SERVICE_EVENTS } from '$core/nodes/nodes-events';
import { followNodes, nodesRefresh } from '$core/nodes/nodes-live';
import { SERVICE_LIST } from '$core/nodes/nodes.operations';
import { SelectedProject } from '$core/projects/selected-project';
import { loadState } from '$core/resources/load-state';
import { ResourceFamily } from '$core/resources/resource-family';
import { DEPLOYMENT_EVENTS } from '$core/updates/app-updates';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { DeploymentGraph } from '$patterns/deployments/deployment-graph/deployment-graph';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

const DEPLOYMENT_DEBOUNCE_MS = 1_000;

/**
 * The Deployments section's graph page, at `/projects/<slug>/deployments` (qits-6077): one status
 * tile per deployed application of the open project, with zero edges drawn by default. Selecting a
 * tile draws directed Pact-only dependency edges to its dependents (consumers → selected) and
 * dependees (selected → providers), highlights connected tiles, softens unrelated ones, and lists
 * cross-project or non-deployed Pact participants.
 *
 * Reads:
 * - `DEPLOYED_APPLICATIONS` (`listApplications`, qits-deployments): which applications belong to
 *   the project and which repository builds each.
 * - `PROJECT_TIER_DEPLOYMENTS` (`listDeployments?environmentId=`, qits-deployments, one per
 *   environment the project uses): active/newest version, deployment status, container name.
 * - `SERVICE_HOMES` (`listServiceHomes`, qits-deployments): node hostname, nodes-control id, move
 *   problems.
 * - `SERVICE_LIST` (`listServices`, nodes-control): running task counts, live swarm state.
 * - `PROJECT_PACT_EDGES` (`listPactEdges?project=`, qits-maintenance): strictly Pact-only
 *   consumer → provider repository edges resolved through provider claims.
 *
 * Graceful degradation: a 403 or failure on `DEPLOYED_APPLICATIONS` shows refusal/retry; partial
 * errors on `SERVICE_HOMES`, `SERVICE_LIST`, `PROJECT_TIER_DEPLOYMENTS`, or `PROJECT_PACT_EDGES`
 * leave the deployment tiles visible with non-blocking notices and `–` placeholders.
 */
@Component({
  selector: 'app-project-deployments-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    DeploymentGraph,
    EmptyText,
    LoadFailure,
    PageLayoutComponent,
    QitsExit,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[96rem] px-4 pt-6 pb-12 md:px-6 md:pt-8">
      <app-page-layout title="Deployments">
        <div slot="actions" class="flex flex-wrap items-center gap-2">
          <ui-action-button [action]="refreshAction" />
          <a
            class="inline-flex h-8 items-center rounded-md border border-line-strong bg-surface px-3 text-sm font-semibold whitespace-nowrap text-fg-soft no-underline hover:bg-surface-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            [qitsExit]="opening.requests"
            [exitParams]="{ slug: slug() }"
            >Requests</a
          >
        </div>

        <p class="mt-0 mb-4 max-w-[60rem] text-sm text-fg-soft">
          Deployed applications of this project. Select any tile to show its Pact dependents and
          dependees.
        </p>

        <p
          class="m-0 mb-4 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
          role="alert"
          [class.hidden]="!refusal()"
        >
          Reading deployments needs qits:admin, qits:admin-agent, qits:desk-admin, qits:desk,
          qits:agent or qits:system.
        </p>

        <ui-load-failure
          message="The project’s deployments could not be read."
          [class.hidden]="state() !== 'error' || refusal()"
          (retry)="reload()"
        />

        <ui-spinner [state]="state()" class="min-h-32" [class.hidden]="state() === 'error'">
          @if (pactEdgesProblem(); as problem) {
            <p
              class="mt-0 mb-3 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
              role="status"
              data-pact-edges-problem
            >
              {{ problem }}
            </p>
          }
          @if (runtimeProblem(); as problem) {
            <p
              class="mt-0 mb-3 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
              role="status"
              data-runtime-problem
            >
              {{ problem }}
            </p>
          }

          @if (tiles().length > 0) {
            <app-deployment-graph
              [slug]="slug()"
              [tiles]="tiles()"
              [selection]="selection()"
              [showEnvironment]="multipleEnvironments()"
              [pactEdgesProblem]="pactEdgesProblem()"
              (selectTile)="selectedId.set($event)"
            />
          } @else {
            <div
              uiEmptyText
              class="rounded-md border border-line bg-surface px-4 py-8 text-center"
              data-no-deployments
            >
              <p class="mt-0 mb-3 text-sm text-fg-muted">
                No deployed applications in this project yet.
              </p>
              <a
                class="inline-flex h-8 items-center rounded-md border border-line-strong bg-surface px-3 text-sm font-semibold text-accent no-underline hover:bg-surface-muted"
                [qitsExit]="opening.requests"
                [exitParams]="{ slug: slug() }"
                >View deployment requests</a
              >
            </div>
          }
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class ProjectDeploymentsPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly selected = inject(SelectedProject);
  private readonly injector = inject(Injector);

  protected readonly slug = computed(() => this.selected.slug() ?? '');
  private readonly projectSlug = computed(() =>
    this.browser ? this.selected.project()?.slug : undefined,
  );

  private readonly liveDeployments = followDeployments(() => this.projectSlug());
  private readonly liveNodes = followNodes();

  /** Every registered application, filtered client-side to the open project. */
  protected readonly applications = qitsResource(
    readSettled(DEPLOYED_APPLICATIONS, () => this.liveDeployments()),
    () => (this.projectSlug() ? {} : undefined),
    {
      refreshOn: {
        names: DEPLOYMENT_EVENTS,
        when: () => isAway(this.liveDeployments()),
        debounceMs: DEPLOYMENT_DEBOUNCE_MS,
      },
    },
  );

  /** Each environment's deployments, read once the project's applications name their environments. */
  private readonly tierDeployments = new ResourceFamily(
    readSettled(PROJECT_TIER_DEPLOYMENTS, () => this.liveDeployments()),
    this.injector,
    {
      names: DEPLOYMENT_EVENTS,
      when: () => isAway(this.liveDeployments()),
      debounceMs: DEPLOYMENT_DEBOUNCE_MS,
    },
  );

  /** Where each deployed service runs (node hostname, home state, nodes-control id). */
  protected readonly homes = qitsResource(
    readSettled(SERVICE_HOMES, () => this.liveDeployments()),
    () => (this.projectSlug() ? {} : undefined),
    {
      refreshOn: {
        names: DEPLOYMENT_EVENTS,
        when: () => isAway(this.liveDeployments()),
        debounceMs: DEPLOYMENT_DEBOUNCE_MS,
      },
    },
  );

  /** Live swarm services from nodes-control (running tasks, state, service id). */
  protected readonly services = qitsResource(
    readSettled(SERVICE_LIST, this.liveNodes),
    () => (this.projectSlug() ? {} : undefined),
    { refreshOn: nodesRefresh(this.liveNodes, SERVICE_EVENTS, DEPLOYMENT_DEBOUNCE_MS) },
  );

  /** Strictly Pact-only consumer → provider repository edges touching the open project. */
  protected readonly pactEdges = qitsResource(PROJECT_PACT_EDGES, () => {
    const slug = this.projectSlug();
    return slug ? { query: { project: slug } } : undefined;
  });

  /** Selected tile id; resets automatically when switching to a different project. */
  protected readonly selectedId = linkedSignal<string | undefined, string | null>({
    source: () => this.projectSlug(),
    computation: () => null,
  });

  protected readonly opening = outcomes('open-project-deployment-requests', {
    requests: exit('projects/:slug/deployments/requests'),
  });

  protected readonly refreshAction: Action = {
    label: 'Refresh',
    variant: 'muted',
    callback: () => this.reload(),
  };

  /** Environments used by the open project's registered applications. */
  private readonly projectTiers = computed((): readonly string[] => {
    const slug = this.projectSlug();
    if (!slug || !this.applications.hasValue()) return [];
    const apps = this.applications.value()?.applications ?? [];
    return [
      ...new Set(
        apps
          .filter((app) => app.projectSlug === slug && app.environmentName)
          .map((app) => app.environmentName!),
      ),
    ].sort();
  });

  protected readonly state = computed((): LoadState => loadState(this.applications));

  protected readonly refusal = computed(() => {
    if (this.applications.status() !== 'error') return false;
    const error = this.applications.error();
    return error instanceof QitsApiError && error.status === 403;
  });

  protected readonly pactEdgesProblem = computed((): string | null => {
    if (this.pactEdges.status() !== 'error') return null;
    const error = this.pactEdges.error();
    if (error instanceof QitsApiError && error.status === 403) {
      return 'Pact dependency edges could not be loaded (access refused); deployment tiles remain available.';
    }
    return 'Pact dependency edges could not be loaded; deployment tiles remain available.';
  });

  protected readonly runtimeProblem = computed((): string | null => {
    const parts: string[] = [];
    const tierError = [...this.tierDeployments.all().values()].some(
      (read) => read.status() === 'error',
    );
    if (tierError) parts.push('deployment versions');
    if (this.homes.status() === 'error') parts.push('node placement');
    if (this.services.status() === 'error') parts.push('live task counts');
    if (parts.length === 0) return null;
    return `Some runtime details (${parts.join(', ')}) could not be loaded; showing available deployment information.`;
  });

  protected readonly tiles = computed(() => {
    const slug = this.slug();
    if (!slug || !this.applications.hasValue()) return [];
    const apps = this.applications.value()?.applications ?? [];
    const deployments = [...this.tierDeployments.all().values()].flatMap((read) =>
      read.hasValue() ? (read.value()?.deployments ?? []) : [],
    );
    const homes = this.homes.hasValue() ? (this.homes.value()?.services ?? []) : [];
    const services = this.services.hasValue() ? (this.services.value() ?? []) : [];
    return buildDeploymentTiles(slug, apps, deployments, homes, services);
  });

  protected readonly multipleEnvironments = computed(() => hasMultipleEnvironments(this.tiles()));

  protected readonly selection = computed(() => {
    const edges = this.pactEdges.hasValue() ? (this.pactEdges.value()?.edges ?? []) : [];
    return selectDeploymentTile(this.tiles(), edges, this.selectedId());
  });

  constructor() {
    followChanged(this.liveDeployments, this.applications);
    followChanged(this.liveDeployments, this.homes);
    followChanges(this.liveDeployments, () => {
      for (const read of this.tierDeployments.all().values()) read.reload();
    });
    followChanged(this.liveNodes, this.services);

    effect(() => {
      const tiers = this.projectTiers();
      untracked(() => {
        for (const environment of tiers) {
          this.tierDeployments.read(environment, { query: { environmentId: environment } });
        }
      });
    });
  }

  protected reload(): void {
    this.applications.reload();
    this.homes.reload();
    this.services.reload();
    this.pactEdges.reload();
    for (const read of this.tierDeployments.all().values()) read.reload();
  }
}
