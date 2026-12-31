import type { PactEdge } from '$core/maintenance/maintenance.consumes';
import type { ServiceEntry } from '$core/nodes/nodes.consumes';
import {
  buildDeploymentTiles,
  hasMultipleEnvironments,
  selectDeploymentTile,
} from './deployment-graph';
import type {
  DeployedApplication,
  DeploymentTileRow,
  ServiceHomeRow,
} from './deployments.consumes';

function makeService(overrides: Partial<ServiceEntry> & { id: string }): ServiceEntry {
  return {
    consumer: 'qits-deployments',
    swarm: 'swarm-1',
    name: null,
    application: null,
    image: null,
    replicas: 1,
    running: 1,
    state: 'running',
    lastState: null,
    stateSince: '2026-01-01T00:00:00Z',
    problem: null,
    result: { operation: 'deploy', outcome: 'healthy', kept: false },
    live: null,
    ...overrides,
  };
}

describe('deployment-graph model', () => {
  const apps: DeployedApplication[] = [
    {
      name: 'qits-projects',
      repositoryName: 'qits-projects-goservice',
      projectSlug: 'qits',
      environmentName: 'dev',
    },
    {
      name: 'qits-landing',
      repositoryName: 'qits-landing-app',
      projectSlug: 'qits',
      environmentName: 'dev',
    },
    {
      name: 'qits-deployments',
      repositoryName: 'qits-deployments-goservice',
      projectSlug: 'qits',
      environmentName: 'dev',
    },
    {
      name: 'qits-dns',
      repositoryName: 'qits-dns-service',
      projectSlug: 'qits',
      environmentName: 'dev',
    },
    {
      name: 'nodes-control',
      repositoryName: 'nodes-control-goservice',
      projectSlug: 'nodes',
      environmentName: 'dev',
    },
  ];

  const deployments: DeploymentTileRow[] = [
    {
      id: 'dep-landing-1',
      applicationName: 'qits-landing',
      environmentName: 'dev',
      version: '2026.1231.115408',
      status: 'ACTIVE',
      containerName: 'dev-qits-landing',
      createdAt: '2026-12-31T11:54:08Z',
      finishedAt: '2026-12-31T11:55:00Z',
    },
    {
      id: 'dep-projects-2',
      applicationName: 'qits-projects',
      environmentName: 'dev',
      version: '2026.1231.120000',
      status: 'STARTING',
      containerName: 'dev-qits-projects',
      createdAt: '2026-12-31T12:00:00Z',
      finishedAt: null,
    },
    {
      id: 'dep-projects-1',
      applicationName: 'qits-projects',
      environmentName: 'dev',
      version: '2026.1231.110000',
      status: 'ACTIVE',
      containerName: 'dev-qits-projects',
      createdAt: '2026-12-31T11:00:00Z',
      finishedAt: '2026-12-31T11:01:00Z',
    },
    {
      id: 'dep-deployments-1',
      applicationName: 'qits-deployments',
      environmentName: 'dev',
      version: '2026.1230.182657',
      status: 'FAILED',
      containerName: 'dev-qits-deployments',
      createdAt: '2026-12-30T18:26:57Z',
      finishedAt: '2026-12-30T18:28:00Z',
    },
    {
      id: 'dep-retired',
      applicationName: 'qits-retired',
      environmentName: 'dev',
      version: '2026.101.100000',
      status: 'DECOMMISSIONED',
      containerName: 'dev-qits-retired',
      createdAt: '2026-01-01T10:00:00Z',
      finishedAt: '2026-01-01T10:01:00Z',
    },
  ];

  const homes: ServiceHomeRow[] = [
    {
      service: 'dev-qits-landing',
      applicationName: 'qits-landing',
      environmentName: 'dev',
      home: 'nodes',
      node: 'ubuntu-16gb-fsn1-1',
      nodesId: 'svc-landing',
      problem: null,
    },
    {
      service: 'dev-qits-projects',
      applicationName: 'qits-projects',
      environmentName: 'dev',
      home: 'docker',
      node: 'ubuntu-16gb-fsn1-2',
      nodesId: null,
      problem: null,
    },
    {
      service: 'dev-qits-deployments',
      applicationName: 'qits-deployments',
      environmentName: 'dev',
      home: 'nodes',
      node: 'ubuntu-16gb-fsn1-1',
      nodesId: 'svc-deployments',
      problem: 'container did not become healthy',
    },
  ];

  const services: ServiceEntry[] = [
    makeService({ id: 'svc-landing', name: 'dev-qits-landing', running: 2, replicas: 2 }),
    makeService({
      id: 'svc-projects',
      name: 'dev-qits-projects',
      state: 'updating',
      running: 1,
      replicas: 1,
      result: { operation: 'deploy', outcome: 'pending', kept: false },
    }),
    makeService({
      id: 'svc-deployments',
      name: 'dev-qits-deployments',
      state: 'degraded',
      running: 0,
      replicas: 1,
      problem: 'task failed',
      result: { operation: 'deploy', outcome: 'failed', kept: false },
    }),
  ];

  it('filters to the open project, joins deployments/homes/services and sorts deterministically', () => {
    const tiles = buildDeploymentTiles('qits', apps, deployments, homes, services);

    expect(tiles.map((t) => t.applicationName)).toEqual([
      'qits-deployments',
      'qits-dns',
      'qits-landing',
      'qits-projects',
    ]);
    expect(hasMultipleEnvironments(tiles)).toBe(false);

    const landing = tiles.find((t) => t.applicationName === 'qits-landing')!;
    expect(landing).toMatchObject({
      id: 'dev:qits-landing',
      repositoryName: 'qits-landing-app',
      version: '2026.1231.115408',
      statusKind: 'healthy',
      statusLabel: 'Active',
      statusTone: 'ok',
      runningTasks: '2 of 2',
      node: 'ubuntu-16gb-fsn1-1',
      serviceId: 'svc-landing',
    });

    const projects = tiles.find((t) => t.applicationName === 'qits-projects')!;
    expect(projects).toMatchObject({
      version: '2026.1231.110000',
      statusKind: 'starting',
      statusLabel: 'Updating',
      statusTone: 'waiting',
      runningTasks: '1 of 1',
      node: 'ubuntu-16gb-fsn1-2',
      serviceId: 'svc-projects',
    });

    const depTile = tiles.find((t) => t.applicationName === 'qits-deployments')!;
    expect(depTile).toMatchObject({
      version: '2026.1230.182657',
      statusKind: 'problem',
      statusLabel: 'Down',
      statusTone: 'failed',
      runningTasks: '0 of 1',
      node: 'ubuntu-16gb-fsn1-1',
      serviceId: 'svc-deployments',
    });

    const dns = tiles.find((t) => t.applicationName === 'qits-dns')!;
    expect(dns).toMatchObject({
      version: null,
      statusKind: 'stopped',
      statusLabel: 'Not deployed',
      statusTone: 'neutral',
      runningTasks: '–',
      node: null,
      serviceId: null,
    });
  });

  it('degrades gracefully when homes or swarm services are unavailable', () => {
    const tiles = buildDeploymentTiles('qits', apps, deployments, [], []);
    const landing = tiles.find((t) => t.applicationName === 'qits-landing')!;
    expect(landing.statusKind).toBe('healthy');
    expect(landing.statusLabel).toBe('Active');
    expect(landing.runningTasks).toBe('–');
    expect(landing.node).toBeNull();
    expect(landing.serviceId).toBeNull();
  });

  it('partitions Pact edges into in-project and external dependents/dependees and marks bidirectional pairs', () => {
    const tiles = buildDeploymentTiles('qits', apps, deployments, homes, services);
    const pactEdges: PactEdge[] = [
      // Self-edge must be ignored
      {
        consumerRepository: 'qits-projects-goservice',
        consumerProject: 'qits',
        providerRepository: 'qits-projects-goservice',
        providerProject: 'qits',
        providerName: 'qits-projects-goservice',
      },
      // In-project dependent: landing -> projects
      {
        consumerRepository: 'qits-landing-app',
        consumerProject: 'qits',
        providerRepository: 'qits-projects-goservice',
        providerProject: 'qits',
        providerName: 'qits-projects-service',
      },
      // Bidirectional pair: projects <-> deployments
      {
        consumerRepository: 'qits-projects-goservice',
        consumerProject: 'qits',
        providerRepository: 'qits-deployments-goservice',
        providerProject: 'qits',
        providerName: 'qits-deployments-goservice',
      },
      {
        consumerRepository: 'qits-deployments-goservice',
        consumerProject: 'qits',
        providerRepository: 'qits-projects-goservice',
        providerProject: 'qits',
        providerName: 'qits-projects-goservice',
      },
      // Non-deployed consumer -> projects
      {
        consumerRepository: 'qits-bootstrap-gocli',
        consumerProject: 'qits',
        providerRepository: 'qits-projects-goservice',
        providerProject: 'qits',
        providerName: 'qits-projects-goservice',
      },
      // Cross-project provider: landing -> nodes-control-goservice
      {
        consumerRepository: 'qits-landing-app',
        consumerProject: 'qits',
        providerRepository: 'nodes-control-goservice',
        providerProject: 'nodes',
        providerName: 'nodes-control-goservice',
      },
    ];

    expect(selectDeploymentTile(tiles, pactEdges, null)).toBeNull();

    const projectsSelection = selectDeploymentTile(tiles, pactEdges, 'dev:qits-projects')!;
    expect(projectsSelection.inProjectDependents.map((t) => t.applicationName)).toEqual([
      'qits-deployments',
      'qits-landing',
    ]);
    expect(projectsSelection.inProjectDependees.map((t) => t.applicationName)).toEqual([
      'qits-deployments',
    ]);
    expect(projectsSelection.externalDependents).toEqual([
      {
        repository: 'qits-bootstrap-gocli',
        project: 'qits',
        providerName: 'qits-projects-goservice',
      },
    ]);
    expect(projectsSelection.externalDependees).toEqual([]);
    expect(projectsSelection.totalDependents).toBe(3);
    expect(projectsSelection.totalDependees).toBe(1);

    expect(projectsSelection.relations.get('dev:qits-projects')).toBe('selected');
    expect(projectsSelection.relations.get('dev:qits-landing')).toBe('dependent');
    expect(projectsSelection.relations.get('dev:qits-deployments')).toBe('both');
    expect(projectsSelection.relations.get('dev:qits-dns')).toBe('unrelated');

    const biDep = projectsSelection.edges.find(
      (e) => e.fromId === 'dev:qits-deployments' && e.toId === 'dev:qits-projects',
    )!;
    const biProv = projectsSelection.edges.find(
      (e) => e.fromId === 'dev:qits-projects' && e.toId === 'dev:qits-deployments',
    )!;
    const uniDep = projectsSelection.edges.find(
      (e) => e.fromId === 'dev:qits-landing' && e.toId === 'dev:qits-projects',
    )!;
    expect(biDep.bidirectional).toBe(true);
    expect(biDep.direction).toBe('dependent');
    expect(biProv.bidirectional).toBe(true);
    expect(biProv.direction).toBe('dependee');
    expect(uniDep.bidirectional).toBe(false);
    expect(uniDep.direction).toBe('dependent');

    // Cross-project dependee on landing
    const landingSelection = selectDeploymentTile(tiles, pactEdges, 'dev:qits-landing')!;
    expect(landingSelection.inProjectDependees.map((t) => t.applicationName)).toEqual([
      'qits-projects',
    ]);
    expect(landingSelection.externalDependees).toEqual([
      {
        repository: 'nodes-control-goservice',
        project: 'nodes',
        providerName: 'nodes-control-goservice',
      },
    ]);

    // Tile with zero Pact edges
    const dnsSelection = selectDeploymentTile(tiles, pactEdges, 'dev:qits-dns')!;
    expect(dnsSelection.edges).toEqual([]);
    expect(dnsSelection.totalDependents).toBe(0);
    expect(dnsSelection.totalDependees).toBe(0);
  });

  it('detects multiple environments and sorts by application then environment', () => {
    const multi = buildDeploymentTiles(
      'qits',
      [
        { name: 'app-a', repositoryName: 'app-a', projectSlug: 'qits', environmentName: 'prod' },
        { name: 'app-a', repositoryName: 'app-a', projectSlug: 'qits', environmentName: 'dev' },
      ],
      [],
      [],
      [],
    );
    expect(hasMultipleEnvironments(multi)).toBe(true);
    expect(multi.map((t) => t.id)).toEqual(['dev:app-a', 'prod:app-a']);
  });
});
