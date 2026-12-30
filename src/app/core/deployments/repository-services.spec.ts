import { deploymentsGoldenMaster } from '../../../testing/golden-masters';
import type { ApplicationContainer, DeployedApplication } from './deployments.consumes';
import type { ServiceStanding } from '$core/nodes/nodes.consumes';
import { repositoryServices, type ServiceOwner } from './repository-services';

/**
 * qits-deployments' recorded application ("an application running in an environment") and its
 * deployment ("the deployments of an environment asked for by
 * its name"): `contract-app-00000001`, built from the
 * repository of that name in `contract-project`, runs as `contract-00000001-contract-app-00000001`.
 * nodes-control's recordings name other services, so its list is written here, by that name.
 */
const APPLICATIONS: readonly DeployedApplication[] = deploymentsGoldenMaster(
  'an application running in an environment',
  'listApplications',
).applications;
const DEPLOYMENTS: readonly ApplicationContainer[] = deploymentsGoldenMaster(
  'the deployments of an environment asked for by its name',
  'listDeployments',
).deployments;
const REPOSITORY = {
  name: APPLICATIONS[0].repositoryName,
  projectSlug: APPLICATIONS[0].projectSlug,
};
const SERVICE = DEPLOYMENTS[0].containerName!;

/** A running service of qits-deployments called `name`, its id `id-<name>`. */
const standing = (name: string, more: Partial<ServiceStanding> = {}): ServiceStanding => ({
  id: `id-${name}`,
  consumer: 'qits-deployments',
  name,
  wanted: 'running',
  state: 'running',
  running: 1,
  ...more,
});

describe('repositoryServices', () => {
  it('finds the repository’s swarm service through its application’s deployment', () => {
    const services = [standing('dev-other'), standing(SERVICE, { state: 'degraded' })];
    expect(repositoryServices(REPOSITORY, APPLICATIONS, DEPLOYMENTS, services)).toEqual([
      { name: SERVICE, id: `id-${SERVICE}`, state: { label: 'Degraded', tone: 'failed' } },
    ]);
  });

  it('never takes an application of another project’s repository of the same name', () => {
    const services = [standing(SERVICE)];
    const elsewhere = { ...REPOSITORY, projectSlug: 'another-project' };
    const clues = { images: new Map([[APPLICATIONS[0].name!, new Set([REPOSITORY.name!])]]) };
    expect(repositoryServices(elsewhere, APPLICATIONS, DEPLOYMENTS, services, clues)).toEqual([]);
  });

  it('keeps one application name in two tiers apart', () => {
    const [application] = APPLICATIONS;
    const [deployment] = DEPLOYMENTS;
    const applications = [
      application,
      { ...application, environmentName: 'staging', repositoryName: 'other-service' },
    ];
    const deployments = [
      { ...deployment, environmentName: 'staging', containerName: 'staging-service' },
      deployment,
    ];
    const services = [standing(SERVICE), standing('staging-service')];
    const names = (owner: ServiceOwner) =>
      repositoryServices(owner, applications, deployments, services).map((found) => found.name);
    expect(names(REPOSITORY)).toEqual([SERVICE]);
    expect(names({ ...REPOSITORY, name: 'other-service' })).toEqual(['staging-service']);
  });

  it('shows nothing when nodes-control does not know the service', () => {
    const services = [standing('dev-other')];
    expect(repositoryServices(REPOSITORY, APPLICATIONS, DEPLOYMENTS, services)).toEqual([]);
  });

  it('shows a service once while it moves to another swarm, and never somebody else’s', () => {
    const services = [
      standing(SERVICE, { id: 'old', wanted: 'ended', state: 'ending' }),
      standing(SERVICE, { id: 'new', state: 'updating' }),
      standing(SERVICE, { id: 'stranger', consumer: 'somebody-else' }),
    ];
    expect(repositoryServices(REPOSITORY, APPLICATIONS, DEPLOYMENTS, services)).toEqual([
      { name: SERVICE, id: 'new', state: { label: 'Updating', tone: 'waiting' } },
    ]);
  });

  it('shows nothing for a repository no application is built from', () => {
    const services = [standing(SERVICE)];
    expect(
      repositoryServices({ ...REPOSITORY, name: 'y' }, APPLICATIONS, DEPLOYMENTS, services),
    ).toEqual([]);
  });

  it('takes the service the newest deployment names', () => {
    const older = { ...DEPLOYMENTS[0], containerName: 'retired-service' };
    const services = [
      standing(SERVICE),
      standing('retired-service', { state: 'stopped', running: 0 }),
    ];
    const found = repositoryServices(REPOSITORY, APPLICATIONS, [...DEPLOYMENTS, older], services);
    expect(found.map((service) => service.name)).toEqual([SERVICE]);
  });

  describe('an application whose row names no repository (nothing deployed yet)', () => {
    const UNNAMED = APPLICATIONS.map((application) => ({
      ...application,
      repositoryName: null,
      projectSlug: null,
    }));
    const NAME = APPLICATIONS[0].name!;
    const services = [standing(SERVICE)];
    const owner = { name: 'contract-app-service', projectSlug: 'contract-project' };
    const clues = { images: new Map([[NAME, new Set(['contract-app-service'])]]) };

    it('is the repository’s that publishes the image of the application’s name', () => {
      expect(repositoryServices(owner, UNNAMED, DEPLOYMENTS, services, clues)).toEqual([
        { name: SERVICE, id: `id-${SERVICE}`, state: { label: 'Running', tone: 'ok' } },
      ]);
    });

    it('is nobody’s when the artifacts are unknown (qits-maintenance refused)', () => {
      expect(repositoryServices(owner, UNNAMED, DEPLOYMENTS, services)).toEqual([]);
    });

    it('never takes a row that names another repository, whatever image it publishes', () => {
      expect(repositoryServices(owner, APPLICATIONS, DEPLOYMENTS, services, clues)).toEqual([]);
    });
  });
});
