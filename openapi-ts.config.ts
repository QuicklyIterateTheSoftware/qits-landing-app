import { defineConfig } from '@hey-api/openapi-ts';

/**
 * One generated Angular client per backend, from the service's own `docs/openapi.yml` in the
 * sibling checkout of the wrapper. `pnpm run generate:api` regenerates them; commit the result,
 * because CI builds this repository without its siblings.
 *
 * Each client runs on Angular's `HttpClient` and gives every operation a typed function and a
 * typed `httpResource`. A call to a path, parameter or field the spec does not have is a compile
 * error.
 *
 * `QITS_SIBLINGS` points at another wrapper checkout's `components/` (default: the one this
 * repository sits in).
 */
const siblings = process.env['QITS_SIBLINGS'] ?? '../..';
const services = [
  'qits-projects/qits-projects-goservice',
  'qits-githost/qits-githost-goservice',
  'qits-events/qits-events-goservice',
  'qits-maintenance/qits-maintenance-goservice',
  'qits-workspaces/qits-workspaces-goservice',
  // The agent daemon (qits-4214, qits-4783): its paths are the full container-proxy paths, so a call
  // names qits-workspaces' origin as its `baseUrl`.
  'qits-workspaces/qits-workspace-godaemon',
  'qits-system/qits-system-goservice',
  // The docs store (qits-1951): the UI builder reads a frontend's frozen routes, `@routes/<app>`.
  'qits-artifacts/qits-artifacts-goservice',
  // The Network access page (qits-3060, back from qits-network-access' own frontend): peers, nodes
  // and the private edge.
  'qits-network-access/qits-network-access-goservice',
  // The Observability section (qits-2313): the telemetry buffer's sources and logs.
  'qits-observability/qits-observability-goservice',
  // The Deployments section (qits-2315): a project's deployment requests.
  'qits-deployments/qits-deployments-goservice',
  // The Artifacts section's cleanup page (qits-2329): one repository's gc plan and its sweep.
  'qits-orchestrator/qits-orchestrator-goservice',
  // The Toggles section (qits-2704): the declared toggles and their ordered rules.
  'qits-toggles/qits-toggles-goservice',
  // The Toggles rule editor's person picker (qits-2725): the idp's user subjects.
  'qits-idp/qits-idp-goservice',
  // The Go release service (epic qits-3367): every release request read and change, and a
  // request's builds by fold (qits-3929).
  'qits-release/qits-release-service',
  // The Onboarding page (qits-4234, epic qits-2749): one-time onboarding tokens, minted, listed and
  // revoked, and their audit. The public redeem routes are in the document too; the page calls none.
  'qits-onboarding/qits-onboarding-goservice',
];

/** The service's document. */
const document = (_service: string) => 'docs/openapi.yml';

/** `src/app/api/<component without qits->`, or `workspace-daemon` for the agent daemon. */
const output = (service: string) =>
  service.endsWith('/qits-workspace-godaemon')
    ? 'workspace-daemon'
    : service.split('/')[0].replace(/^qits-/, '');

/**
 * nodes-control-goservice (epic qits-4986, the Nodes pages) is the `nodes` project's, so no checkout
 * of this wrapper holds it: `QITS_NODES_CONTROL` names a checkout of it. Without the variable, its
 * committed client stays as it is.
 */
const nodesControl = process.env['QITS_NODES_CONTROL'];

const documents = [
  ...services.map((service) => ({
    input: `${siblings}/${service}/${document(service)}`,
    output: output(service),
  })),
  ...(nodesControl ? [{ input: `${nodesControl}/docs/openapi.yml`, output: 'nodes' }] : []),
];

export default defineConfig(
  documents.map((client) => ({
    input: client.input,
    output: `src/app/api/${client.output}`,
    plugins: ['@hey-api/client-angular', '@hey-api/typescript', '@hey-api/sdk', '@angular/common'],
  })),
);
