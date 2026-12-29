import type { ApplicationContainer, DeployedApplication } from './deployments.consumes';

/**
 * The application that the swarm service `name` runs (qits-5769): `repositoryServices` in the other
 * direction. qits-deployments' newest deployment of an application names its service
 * (`containerName`), and the application its repository and project. Undefined without a match, or when
 * the application does not name both.
 */
export function serviceApplication(
  name: string,
  applications: readonly DeployedApplication[],
  deployments: readonly ApplicationContainer[],
): DeployedApplication | undefined {
  for (const each of applications) {
    const { name: application, environmentName, repositoryName, projectSlug } = each;
    if (!application || !environmentName || !repositoryName || !projectSlug) continue;
    // The newest first: older ones may name a service that is gone.
    const newest = deployments.find(
      (deployment) =>
        deployment.applicationName === application &&
        deployment.environmentName === environmentName &&
        !!deployment.containerName,
    );
    if (newest?.containerName === name) return each;
  }
  return undefined;
}
