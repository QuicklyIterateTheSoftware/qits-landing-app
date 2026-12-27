import type { Consumed } from '@qits/angular';
import type { ListWorkResponses } from '../../api/projects';
import type { ListReleaseRequestsResponses } from '../../api/release';

/**
 * What an agent's Overview tab reads (qits-5254, `agent-overview.operations.ts`). To read another
 * field, add it here.
 */

/** `AGENT_WORK`: each item assigned to the agent, with the project it is of. */
export const LIST_AGENT_WORK = [
  'entities[].qualifiedId',
  'entities[].projectSlug',
  'entities[].title',
  'entities[].status',
  'entities[].blocked',
] as const;

/** One item assigned to an agent. */
export type AgentWorkItem = NonNullable<
  Consumed<ListWorkResponses[200], typeof LIST_AGENT_WORK>['entities']
>[number];

/** `AGENT_RELEASE_REQUESTS`: each release request the agent takes part in, with its project. */
export const LIST_AGENT_RELEASE_REQUESTS = [
  'requests[].qualifiedId',
  'requests[].projectSlug',
  'requests[].repoName',
  'requests[].state',
  'requests[].version',
  'requests[].detail',
  'requests[].updatedAt',
] as const;

/** One release request an agent takes part in. */
export type AgentReleaseRequest = NonNullable<
  Consumed<ListReleaseRequestsResponses[200], typeof LIST_AGENT_RELEASE_REQUESTS>['requests']
>[number];
