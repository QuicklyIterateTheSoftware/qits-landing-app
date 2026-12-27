import type { Consumed } from '@qits/angular';
import type { RemoveAdhocAgentResponses, StopAdhocAgentResponses } from '../../api/workspaces';

/**
 * What `adhoc-actions.operations.ts` reads from qits-workspaces' answers to a leader's writes on
 * their ad-hoc agents (qits-5586); a refusal is read as `REFUSAL` (`agent-actions.consumes.ts`).
 */

/** `ADHOC_STOP`: the agent, now STOPPED. */
export const STOP_ADHOC_AGENT = ['runState'] as const;

/** A stopped ad-hoc agent, cut to what the pages read. */
export type StoppedAdhocAgent = Consumed<StopAdhocAgentResponses[200], typeof STOP_ADHOC_AGENT>;

/** `ADHOC_REMOVE`: the agent that is gone. */
export const REMOVE_ADHOC_AGENT = ['agentId'] as const;

/** A removed ad-hoc agent, cut to what the pages read. */
export type RemovedAdhocAgent = Consumed<RemoveAdhocAgentResponses[200], typeof REMOVE_ADHOC_AGENT>;
