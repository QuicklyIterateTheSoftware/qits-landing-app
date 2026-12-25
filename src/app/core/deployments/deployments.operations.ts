import { qitsOperation } from '@qits/angular';
import {
  approveDeploymentRequest,
  approveEndpoint,
  declineDeploymentRequest,
  getDeploymentRequest,
  getPublicEdge,
  listApplications,
  listDeploymentRequests,
  listDeployments,
  refuseEndpoint,
  removeAutoResolve,
  setAutoResolve,
} from '../../api/deployments';
import {
  ANSWERED_ENDPOINT,
  CHANGED_DEPLOYMENT_REQUEST,
  DEPLOYMENT_REFUSAL,
  GET_DEPLOYMENT_REQUEST,
  GET_PUBLIC_EDGE,
  LIST_APPLICATION_CONTAINERS,
  LIST_APPLICATIONS,
  LIST_PROJECT_DEPLOYMENT_REQUESTS,
  LIST_RELEASE_DEPLOYMENT_REQUESTS,
  LIST_TIER_DEPLOYMENTS,
} from './deployments.consumes';

/**
 * qits-deployments' reads and writes declared as operations (qits-2315, qits-2322, qits-2323),
 * for the Deployments section's pages, which read them through `qitsResource` and write through
 * `qitsMutation`; `deployments.operations.pact.spec.ts` binds each with the same provider,
 * operationId and `consumes`. The deployment request doors answer `qits:admin`,
 * `qits:admin-agent`, `qits:desk-admin`, `qits:desk`, `qits:agent` and `qits:system` only; anyone
 * else gets a 403.
 */

/**
 * One project's deployment requests (`?projectId=`, the project's slug), newest first: every one the platform has not
 * finished with, and the ten newest settled ones (the server caps them).
 */
export const PROJECT_DEPLOYMENT_REQUESTS = qitsOperation({
  provider: 'qits-deployments-goservice',
  operationId: 'listDeploymentRequests',
  method: 'GET',
  call: listDeploymentRequests,
  consumes: LIST_PROJECT_DEPLOYMENT_REQUESTS,
});

/**
 * The deployment requests one release produced (`?projectId=&repoId=&version=&includeVariants=true`,
 * qits-2323: the project's slug and the repository's name, which is unique in its project only),
 * newest first: the main application's and its variants' (redeploys among them). The
 * page always asks with `includeVariants: true`; without it the service answers the main
 * application's rows alone.
 */
export const RELEASE_DEPLOYMENT_REQUESTS = qitsOperation({
  provider: 'qits-deployments-goservice',
  operationId: 'listDeploymentRequests',
  method: 'GET',
  call: listDeploymentRequests,
  consumes: LIST_RELEASE_DEPLOYMENT_REQUESTS,
});

/**
 * One deployment request by its id (`getDeploymentRequest`), with the deployment it handed off to
 * (`null` when it queued none); 404 for an id nothing matches.
 */
export const DEPLOYMENT_REQUEST = qitsOperation({
  provider: 'qits-deployments-goservice',
  operationId: 'getDeploymentRequest',
  method: 'GET',
  call: getDeploymentRequest,
  consumes: GET_DEPLOYMENT_REQUEST,
});

/** One tier's recorded deployments (`listDeployments?environmentId=`, its name), newest first. */
export const TIER_DEPLOYMENTS = qitsOperation({
  provider: 'qits-deployments-goservice',
  operationId: 'listDeployments',
  method: 'GET',
  call: listDeployments,
  consumes: LIST_TIER_DEPLOYMENTS,
});

/**
 * Every application in every tier (`listApplications`, qits-3653), for which repository builds it:
 * the Components page's deployment lines.
 */
export const DEPLOYED_APPLICATIONS = qitsOperation({
  provider: 'qits-deployments-goservice',
  operationId: 'listApplications',
  method: 'GET',
  call: listApplications,
  consumes: LIST_APPLICATIONS,
});

/**
 * One tier's deployments (`listDeployments?environmentId=`, its name, qits-3653), for the swarm service each
 * application runs as: the Components page's deployment lines.
 */
export const APPLICATION_CONTAINERS = qitsOperation({
  provider: 'qits-deployments-goservice',
  operationId: 'listDeployments',
  method: 'GET',
  call: listDeployments,
  consumes: LIST_APPLICATION_CONTAINERS,
});

/**
 * Approve a request held for a manual deployment (`approveDeploymentRequest`, no body): its deployment
 * is queued. The answer is the request and its queued deployment. 409: no longer held (settled,
 * or no longer the application's newest release); 404: no such request; 502: the released spec
 * could not be read.
 */
export const APPROVE_DEPLOYMENT_REQUEST = qitsOperation({
  provider: 'qits-deployments-goservice',
  operationId: 'approveDeploymentRequest',
  method: 'POST',
  call: approveDeploymentRequest,
  consumes: CHANGED_DEPLOYMENT_REQUEST,
});

/**
 * Decline a request held for a manual deployment (`declineDeploymentRequest`, an optional `{ note }`):
 * nothing deploys, and the release request ends WITHDRAWN. The answer is the settled request, with
 * no deployment. 409: no longer held; 404: no such request.
 */
export const DECLINE_DEPLOYMENT_REQUEST = qitsOperation({
  provider: 'qits-deployments-goservice',
  operationId: 'declineDeploymentRequest',
  method: 'POST',
  call: declineDeploymentRequest,
  consumes: CHANGED_DEPLOYMENT_REQUEST,
});

/**
 * Let a request held for a manual deployment start by itself (`setAutoResolve`, qits-5209): once a
 * release request is FINALIZED (`{ releaseRequest }`), or once a toggle has a value
 * (`{ toggle, value }`). It takes the place of what was set before. The answer is the request, with
 * its queued deployment when the condition holds already. Refused with a `message`: 400 for a release
 * request or toggle that does not exist, 409 when it can never happen or the request is no longer
 * held, 503 when qits-release or qits-toggles could not be asked.
 */
export const SET_AUTO_RESOLVE = qitsOperation({
  provider: 'qits-deployments-goservice',
  operationId: 'setAutoResolve',
  method: 'PUT',
  call: setAutoResolve,
  consumes: CHANGED_DEPLOYMENT_REQUEST,
  errorConsumes: DEPLOYMENT_REFUSAL,
});

/**
 * Take that back (`removeAutoResolve`, qits-5209): the request stays held and waits for a person
 * again. The answer is the request; nothing set is a 200 too. 409: no longer held.
 */
export const REMOVE_AUTO_RESOLVE = qitsOperation({
  provider: 'qits-deployments-goservice',
  operationId: 'removeAutoResolve',
  method: 'DELETE',
  call: removeAutoResolve,
  consumes: CHANGED_DEPLOYMENT_REQUEST,
  errorConsumes: DEPLOYMENT_REFUSAL,
});

/**
 * What the platform's public ingress serves, compared with what is declared (`getPublicEdge`,
 * qits-5261). Open to the roles that read deployment requests; anyone else gets a 403.
 */
export const PUBLIC_EDGE = qitsOperation({
  provider: 'qits-deployments-goservice',
  operationId: 'getPublicEdge',
  method: 'GET',
  call: getPublicEdge,
  consumes: GET_PUBLIC_EDGE,
});

/**
 * Refuse a public path (`refuseEndpoint`, qits-5261): the public ingress stops serving it within
 * seconds, now and for every later release. Only a person's own sign-in may, with `qits:admin` or
 * `qits:admin-agent`: 403 for anyone else. 404: the endpoint is declared no more.
 */
export const REFUSE_ENDPOINT = qitsOperation({
  provider: 'qits-deployments-goservice',
  operationId: 'refuseEndpoint',
  method: 'POST',
  call: refuseEndpoint,
  consumes: ANSWERED_ENDPOINT,
  errorConsumes: DEPLOYMENT_REFUSAL,
});

/**
 * Open a refused public path again (`approveEndpoint`, qits-5261), by the same people. The answer's
 * `refused` says why it is not public all the same: another application has it by now, say. 409: the
 * table of the public ingress would be too large.
 */
export const APPROVE_ENDPOINT = qitsOperation({
  provider: 'qits-deployments-goservice',
  operationId: 'approveEndpoint',
  method: 'POST',
  call: approveEndpoint,
  consumes: ANSWERED_ENDPOINT,
  errorConsumes: DEPLOYMENT_REFUSAL,
});
