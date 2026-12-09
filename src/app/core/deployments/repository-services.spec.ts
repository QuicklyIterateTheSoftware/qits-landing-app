import { deploymentsGoldenMaster } from '../../../testing/golden-masters';
import type { ApplicationContainer, DeployedApplication } from './deployments.consumes';
import { repositoryServices } from './repository-services';

/**
 * qits-deployments' recorded application ("an application running in an environment") and its
 * deployment ("an application deployed in an environment"): `contract-app-00000001`, built from the
 * repository of that id, runs as `contract-00000001-contract-app-00000001`. qits-system's
 * recordings name other services, so the swarm's list is written here, by that name.
 */
const APPLICATIONS: readonly DeployedApplication[] = deploymentsGoldenMaster(
  'an application running in an environment',
  'listApplications',
).applications;
const DEPLOYMENTS: readonly ApplicationContainer[] = deploymentsGoldenMaster(
  'an application deployed in an environment',
  'listDeployments',
).deployments;
const REPOSITORY = APPLICATIONS[0].repoId!;
const SERVICE = DEPLOYMENTS[0].containerName!;

describe('repositoryServices', () => {
  it('finds the repository’s swarm service through its application’s deployment', () => {
    const services = [
      { name: 'dev-other', replicas: '1/1' },
      { name: SERVICE, replicas: '1/2' },
    ];
    expect(repositoryServices({ id: REPOSITORY }, APPLICATIONS, DEPLOYMENTS, services)).toEqual([
      { name: SERVICE, state: { label: 'Degraded', tone: 'waiting' } },
    ]);
  });

  it('matches an application recorded by the repository’s name', () => {
    const services = [{ name: SERVICE, replicas: '1/1' }];
    const found = repositoryServices(
      { id: 'another-id', name: REPOSITORY },
      APPLICATIONS,
      DEPLOYMENTS,
      services,
    );
    expect(found.map((service) => service.state.label)).toEqual(['Running']);
  });

  it('shows nothing when the swarm does not run the service', () => {
    const services = [{ name: 'dev-other', replicas: '1/1' }];
    expect(repositoryServices({ id: REPOSITORY }, APPLICATIONS, DEPLOYMENTS, services)).toEqual([]);
  });

  it('shows nothing for a repository no application is built from', () => {
    const services = [{ name: SERVICE, replicas: '1/1' }];
    expect(repositoryServices({ id: 'x', name: 'y' }, APPLICATIONS, DEPLOYMENTS, services)).toEqual(
      [],
    );
  });

  it('takes the service the newest deployment names', () => {
    const older = { ...DEPLOYMENTS[0], containerName: 'retired-service' };
    const services = [
      { name: SERVICE, replicas: '1/1' },
      { name: 'retired-service', replicas: '0/0' },
    ];
    const found = repositoryServices(
      { id: REPOSITORY },
      APPLICATIONS,
      [...DEPLOYMENTS, older],
      services,
    );
    expect(found.map((service) => service.name)).toEqual([SERVICE]);
  });
});
