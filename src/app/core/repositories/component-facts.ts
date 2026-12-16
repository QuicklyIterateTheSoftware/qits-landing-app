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
import { qitsResource, type QitsRefreshOn } from '@qits/angular';
import { repositoryServices, type RepositoryService } from '$core/deployments/repository-services';
import {
  APPLICATION_CONTAINERS,
  DEPLOYED_APPLICATIONS,
} from '$core/deployments/deployments.operations';
import { LinesOfCode, type LineTotals } from '$core/loc/lines-of-code';
import { ADOPTION_EVENTS } from '$core/maintenance/adoption-events';
import { ARTIFACT_PUBLISHERS, LIBRARY_ADOPTION } from '$core/maintenance/maintenance.operations';
import { SelectedProject } from '$core/projects/selected-project';
import {
  lastRelease,
  movesLastRelease,
  RELEASE_STATE_EVENTS,
  type LastRelease,
} from '$core/release/last-release';
import { REPOSITORY_RELEASES } from '$core/release/repository-releases.operations';
import { ResourceFamily } from '$core/resources/resource-family';
import { SWARM_SERVICE_STATES } from '$core/system/swarm.operations';
import { DEPLOYMENT_EVENTS } from '$core/updates/app-updates';
import { artifactCounts, imagePublishers } from './repository-artifacts';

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
   * id to read it by).
   */
  readonly release: LastRelease | 'none' | 'loading' | undefined;
  /**
   * How far its newest release got adopted downstream; undefined while unknown, or when nobody
   * consumes its newest release.
   */
  readonly adoption: Adoption | undefined;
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

/** A repository as the facts are found for it: by id, and by name. */
export interface FactsKey {
  readonly id?: string;
  readonly name?: string | null;
}

/** Debounce for the deployment events: a release deploys several applications at once. */
const DEPLOYMENT_DEBOUNCE_MS = 1_000;

/**
 * The facts every tile of the Components page shows beside its repository's row (qits-3653), read
 * ONCE for the page and joined per tile (`of`), in the browser only (the server render has no
 * session). Provided by the page, so it lives as long as the page.
 *
 * - Lines of code: `LinesOfCode` (root, one read for the whole app), loaded when the page opens.
 * - Pipeline: qits-ci's repository summaries (`REPOSITORY_SUMMARIES`), each repository's newest
 *   release archetype (`archetypeName`).
 * - Artifacts: qits-maintenance's released artifacts (`ARTIFACT_PUBLISHERS`), counted by the
 *   repository publishing them (`artifactCounts`).
 * - Deployment: qits-deployments' applications (`DEPLOYED_APPLICATIONS`, which repository builds
 *   each), each of their tiers' deployments (`APPLICATION_CONTAINERS`, one read per tier, which
 *   swarm service each application runs as) and qits-system's services (`SWARM_SERVICE_STATES`),
 *   joined by `repositoryServices`; an application whose row names no repository is found by its
 *   image among the artifacts (`imagePublishers`), unless those are refused.
 * - Release: qits-release-service's requests of each repository (`REPOSITORY_RELEASES`, one read
 *   per repository, with no `state`: its open requests plus its last ten finalized ones; qits-4011),
 *   its open request, else its newest released one (`lastRelease`). Not the project's whole history
 *   (`listProjectReleaseRequests?state=all`), which took seconds on a long-lived project while every
 *   tile waited for it.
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
 * repositories → that repository's requests (`movesLastRelease`); one naming no repository → every
 * repository's. No event says a release published an
 * artifact, nor that qits-githost counted a commit, so the artifacts and the lines are read once. A
 * pipeline changes only with a repository's `release.yml`, so the summaries are read once too.
 */
@Injectable()
export class ComponentFacts {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly selected = inject(SelectedProject);
  private readonly injector = inject(Injector);
  private readonly loc = inject(LinesOfCode);

  /** The page's repositories' ids, which the release events are narrowed to. */
  private repositoryIds: Signal<ReadonlySet<string>> = computed(() => new Set<string>());
  /** The page's repositories' ids and names, which tell a `repoId` naming a repository. */
  private repositoryKeys: Signal<ReadonlySet<string>> = computed(() => new Set<string>());

  /** The open project's id, in the browser only: the adoption's read waits for it. */
  private readonly projectId = computed(() =>
    this.browser ? this.selected.project()?.id : undefined,
  );

  /** Every released artifact's repository. */
  readonly artifacts = qitsResource(ARTIFACT_PUBLISHERS, () => (this.browser ? {} : undefined));

  /** Every application and the repository it is built from. */
  readonly applications = qitsResource(
    DEPLOYED_APPLICATIONS,
    () => (this.browser ? {} : undefined),
    { refreshOn: { names: DEPLOYMENT_EVENTS, debounceMs: DEPLOYMENT_DEBOUNCE_MS } },
  );

  /** Each tier's deployments, by tier id, read once the applications name the tier. */
  private readonly containers = new ResourceFamily(APPLICATION_CONTAINERS, this.injector, {
    names: DEPLOYMENT_EVENTS,
    debounceMs: DEPLOYMENT_DEBOUNCE_MS,
  });

  /** The swarm's services, by name and replicas. */
  readonly services = qitsResource(SWARM_SERVICE_STATES, () => (this.browser ? {} : undefined), {
    refreshOn: { names: DEPLOYMENT_EVENTS, debounceMs: DEPLOYMENT_DEBOUNCE_MS },
  });

  /**
   * Each repository's open and last finalized release requests, by its id, read once the page names
   * it; read again after a release state move of that repository.
   */
  private readonly releases = new ResourceFamily(
    REPOSITORY_RELEASES,
    this.injector,
    (repoId): QitsRefreshOn => ({
      names: RELEASE_STATE_EVENTS,
      when: (event) => movesLastRelease(event, new Set([repoId])),
    }),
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
    effect(() => {
      if (!this.browser) return;
      const repoIds = [...this.repositoryIds()];
      untracked(() => {
        // Each repository once: a re-read of the repositories does not read a refused one again.
        for (const repoId of repoIds) {
          if (!this.releases.get(repoId)) this.releases.read(repoId, { path: { repoId } });
        }
      });
    });
    effect(() => {
      const tiers = this.tierIds();
      untracked(() => {
        for (const environmentId of tiers) {
          this.containers.read(environmentId, { query: { environmentId } });
        }
      });
    });
  }

  /**
   * Narrows the release events to the page's repositories (`repositoryIds`), and tells the
   * deployment join which `repoId`s name a repository (`repositoryKeys`: ids and names).
   */
  follow(
    repositoryIds: Signal<ReadonlySet<string>>,
    repositoryKeys: Signal<ReadonlySet<string>>,
  ): void {
    this.repositoryIds = repositoryIds;
    this.repositoryKeys = repositoryKeys;
  }

  /** The tiers the applications run in. */
  private readonly tierIds = computed((): readonly string[] => {
    const applications = this.applications.hasValue()
      ? (this.applications.value()?.applications ?? [])
      : [];
    return [...new Set(applications.flatMap((app) => app.environmentId ?? []))].sort();
  });

  /** Released artifacts by repository name, once read. */
  private readonly counts = computed(() =>
    this.artifacts.hasValue() ? artifactCounts(this.artifacts.value() ?? []) : undefined,
  );

  /** Each repository's adoption, by its id and by its name, once qits-maintenance answered. */
  private readonly adoptions = computed(() => {
    const entries = this.adoption.hasValue() ? (this.adoption.value()?.repositories ?? []) : [];
    const byKey = new Map<string, Adoption>();
    for (const entry of entries) {
      const adoption: Adoption = {
        version: entry.version ?? '',
        adopted: entry.adopted ?? 0,
        adopters: entry.adopters ?? 0,
      };
      if (entry.catalogId) byKey.set(entry.catalogId, adoption);
      if (entry.repository) byKey.set(entry.repository, adoption);
    }
    return byKey;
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
    const lines =
      this.loc.status() === 'error'
        ? 'error'
        : this.loc.totals(repository.id ? [repository.id] : []);
    const deployed = this.deployed();
    return {
      lines,
      artifacts: this.counts()?.get(repository.name ?? '') ?? (this.counts() ? 0 : undefined),
      services: deployed
        ? repositoryServices(
            repository,
            deployed.applications,
            deployed.deployments,
            deployed.services,
            { images: this.images(), repositories: this.repositoryKeys() },
          )
        : [],
      release: this.releaseOf(repository.id),
      adoption:
        (repository.id ? this.adoptions().get(repository.id) : undefined) ??
        this.adoptions().get(repository.name ?? ''),
    };
  }

  /**
   * The release of repository `repoId`: loading until its read answers (also before it starts),
   * `none` when it answered without an open or released request, undefined when it failed or was
   * refused.
   */
  private releaseOf(repoId: string | undefined): RepositoryFacts['release'] {
    if (!repoId) return undefined;
    const read = this.releases.get(repoId);
    if (!read || read.status() === 'error') return read ? undefined : 'loading';
    if (!read.hasValue()) return 'loading';
    return lastRelease(read.value()?.requests ?? [], repoId) ?? 'none';
  }
}
