import { isPlatformBrowser } from '@angular/common';
import {
  computed,
  effect,
  inject,
  Injectable,
  Injector,
  PLATFORM_ID,
  untracked,
  type Signal,
} from '@angular/core';
import { qitsResource, type QitsDomainEvent } from '@qits/angular';
import { repositoryServices, type RepositoryService } from '$core/deployments/repository-services';
import {
  APPLICATION_CONTAINERS,
  DEPLOYED_APPLICATIONS,
} from '$core/deployments/deployments.operations';
import { followChanged, readSettled } from '$core/events/live-changes';
import { isAway } from '$core/events/live-subjects';
import { LinesOfCode, type LineTotals } from '$core/loc/lines-of-code';
import { ADOPTION_EVENTS } from '$core/maintenance/adoption-events';
import { ARTIFACT_PUBLISHERS, LIBRARY_ADOPTION } from '$core/maintenance/maintenance.operations';
import { sameProjects } from '$core/projects/project-scope';
import { deployedServices } from '$core/nodes/deployed-services';
import { SelectedProject } from '$core/projects/selected-project';
import {
  lastRelease,
  movesLastRelease,
  RELEASE_STATE_EVENTS,
  type LastRelease,
} from '$core/release/last-release';
import { followProjects } from '$core/release/release-live';
import { releaseEventName } from '$core/release/release-step-events';
import { PROJECT_RELEASES } from '$core/release/project-releases.operations';
import { unmatchedCounts } from '$core/release/parity';
import { PROJECT_PARITY } from '$core/release/parity.operations';
import { ResourceFamily } from '$core/resources/resource-family';
import { SWARM_SERVICE_STATES } from '$core/system/swarm.operations';
import { DEPLOYMENT_EVENTS } from '$core/updates/app-updates';
import { artifactCounts, imagePublishers } from './repository-artifacts';
import { refOf } from './repository-ref';

/** What a Components tile shows of its repository beside the repository's row (qits-3653). */
export interface RepositoryFacts {
  /** Its lines of code; `error` when qits-githost failed, undefined until read. */
  readonly lines: LineTotals | 'error' | undefined;
  /** How many artifacts it publishes; undefined while unknown (unread, refused or failed). */
  readonly artifacts: number | undefined;
  /** The swarm services it runs as; none while unknown. */
  readonly services: readonly RepositoryService[];
  /**
   * Its open release request, else its last released one; `none` once its read answered without
   * one, `loading` until it answers, undefined when unknown (refused or failed, or no repository
   * name to find it by).
   */
  readonly release: LastRelease | 'none' | 'loading' | undefined;
  /**
   * How far its newest release got adopted downstream; undefined while unknown, or when nobody
   * consumes its newest release.
   */
  readonly adoption: Adoption | undefined;
  /**
   * How many of its CLI/landing feature parity entries are unmatched at its newest release
   * (qits-3721; ignored ones do not count); undefined while unknown, or when the project's parity
   * view holds no report of it (not a mirrored app).
   */
  readonly unmatched?: number;
}

/** How far a repository's newest release got adopted (qits-3653). */
export interface Adoption {
  /** The release's version. */
  readonly version: string;
  /** The downstream repositories that carry it. */
  readonly adopted: number;
  /** Every downstream repository that consumes it. */
  readonly adopters: number;
}

/** A repository as the facts are found for it: by id, and by name in its project. */
export interface FactsKey {
  readonly id?: string;
  readonly name?: string | null;
  readonly projectSlug?: string | null;
}

/** Debounce for the deployment events: a release deploys several applications at once. */
const DEPLOYMENT_DEBOUNCE_MS = 1_000;

/**
 * The facts every tile of the Components page shows beside its repository's row (qits-3653), read
 * ONCE for the page and joined per tile (`of`), in the browser only (the server render has no
 * session). Provided by the page, so it lives as long as the page.
 *
 * - Lines of code: `LinesOfCode` (root, one read for the whole app), loaded when the page opens.
 * - Artifacts: qits-maintenance's released artifacts (`ARTIFACT_PUBLISHERS`), counted by the
 *   repository publishing them (`artifactCounts`).
 * - Deployment: qits-deployments' applications (`DEPLOYED_APPLICATIONS`, which repository builds
 *   each), each of their tiers' deployments (`APPLICATION_CONTAINERS`, one read per tier, which
 *   swarm service each application runs as) and qits-system's services (`SWARM_SERVICE_STATES`),
 *   joined by `repositoryServices`; an application whose row names no repository is found by its
 *   image among the artifacts (`imagePublishers`), unless those are refused. The ones that
 *   nodes-control runs (`deployedServices`, qits-5769) link their page of the Nodes UI.
 * - Release: qits-release-service's last release request of each repository of the project
 *   (`PROJECT_RELEASES`, `listProjectLastReleases`, qits-4011): its open request, else its newest
 *   released one (`lastRelease`). One read, one request a repository; not the project's whole
 *   history (`listProjectReleaseRequests?state=all`), which took seconds while every tile waited.
 * - Parity: qits-release-service's CLI/landing feature parity state (`PROJECT_PARITY`,
 *   `getProjectParity`, qits-3721): each mirrored app's unmatched count at its newest release.
 * - Adoption: qits-maintenance's count of the downstream repositories that adopted each
 *   repository's newest release (`LIBRARY_ADOPTION`), read again after a downstream release
 *   (`ADOPTION_EVENTS`).
 *
 * A read that fails, or that the viewer's roles refuse, leaves only its own part out: each fact is
 * unknown (undefined or none) until its read answers.
 *
 * Staleness (qits-1270): `DEPLOYMENT_EVENTS` (`DeploymentActive`, `DeploymentFailed`) → the
 * applications, each tier's deployments and the swarm's services, debounced 1 s; a service changed
 * outside a deployment is not followed. `ReleaseRequestStateChanged` of one of the page's
 * repositories, or one naming none (`movesLastRelease`) → the repositories' last releases and the
 * parity counts (a release of either app moves them). The project's live stream of qits-release
 * (qits-5566) naming one of the last releases → those releases, at most every 2 s, for their timers;
 * without a stream the rest of `RELEASE_STATE_EVENTS` does. No event says a release published an
 * artifact, nor that qits-githost counted a commit, so the artifacts and the lines are read once. A
 * pipeline changes only with a repository's `release.yml`, so the summaries are read once too.
 */
@Injectable()
export class ComponentFacts {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly selected = inject(SelectedProject);
  private readonly injector = inject(Injector);
  private readonly loc = inject(LinesOfCode);

  /** The page's repositories' names, which the release events are narrowed to. */
  private repositoryNames: Signal<ReadonlySet<string>> = computed(() => new Set<string>());

  /** The open project's slug, in the browser only: the releases' and the adoption's reads wait for it. */
  private readonly projectId = computed(() =>
    this.browser ? this.selected.project()?.slug : undefined,
  );

  /** Every released artifact's repository. */
  readonly artifacts = qitsResource(ARTIFACT_PUBLISHERS, () => (this.browser ? {} : undefined));

  /** Every application and the repository it is built from. */
  readonly applications = qitsResource(
    DEPLOYED_APPLICATIONS,
    () => (this.browser ? {} : undefined),
    { refreshOn: { names: DEPLOYMENT_EVENTS, debounceMs: DEPLOYMENT_DEBOUNCE_MS } },
  );

  /** Each tier's deployments, by the tier's name, read once the applications name the tier. */
  private readonly containers = new ResourceFamily(APPLICATION_CONTAINERS, this.injector, {
    names: DEPLOYMENT_EVENTS,
    debounceMs: DEPLOYMENT_DEBOUNCE_MS,
  });

  /** The swarm's services, by name and replicas. */
  readonly services = qitsResource(SWARM_SERVICE_STATES, () => (this.browser ? {} : undefined), {
    refreshOn: { names: DEPLOYMENT_EVENTS, debounceMs: DEPLOYMENT_DEBOUNCE_MS },
  });

  /** The open project, as a live stream of several takes it. */
  private readonly projects = computed(
    () => {
      const projectId = this.projectId();
      return projectId ? [projectId] : undefined;
    },
    { equal: sameProjects },
  );

  /** Which of them nodes-control runs, for the page their link opens (qits-5769). */
  private readonly nodeServices = deployedServices();

  /** The open project's live stream. */
  private readonly live = followProjects(this.projects);

  /** Each repository's last release request in the open project. */
  private readonly releases = qitsResource(
    readSettled(PROJECT_RELEASES, () => this.live()),
    () => {
      const projectId = this.projectId();
      return projectId ? { path: { projectId } } : undefined;
    },
    {
      refreshOn: {
        names: RELEASE_STATE_EVENTS,
        debounceMs: DEPLOYMENT_DEBOUNCE_MS,
        when: (event) => this.movesRelease(event),
      },
    },
  );

  /** Each mirrored app's unmatched parity count at its newest release (qits-3721). */
  private readonly parity = qitsResource(
    PROJECT_PARITY,
    () => {
      const projectId = this.projectId();
      return projectId ? { path: { projectId } } : undefined;
    },
    {
      refreshOn: {
        names: RELEASE_STATE_EVENTS,
        debounceMs: DEPLOYMENT_DEBOUNCE_MS,
        when: (event) => this.movesRelease(event),
      },
    },
  );

  /** The unmatched counts by repository name, once read. */
  private readonly unmatched = computed(() =>
    this.parity.hasValue() ? unmatchedCounts(this.parity.value()) : undefined,
  );

  /** How far each repository's newest release got adopted downstream, in the open project. */
  readonly adoption = qitsResource(
    LIBRARY_ADOPTION,
    () => {
      const projectId = this.projectId();
      return projectId ? { query: { project: projectId } } : undefined;
    },
    { refreshOn: { names: ADOPTION_EVENTS } },
  );

  constructor() {
    if (this.browser) this.loc.load();
    followChanged(this.live, this.releases, (ids) => {
      const releases = this.releases.hasValue() ? this.releases.value()?.requests : undefined;
      return !!releases?.some(
        ({ qualifiedId, repoName }) =>
          ids.includes(qualifiedId ?? '') && this.repositoryNames().has(repoName ?? ''),
      );
    });
    effect(() => {
      const tiers = this.tiers();
      untracked(() => {
        for (const environment of tiers) {
          this.containers.read(environment, { query: { environmentId: environment } });
        }
      });
    });
  }

  /** Narrows the release events to the page's repositories (`repositoryNames`). */
  follow(repositoryNames: Signal<ReadonlySet<string>>): void {
    this.repositoryNames = repositoryNames;
  }

  /** Whether a release event is about one of the page's repositories, or may be. */
  private movesRelease(event: QitsDomainEvent): boolean {
    return (
      (isAway(this.live()) || releaseEventName(event) === 'ReleaseRequestStateChanged') &&
      movesLastRelease(event, this.repositoryNames(), this.projectId())
    );
  }

  /** The tiers the applications run in, by name. */
  private readonly tiers = computed((): readonly string[] => {
    const applications = this.applications.hasValue()
      ? (this.applications.value()?.applications ?? [])
      : [];
    return [...new Set(applications.flatMap((app) => app.environmentName ?? []))].sort();
  });

  /** Released artifacts by repository name, once read. */
  private readonly counts = computed(() =>
    this.artifacts.hasValue() ? artifactCounts(this.artifacts.value() ?? []) : undefined,
  );

  /**
   * Each repository's adoption, by its name, once qits-maintenance answered. A repository renamed
   * a moment ago is unknown here until qits-maintenance has scanned it under its new name.
   */
  private readonly adoptions = computed(() => {
    const entries = this.adoption.hasValue() ? (this.adoption.value()?.repositories ?? []) : [];
    const byName = new Map<string, Adoption>();
    for (const entry of entries) {
      const adoption: Adoption = {
        version: entry.version ?? '',
        adopted: entry.adopted ?? 0,
        adopters: entry.adopters ?? 0,
      };
      if (entry.repository) byName.set(entry.repository, adoption);
    }
    return byName;
  });

  /** The repositories publishing each image, once the artifacts are read. */
  private readonly images = computed(() =>
    this.artifacts.hasValue() ? imagePublishers(this.artifacts.value() ?? []) : undefined,
  );

  /** What `repositoryServices` joins, or undefined until the applications and services are read. */
  private readonly deployed = computed(() => {
    if (!this.applications.hasValue() || !this.services.hasValue()) return undefined;
    const deployments = [...this.containers.all().values()].flatMap((read) =>
      read.hasValue() ? (read.value()?.deployments ?? []) : [],
    );
    return {
      applications: this.applications.value()?.applications ?? [],
      deployments,
      services: this.services.value() ?? [],
    };
  });

  /** The facts of `repository`. */
  of(repository: FactsKey): RepositoryFacts {
    const ref = refOf(repository);
    const lines = this.loc.status() === 'error' ? 'error' : this.loc.totals(ref ? [ref] : []);
    const deployed = this.deployed();
    return {
      lines,
      artifacts: this.counts()?.get(repository.name ?? '') ?? (this.counts() ? 0 : undefined),
      services: deployed
        ? repositoryServices(
            { name: repository.name, projectSlug: this.selected.slug() },
            deployed.applications,
            deployed.deployments,
            deployed.services,
            { images: this.images() },
            this.nodeServices(),
          )
        : [],
      release: this.releaseOf(repository.name),
      adoption: this.adoptions().get(repository.name ?? ''),
      unmatched: this.unmatched()?.get(repository.name ?? ''),
    };
  }

  /**
   * The release of the project's repository `name`: loading until its read answers (also before it starts),
   * `none` when it answered without an open or released request, undefined when it failed or was
   * refused.
   */
  private releaseOf(name: string | null | undefined): RepositoryFacts['release'] {
    if (!name || this.releases.status() === 'error') return undefined;
    if (!this.releases.hasValue()) return 'loading';
    return lastRelease(this.releases.value()?.requests ?? [], name) ?? 'none';
  }
}
