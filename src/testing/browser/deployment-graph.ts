import { recorded } from '@qits/angular/testing/browser';
import type {
  ListApplicationsResponses,
  ListDeploymentsResponses,
  ListServiceHomesResponses,
} from '../../app/api/deployments';
import type { ListPactEdgesResponses } from '../../app/api/maintenance';
import type { ListServicesResponses } from '../../app/api/nodes';
import { goldenMaster } from './golden-master';

/**
 * Joined golden-master answers for the Project Deployments graph browser spec (qits-6077).
 *
 * Each provider records its own synthetic names independently (`contract-00000001` in qits-projects,
 * `contract-project` / `contract-app-00000001` in qits-deployments, `dev-example` in nodes-control,
 * `contract` / `contract-app` / `contract-service` / `contract-helper-service` in
 * qits-maintenance). Every helper below reads the provider's real committed golden master and maps
 * its names to the recorded project's slug so all four tiles, their versions, tasks, nodes and Pact
 * edges (including incoming, outgoing, bidirectional, zero-edge, and cross-project links) join
 * cleanly in the browser screenshots.
 */

const APPS_STATE = 'an application running in an environment';
const DEPLOYMENTS_STATE = 'the deployments of an environment asked for by its name';
const HOMES_STATE = 'services at home in Docker and at nodes-control';
const SERVICES_STATE = 'a service that was taken over, asked by an admin';
const UPDATING_SERVICE_STATE = 'a service that is being updated, asked by an admin';
const ROLLED_BACK_SERVICE_STATE = 'a service that was rolled back, asked by an admin';
const PACT_EDGES_STATE = 'a project with pact edges';

/** Four project applications matching qits-maintenance's `a project with pact edges` + one isolated app. */
export async function deploymentGraphAppsAnswer(projectSlug: string) {
  const base = await goldenMaster<ListApplicationsResponses[200]>(
    APPS_STATE,
    'listApplications',
    'qits-deployments',
  );
  const template = base.applications[0];
  const entries = [
    { name: 'contract-app', repositoryName: 'contract-app' },
    { name: 'contract-idp', repositoryName: 'contract-idp-goservice' },
    { name: 'contract-service', repositoryName: 'contract-service' },
    { name: 'contract-helper', repositoryName: 'contract-helper-service' },
    { name: 'contract-isolated', repositoryName: 'contract-isolated-service' },
  ];
  return recorded(
    {
      applications: [
        ...entries.map((entry) => ({
          ...template,
          ...entry,
          projectSlug,
          environmentName: 'dev',
        })),
        {
          ...template,
          name: 'other-control',
          repositoryName: 'other-control-goservice',
          projectSlug: 'other',
          environmentName: 'dev',
        },
      ],
    },
    { provider: 'qits-deployments-goservice', state: APPS_STATE, operationId: 'listApplications' },
  );
}

/** Empty applications answer for a project with no deployed applications. */
export async function deploymentGraphEmptyAppsAnswer() {
  const base = await goldenMaster<ListApplicationsResponses[200]>(
    APPS_STATE,
    'listApplications',
    'qits-deployments',
  );
  return recorded(
    {
      applications: base.applications.map((app) => ({ ...app, projectSlug: 'other-project' })),
    },
    { provider: 'qits-deployments-goservice', state: APPS_STATE, operationId: 'listApplications' },
  );
}

/** Tier deployments for the five project applications across healthy, updating, problem and stopped states. */
export async function deploymentGraphTierAnswer() {
  const base = await goldenMaster<ListDeploymentsResponses[200]>(
    DEPLOYMENTS_STATE,
    'listDeployments',
    'qits-deployments',
  );
  const template = base.deployments[0];
  const rows = [
    {
      id: '00000000-0000-4000-8000-000000000011',
      applicationName: 'contract-app',
      version: '2026.1231.115408',
      status: 'ACTIVE',
      containerName: 'dev-contract-app',
    },
    {
      id: '00000000-0000-4000-8000-000000000012',
      applicationName: 'contract-idp',
      version: '2026.1230.141740',
      status: 'ACTIVE',
      containerName: 'dev-contract-idp',
    },
    {
      id: '00000000-0000-4000-8000-000000000013',
      applicationName: 'contract-service',
      version: '2026.1231.101200',
      status: 'STARTING',
      containerName: 'dev-contract-service',
    },
    {
      id: '00000000-0000-4000-8000-000000000014',
      applicationName: 'contract-helper',
      version: '2026.1229.093000',
      status: 'ROLLED_BACK',
      containerName: 'dev-contract-helper',
    },
    {
      id: '00000000-0000-4000-8000-000000000015',
      applicationName: 'contract-isolated',
      version: '2026.1215.080000',
      status: 'SCALED_TO_ZERO',
      containerName: 'dev-contract-isolated',
    },
  ];
  return recorded(
    {
      deployments: rows.map((row) => ({ ...template, ...row, environmentName: 'dev' })),
    },
    {
      provider: 'qits-deployments-goservice',
      state: DEPLOYMENTS_STATE,
      operationId: 'listDeployments',
    },
  );
}

/** Service homes giving each deployed tile its node hostname and nodes-control service id. */
export async function deploymentGraphHomesAnswer() {
  const base = await goldenMaster<ListServiceHomesResponses[200]>(
    HOMES_STATE,
    'listServiceHomes',
    'qits-deployments',
  );
  const template = base.services[1] ?? base.services[0];
  const entries = [
    {
      service: 'dev-contract-app',
      applicationName: 'contract-app',
      node: 'ubuntu-16gb-fsn1-1',
      nodesId: '00000000-0000-4000-8000-000000000101',
    },
    {
      service: 'dev-contract-idp',
      applicationName: 'contract-idp',
      node: 'ubuntu-16gb-fsn1-1',
      nodesId: '00000000-0000-4000-8000-000000000102',
    },
    {
      service: 'dev-contract-service',
      applicationName: 'contract-service',
      node: 'ubuntu-16gb-fsn1-2',
      nodesId: '00000000-0000-4000-8000-000000000103',
    },
    {
      service: 'dev-contract-helper',
      applicationName: 'contract-helper',
      node: 'ubuntu-16gb-fsn1-2',
      nodesId: '00000000-0000-4000-8000-000000000104',
    },
  ];
  return recorded(
    {
      services: entries.map((entry) => ({
        ...template,
        ...entry,
        environmentName: 'dev',
        problem: null,
      })),
    },
    {
      provider: 'qits-deployments-goservice',
      state: HOMES_STATE,
      operationId: 'listServiceHomes',
    },
  );
}

/** Swarm services matching the deployed applications across running, updating and rolled-back states. */
export async function deploymentGraphServicesAnswer() {
  const [running] = await goldenMaster<ListServicesResponses[200]>(
    SERVICES_STATE,
    'listServices',
    'nodes-control',
  );
  const [updating] = await goldenMaster<ListServicesResponses[200]>(
    UPDATING_SERVICE_STATE,
    'listServices',
    'nodes-control',
  );
  const [rolledBack] = await goldenMaster<ListServicesResponses[200]>(
    ROLLED_BACK_SERVICE_STATE,
    'listServices',
    'nodes-control',
  );
  return recorded(
    [
      {
        ...running,
        id: '00000000-0000-4000-8000-000000000101',
        name: 'dev-contract-app',
        running: 2,
        replicas: 2,
      },
      {
        ...running,
        id: '00000000-0000-4000-8000-000000000102',
        name: 'dev-contract-idp',
        running: 1,
        replicas: 1,
      },
      {
        ...updating,
        id: '00000000-0000-4000-8000-000000000103',
        name: 'dev-contract-service',
        running: 1,
        replicas: 1,
      },
      {
        ...rolledBack,
        id: '00000000-0000-4000-8000-000000000104',
        name: 'dev-contract-helper',
        running: 1,
        replicas: 1,
      },
    ],
    { provider: 'nodes-control-goservice', state: SERVICES_STATE, operationId: 'listServices' },
  );
}

/** Pact edges from qits-maintenance's recorded state, adding an in-project dependent for `contract-service`. */
export async function deploymentGraphPactEdgesAnswer(projectSlug: string) {
  const base = await goldenMaster<ListPactEdgesResponses[200]>(
    PACT_EDGES_STATE,
    'listPactEdges',
    'qits-maintenance',
  );
  return recorded(
    {
      project: projectSlug,
      edges: [
        ...base.edges.map((edge) => ({
          ...edge,
          consumerProject: edge.consumerProject === 'contract' ? projectSlug : edge.consumerProject,
          providerProject: edge.providerProject === 'contract' ? projectSlug : edge.providerProject,
        })),
        {
          consumerRepository: 'contract-app',
          consumerProject: projectSlug,
          providerRepository: 'contract-service',
          providerProject: projectSlug,
          providerName: 'contract-service',
        },
        {
          consumerRepository: 'contract-cli',
          consumerProject: projectSlug,
          providerRepository: 'contract-service',
          providerProject: projectSlug,
          providerName: 'contract-service',
        },
      ],
    },
    {
      provider: 'qits-maintenance-service',
      state: PACT_EDGES_STATE,
      operationId: 'listPactEdges',
    },
  );
}
