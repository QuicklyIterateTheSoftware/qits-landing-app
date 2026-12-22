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
  'qits-projects/qits-projects-goservice',
  'qits-githost/qits-githost-goservice',
  'qits-events/qits-events-goservice',
  'qits-maintenance/qits-maintenance-goservice',
  'qits-workspaces/qits-workspaces-goservice',
  // The workspace daemon (epic qits-1230): its paths are its own (`/commands`), reached through
  // qits-workspaces' container proxy, so a call sets its `baseUrl` to the container's prefix.
  'qits-workspaces/qits-workspace-daemon',
  // The project desk's daemon (epic qits-770, qits-3089, unified into qits-workspace-godaemon in
  // qits-4214): its paths are the full container-proxy paths
  // (`/projects/container/{projectId}/agent-sessions`), reached on qits-projects' origin.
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

/** `src/app/api/<component without qits->`, or `<x>-daemon` for a daemon. */
const output = (service: string) =>
  service.endsWith('/qits-workspace-daemon')
    ? 'workspace-daemon'
    : service.endsWith('/qits-workspace-godaemon')
      ? 'projects-daemon'
      : service.split('/')[0].replace(/^qits-/, '');

export default defineConfig(
  services.map((service) => ({
    input: `${siblings}/${service}/${document(service)}`,
    output: `src/app/api/${output(service)}`,
    plugins: ['@hey-api/client-angular', '@hey-api/typescript', '@hey-api/sdk', '@angular/common'],
  })),
);
