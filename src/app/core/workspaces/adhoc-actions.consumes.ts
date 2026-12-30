import type { Consumed } from '@qits/angular';
import type {
  CancelAdhocTransitionResponses,
  KeepAdhocAgentResponses,
  RemoveAdhocAgentResponses,
  ResolveAdhocRemovalResponses,
  StopAdhocAgentResponses,
  TransitionAdhocAgentResponses,
} from '../../api/workspaces';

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

/** `ADHOC_RESOLVE`: the agent that resolves its work, or the one that is gone, for nothing was left. */
export const RESOLVE_ADHOC_REMOVAL = ['agent.agentId', 'removed.agentId'] as const;

/** An asked removal, cut to what the pages read. */
export type AskedAdhocRemoval = Consumed<
  ResolveAdhocRemovalResponses[200],
  typeof RESOLVE_ADHOC_REMOVAL
>;

/** `ADHOC_KEEP`: the agent that stays. */
export const KEEP_ADHOC_AGENT = ['agentId'] as const;

/** A kept ad-hoc agent, cut to what the pages read. */
export type KeptAdhocAgent = Consumed<KeepAdhocAgentResponses[200], typeof KEEP_ADHOC_AGENT>;

/** `ADHOC_TRANSITION`: the agent that started its handover or harness transition (qits-5989). */
export const TRANSITION_ADHOC_AGENT = [
  'agentId',
  'transition.status',
  'transition.targetHarness',
] as const;

/** An ad-hoc agent with an active transition, cut to what the pages read. */
export type TransitionedAdhocAgent = Consumed<
  TransitionAdhocAgentResponses[200],
  typeof TRANSITION_ADHOC_AGENT
>;

/** `ADHOC_CANCEL_TRANSITION`: the agent whose transition was cancelled (qits-5989). */
export const CANCEL_ADHOC_TRANSITION = ['agentId'] as const;

/** An ad-hoc agent whose transition was cancelled, cut to what the pages read. */
export type CancelledAdhocTransition = Consumed<
  CancelAdhocTransitionResponses[200],
  typeof CANCEL_ADHOC_TRANSITION
>;
