import { swarmServiceState, type SwarmServiceState } from '$core/system/swarm-service-state';
import type { SwarmServiceReplicas } from '$core/system/swarm.consumes';
import type { ApplicationContainer, DeployedApplication } from './deployments.consumes';

/** A repository's swarm service as its Components tile shows it (qits-3653). */
export interface RepositoryService {
  /** The swarm service's name, which its page is addressed by. */
  readonly name: string;
  /** Its id in nodes-control when that runs it (qits-5769): its page is the one of the Nodes UI. */
  readonly id?: string;
  /** Its state, as the System section's services page words it. */
  readonly state: SwarmServiceState;
}

/** The repository a tile shows: its name, and its project's slug (a name is unique in one only). */
export interface ServiceOwner {
  readonly name?: string | null;
  readonly projectSlug?: string | null;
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
}

/** An application's key: its name is unique in its tier only. */
const applicationKey = (environment: string, application: string) =>
  JSON.stringify([environment, application]);

/**
 * The swarm services a repository runs as, by name (qits-3653), joined from three reads:
 *
 * 1. qits-deployments' applications (`listApplications`): those whose `repositoryName` and
 *    `projectSlug` are the repository's, both, as another project may have a repository of that
 *    name. An application that names no repository, or not its project (nothing deployed yet, or an
 *    older row), is the repository's when the repository publishes the image of the application's
 *    name (`clues.images`: `qits/qits-agents` from `qits-agents-service`). Without the images
 *    (qits-maintenance refused) only the first rule holds;
 * 2. each tier's deployments (`listDeployments`): the swarm service an application runs as is its
 *    deployments' `containerName`, the newest first. A deployment is the application's of its
 *    `applicationName` in its `environmentName`: two tiers may each have one of that name;
 * 3. qits-system's services (`listSwarmServices`): the one of that name, whose `replicas` give the
 *    state (`swarmServiceState`).
 *
 * The service's name is never made from the application's: only `containerName` says it. An
 * application with no deployment, or whose service the swarm does not run, adds nothing; so does a
 * repository with no application. `ids` has the ones that nodes-control runs (`deployedServices`). A
 * service two applications name is listed once.
 */
export function repositoryServices(
  owner: ServiceOwner,
  applications: readonly DeployedApplication[],
  deployments: readonly ApplicationContainer[],
  services: readonly SwarmServiceReplicas[],
  clues: ServiceClues = {},
  ids: ReadonlyMap<string, string> = new Map(),
): readonly RepositoryService[] {
  const builds = (application: DeployedApplication) => {
    const { repositoryName, projectSlug } = application;
    if (repositoryName && projectSlug) {
      return repositoryName === owner.name && projectSlug === owner.projectSlug;
    }
    const publishers = application.name ? clues.images?.get(application.name) : undefined;
    return !!owner.name && !!publishers?.has(owner.name);
  };
  const mine = new Set(
    applications.flatMap((application) =>
      builds(application) && application.name && application.environmentName
        ? [applicationKey(application.environmentName, application.name)]
        : [],
    ),
  );
  const names = new Set<string>();
  for (const deployment of deployments) {
    const { applicationName, environmentName, containerName } = deployment;
    if (!applicationName || !environmentName || !containerName) continue;
    const key = applicationKey(environmentName, applicationName);
    if (!mine.has(key)) continue;
    names.add(containerName);
    // The newest deployment names the application's service; older ones may name a retired one.
    mine.delete(key);
  }
  return services.flatMap((service) =>
    service.name && names.has(service.name)
      ? [
          {
            name: service.name,
            id: ids.get(service.name),
            state: swarmServiceState(service.replicas),
          },
        ]
      : [],
  );
}
