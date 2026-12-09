import { swarmServiceState, type SwarmServiceState } from '$core/system/swarm-service-state';
import type { SwarmServiceReplicas } from '$core/system/swarm.consumes';
import type { ApplicationContainer, DeployedApplication } from './deployments.consumes';

/** A repository's swarm service as its Components tile shows it (qits-3653). */
export interface RepositoryService {
  /** The swarm service's name, which its page is addressed by. */
  readonly name: string;
  /** Its state, as the System section's services page words it. */
  readonly state: SwarmServiceState;
}

/** The repository a tile shows: its id, and its name for a row from before the ids. */
export interface ServiceOwner {
  readonly id?: string;
  readonly name?: string | null;
}

/**
 * What else finds a repository's applications, when an application's row names no repository.
 */
export interface ServiceClues {
  /**
   * The repositories publishing each image, by its name without the namespace
   * (`imagePublishers`); undefined when qits-maintenance's artifacts are unknown (refused, failed).
   */
  readonly images?: ReadonlyMap<string, ReadonlySet<string>>;
  /** The ids and names of the project's repositories: a `repoId` among them names a repository. */
  readonly repositories: ReadonlySet<string>;
}

/**
 * The swarm services a repository runs as, by name (qits-3653), joined from three reads:
 *
 * 1. qits-deployments' applications (`listApplications`): those whose `repoId` is the repository's
 *    id, or its name (an application recorded before the githost's ids, when the id was the name).
 *    Older rows carry the application's own name as `repoId` (`qits-agents`), which names no
 *    repository; such an application is the repository's when the repository publishes the image
 *    of the application's name (`clues.images`: `qits/qits-agents` from `qits-agents-service`).
 *    Without the images (qits-maintenance refused) only the first rule holds;
 * 2. each tier's deployments (`listDeployments`): the swarm service an application runs as is its
 *    deployments' `containerName`, the newest first;
 * 3. qits-system's services (`listSwarmServices`): the one of that name, whose `replicas` give the
 *    state (`swarmServiceState`).
 *
 * The service's name is never made from the application's: only `containerName` says it. An
 * application with no deployment, or whose service the swarm does not run, adds nothing; so does a
 * repository with no application. A service two applications name is listed once.
 */
export function repositoryServices(
  owner: ServiceOwner,
  applications: readonly DeployedApplication[],
  deployments: readonly ApplicationContainer[],
  services: readonly SwarmServiceReplicas[],
  clues: ServiceClues = { repositories: new Set() },
): readonly RepositoryService[] {
  const builds = (application: DeployedApplication) => {
    const repoId = application.repoId;
    if (repoId && (repoId === owner.id || repoId === owner.name)) return true;
    if (repoId && clues.repositories.has(repoId)) return false;
    const publishers = application.name ? clues.images?.get(application.name) : undefined;
    return !!owner.name && !!publishers?.has(owner.name);
  };
  const mine = new Set(
    applications.flatMap((application) =>
      builds(application) && application.id ? [application.id] : [],
    ),
  );
  const names = new Set<string>();
  for (const deployment of deployments) {
    const id = deployment.applicationId;
    if (!id || !mine.has(id) || !deployment.containerName) continue;
    names.add(deployment.containerName);
    // The newest deployment names the application's service; older ones may name a retired one.
    mine.delete(id);
  }
  return services.flatMap((service) =>
    service.name && names.has(service.name)
      ? [{ name: service.name, state: swarmServiceState(service.replicas) }]
      : [],
  );
}
