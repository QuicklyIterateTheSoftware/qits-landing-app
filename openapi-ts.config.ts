import { defineConfig } from '@hey-api/openapi-ts';

/**
 * One generated Angular client per backend, from the service's own `docs/openapi.yml` in the
 * sibling checkout of the wrapper. `npm run generate:api` regenerates them; commit the result,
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
  'qits-projects/qits-projects-service',
  'qits-githost/qits-githost-goservice',
  'qits-events/qits-events-service',
  'qits-maintenance/qits-maintenance-service',
  'qits-workspaces/qits-workspaces-goservice',
  'qits-ci/qits-ci-service',
  // The workspace daemon (epic qits-1230): its paths are its own (`/commands`), reached through
  // qits-workspaces' container proxy, so a call sets its `baseUrl` to the container's prefix.
  'qits-workspaces/qits-workspace-daemon',
  // The project desk's daemon (epic qits-770, qits-3089): its paths are the full container-proxy
  // paths (`/projects/container/{projectId}/agent-sessions`), reached on qits-projects' origin.
  'qits-projects/qits-projects-daemon',
  'qits-system/qits-system-service',
  // The docs store (qits-1951): the UI builder reads a frontend's frozen routes, `@routes/<app>`.
  'qits-artifacts/qits-artifacts-service',
  // The Network access page (qits-3060, back from qits-network-access' own frontend): peers, nodes
  // and the private edge.
  'qits-network-access/qits-network-access-service',
  // The edge's own documents (qits-2220): the bumps menu's upstream pools.
  'qits-edge/qits-edge-service',
  // The Observability section (qits-2313): the telemetry buffer's sources and logs.
  'qits-observability/qits-observability-service',
  // The Deployments section (qits-2315): a project's deployment requests.
  'qits-deployments/qits-deployments-service',
  // The Artifacts section's cleanup page (qits-2329): one repository's gc plan and its sweep.
  'qits-orchestrator/qits-orchestrator-service',
  // The Mirror section (qits-2357): the OCI registries the mirror fronts.
  'qits-mirror/qits-mirror-service',
  // The Toggles section (qits-2704): the declared toggles and their ordered rules.
  'qits-toggles/qits-toggles-service',
  // The Toggles rule editor's person picker (qits-2725): the idp's user subjects.
  'qits-idp/qits-idp-service',
  // The Go release service (epic qits-3367, qits-3380): the shadow run's mirror requests, their
  // standing checkouts and the comparison with the Java flow. Its document is still
  // `docs/planned/openapi.yml` (no golden masters yet, so it publishes none under `docs/`).
  'qits-release/qits-release-service',
];

/** The service's document: `docs/openapi.yml`, or the planned one where that is all there is. */
const document = (service: string) =>
  service === 'qits-release/qits-release-service' ? 'docs/planned/openapi.yml' : 'docs/openapi.yml';

/** `src/app/api/<component without qits->`, or `<x>-daemon` for a daemon. */
const output = (service: string) =>
  service.endsWith('/qits-workspace-daemon')
    ? 'workspace-daemon'
    : service.endsWith('/qits-projects-daemon')
      ? 'projects-daemon'
      : service.split('/')[0].replace(/^qits-/, '');

export default defineConfig(
  services.map((service) => ({
    input: `${siblings}/${service}/${document(service)}`,
    output: `src/app/api/${output(service)}`,
    plugins: ['@hey-api/client-angular', '@hey-api/typescript', '@hey-api/sdk', '@angular/common'],
  })),
);
