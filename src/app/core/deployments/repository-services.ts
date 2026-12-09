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
 * The swarm services a repository runs as, by name (qits-3653), joined from three reads:
 *
 * 1. qits-deployments' applications (`listApplications`): those whose `repoId` is the repository's
 *    id, or its name (an application recorded before the githost's ids, when the id was the name);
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
): readonly RepositoryService[] {
  const builds = (repoId: string | undefined) =>
    !!repoId && (repoId === owner.id || repoId === owner.name);
  const mine = new Set(
    applications.flatMap((application) =>
      builds(application.repoId) && application.id ? [application.id] : [],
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
