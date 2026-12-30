import { deployedByName, serviceChip, type ServiceChip } from '$core/nodes/node-services';
import type { ServiceStanding } from '$core/nodes/nodes.consumes';
import type { ApplicationContainer, DeployedApplication } from './deployments.consumes';

/** A repository's swarm service as its Components tile shows it (qits-3653). */
export interface RepositoryService {
  /** The swarm service's name. */
  readonly name: string;
  /** Its id in nodes-control, which its page in the Nodes UI is addressed by (qits-5769). */
  readonly id: string;
  /** How it is, in nodes-control's words. */
  readonly state: ServiceChip;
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
 * 3. nodes-control's services (`SERVICE_STATES`, qits-5959): the one of that name that
 *    qits-deployments runs (`deployedByName`), with its id and state (`serviceChip`).
 *
 * The service's name is never made from the application's: only `containerName` says it. An
 * application with no deployment, or whose service nodes-control does not know, adds nothing; so does
 * a repository with no application. A service two applications name is listed once.
 */
export function repositoryServices(
  owner: ServiceOwner,
  applications: readonly DeployedApplication[],
  deployments: readonly ApplicationContainer[],
  services: readonly ServiceStanding[],
  clues: ServiceClues = {},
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
  return [...deployedByName(services)].flatMap(([name, service]) =>
    names.has(name) ? [{ name, id: service.id, state: serviceChip(service) }] : [],
  );
}
