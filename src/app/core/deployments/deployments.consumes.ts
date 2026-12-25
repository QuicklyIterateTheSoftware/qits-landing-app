import type {
  ApproveEndpointResponses,
  GetDeploymentRequestResponses,
  GetPublicEdgeResponses,
  ListApplicationsResponses,
  ListDeploymentRequestsResponses,
  ListDeploymentsResponses,
} from '../../api/deployments';
import type { Consumed } from '@qits/angular';

/**
 * What the Deployments section reads from qits-deployments (qits-2315). Each operation in
 * `deployments.operations.ts` passes its list to `consume(...)`, so it cannot read any other field,
 * and `deployments.operations.pact.spec.ts` passes the same list as `consumes`. To read another
 * field, add it here.
 */

/**
 * `listDeploymentRequests?projectId=`: each request's row (its version, priority, application, when
 * it was asked, its gate and the status of the deployment it handed off to), the fields the
 * pending/completed split and the gate's word are decided by (`deployment-requests.ts`; of
 * `autoResolve`, `null` when nothing was set, the state alone), and the repository it deploys, by its name and its project's slug.
 */
export const LIST_PROJECT_DEPLOYMENT_REQUESTS = [
  'deploymentRequests[].id',
  'deploymentRequests[].applicationName',
  'deploymentRequests[].version',
  'deploymentRequests[].priority',
  'deploymentRequests[].repositoryName',
  'deploymentRequests[].projectSlug',
  'deploymentRequests[].qualityGate',
  'deploymentRequests[].gateDetail',
  'deploymentRequests[].createdAt',
  'deploymentRequests[].gateSettledAt',
  'deploymentRequests[].deploymentStatus',
  'deploymentRequests[].deployHold',
  'deploymentRequests[].autoResolve.state',
] as const;

/** One deployment request, cut to what the requests page reads. */
export type DeploymentRequestRow = NonNullable<
  Consumed<
    ListDeploymentRequestsResponses[200],
    typeof LIST_PROJECT_DEPLOYMENT_REQUESTS
  >['deploymentRequests']
>[number];

/**
 * `listDeploymentRequests?projectId=&repoId=&version=&includeVariants=true` (qits-2323): the requests one
 * release produced, the main application's and its variants', each row as the Requests page draws
 * it, plus the variant a row deploys (`null` for the main application) and the variants the release
 * declares (on the main application's row), so a variant whose request has not arrived yet can be
 * named.
 */
export const LIST_RELEASE_DEPLOYMENT_REQUESTS = [
  ...LIST_PROJECT_DEPLOYMENT_REQUESTS,
  'deploymentRequests[].variant',
  'deploymentRequests[].variants[]',
] as const;

/** One deployment request of a release, cut to what the by-release page reads. */
export type ReleaseDeploymentRequestRow = NonNullable<
  Consumed<
    ListDeploymentRequestsResponses[200],
    typeof LIST_RELEASE_DEPLOYMENT_REQUESTS
  >['deploymentRequests']
>[number];

/**
 * `getDeploymentRequest` (qits-2322): one request and the deployment it handed off to, as the
 * request's own page draws them: the head and the lifecycle (version, application, the tier it
 * was asked for, the repository its merge is looked up by), the request's facts (the gate, the
 * hold and who settled it, the package, the variant it deploys and the ones the release declares)
 * and the deployment's (status, commit, container, when it started and finished, the detail). A
 * request that queued nothing answers `deployment: null`, and one that was never told to start by
 * itself `autoResolve: null` (qits-5209); its `releaseRequestProjectSlug` is the project of the
 * release request it waits for, `null` while that is not known. Every write answers the same envelope
 * ({@link CHANGED_DEPLOYMENT_REQUEST}).
 */
export const GET_DEPLOYMENT_REQUEST = [
  'deploymentRequest.id',
  'deploymentRequest.applicationName',
  'deploymentRequest.variant',
  'deploymentRequest.variants[]',
  'deploymentRequest.version',
  'deploymentRequest.environmentName',
  'deploymentRequest.packageName',
  'deploymentRequest.repositoryName',
  'deploymentRequest.projectSlug',
  'deploymentRequest.qualityGate',
  'deploymentRequest.gateDetail',
  'deploymentRequest.createdAt',
  'deploymentRequest.gateSettledAt',
  'deploymentRequest.deploymentStatus',
  'deploymentRequest.deployHold',
  'deploymentRequest.releaseRequestQualifiedId',
  'deploymentRequest.approvedBy',
  'deploymentRequest.approvedAt',
  'deploymentRequest.declinedBy',
  'deploymentRequest.declinedAt',
  'deploymentRequest.autoResolve.releaseRequest',
  'deploymentRequest.autoResolve.releaseRequestProjectSlug',
  'deploymentRequest.autoResolve.follows',
  'deploymentRequest.autoResolve.toggle',
  'deploymentRequest.autoResolve.value',
  'deploymentRequest.autoResolve.state',
  'deploymentRequest.autoResolve.detail',
  'deploymentRequest.autoResolve.setBy',
  'deploymentRequest.autoResolve.setAt',
  'deploymentRequest.autoResolve.endedAt',
  'deployment.id',
  'deployment.status',
  'deployment.commitSha',
  'deployment.containerName',
  'deployment.detail',
  'deployment.createdAt',
  'deployment.finishedAt',
] as const;

/**
 * `approveDeploymentRequest`, `declineDeploymentRequest`, `setAutoResolve` and `removeAutoResolve`:
 * the request as it is now, read as shown.
 */
export const CHANGED_DEPLOYMENT_REQUEST = GET_DEPLOYMENT_REQUEST;

/** A refusal's body (`setAutoResolve`, `removeAutoResolve`): why, in words for a person. */
export const DEPLOYMENT_REFUSAL = ['message'] as const;

/**
 * `listDeployments?environmentId=`: the tier's deployments, for one question: which version of
 * the request's application the tier's newest ACTIVE deployment runs.
 */
export const LIST_TIER_DEPLOYMENTS = [
  'deployments[].id',
  'deployments[].applicationName',
  'deployments[].version',
  'deployments[].status',
  'deployments[].createdAt',
] as const;

/**
 * `listApplications` (qits-3653): every application in every tier, for which repository builds it
 * (its name and its project's slug: a name is unique in its project only) and the tier it runs in,
 * by name. A Components tile finds its repository's applications by it.
 */
export const LIST_APPLICATIONS = [
  'applications[].name',
  'applications[].repositoryName',
  'applications[].projectSlug',
  'applications[].environmentName',
] as const;

/**
 * `listDeployments?environmentId=` (qits-3653): which swarm service each of the tier's applications
 * runs as (`containerName`, newest deployment first). An application is one name in one tier, so a
 * deployment names both. A Components tile finds its repository's swarm service by it.
 */
export const LIST_APPLICATION_CONTAINERS = [
  'deployments[].applicationName',
  'deployments[].environmentName',
  'deployments[].containerName',
] as const;

/** One deployment request and its deployment, cut to what the request's page reads. */
export type DeploymentRequestAnswer = Consumed<
  GetDeploymentRequestResponses[200],
  typeof GET_DEPLOYMENT_REQUEST
>;

/** The request of {@link DeploymentRequestAnswer}. */
export type DeploymentRequestDetail = NonNullable<DeploymentRequestAnswer['deploymentRequest']>;

/** What the request waits for, or waited for, before it starts by itself (qits-5209). */
export type AutoResolve = NonNullable<DeploymentRequestDetail['autoResolve']>;

/** The deployment of {@link DeploymentRequestAnswer}. */
export type DeploymentDetail = NonNullable<DeploymentRequestAnswer['deployment']>;

/** One of the tier's deployments, cut to what the lifecycle reads. */
export type TierDeployment = NonNullable<
  Consumed<ListDeploymentsResponses[200], typeof LIST_TIER_DEPLOYMENTS>['deployments']
>[number];

/** One application, cut to its repository and tier. */
export type DeployedApplication = NonNullable<
  Consumed<ListApplicationsResponses[200], typeof LIST_APPLICATIONS>['applications']
>[number];

/** One deployment, cut to its application and swarm service. */
export type ApplicationContainer = NonNullable<
  Consumed<ListDeploymentsResponses[200], typeof LIST_APPLICATION_CONTAINERS>['deployments']
>[number];

/**
 * `getPublicEdge` (qits-5261): what the running public ingress serves, compared with what is
 * declared, as the Public page draws it. `live` is null while the ingress could not be asked, and the
 * figures are those of its last good answer, given at `askedAt`. `refused` without a `refusedBy` is no
 * person's refusal.
 */
export const GET_PUBLIC_EDGE = [
  'state',
  'askedAt',
  'edgeStartedAt',
  'port',
  'paths[].host',
  'paths[].path',
  'paths[].url',
  'paths[].project',
  'paths[].application',
  'paths[].endpointId',
  'paths[].live',
  'paths[].difference',
  'paths[].liveSince',
  'paths[].differenceSince',
  'paths[].requests',
  'paths[].requestsPerSecond',
  'paths[].lastRequestAt',
  'paths[].refused',
  'paths[].refusedBy',
] as const;

/** The public ingress as {@link GET_PUBLIC_EDGE} reads it. */
export type PublicEdge = Consumed<GetPublicEdgeResponses[200], typeof GET_PUBLIC_EDGE>;

/** One path of {@link PublicEdge}. */
export type PublicPath = NonNullable<PublicEdge['paths']>[number];

/**
 * `refuseEndpoint` and `approveEndpoint` (qits-5261): what else to know about the endpoint after the
 * answer. `refused` says why it is not public, `note` that a shorter path serves it all the same.
 */
export const ANSWERED_ENDPOINT = ['refused', 'note'] as const;

/** The endpoint after {@link ANSWERED_ENDPOINT}'s answer. */
export type AnsweredEndpoint = Consumed<ApproveEndpointResponses[200], typeof ANSWERED_ENDPOINT>;
