/**
 * Ad-hoc agents and workspaces (qits-4758, epic qits-4753): a person leads the agent from a
 * terminal, in a workspace container on their own machine. Only the `qits` CLI creates and starts
 * one; its leader stops and removes it there or here (`adhoc-actions.operations.ts`, qits-5586).
 * qits-workspaces refuses every other verb (409 `ADHOC_AGENT`, `ADHOC_WORKSPACE`), and opens its terminal, chat and files, and takes a prompt, only for its
 * leader (403 `ADHOC_NOT_LEADER`). Pure functions; who is signed in, and a leader's name, are
 * `AdhocLeaders`'.
 */

/** What qits-workspaces says of who leads an agent or a workspace; left out for any other kind. */
export interface AdhocLed {
  readonly adhoc?: boolean | null;
  /** The leading person's qits-idp subject. */
  readonly leader?: string | null;
  /** The leading person's machine, once it claimed the lease. */
  readonly host?: string | null;
}

/** An agent, cut to what its ad-hoc standing reads. */
export interface AdhocAgentLike extends AdhocLed {
  readonly name?: string | null;
  readonly runState?: string | null;
  readonly phase?: string | null;
}

/** The refusal of an agent verb the CLI alone may do. */
export const ADHOC_AGENT_REFUSED = 'ADHOC_AGENT';

/** What an ad-hoc agent that waits for its leader's machine to claim its lease reads as. */
export const WAITS_FOR_TERMINAL = 'waits for its terminal';

/** Whether a person leads it on their own machine. */
export function isAdhoc(led: AdhocLed | null | undefined): boolean {
  return led?.adhoc === true;
}

/**
 * Where an ad-hoc agent stands: `waiting` for its leader's terminal to claim the lease, `stopped`,
 * or `running` (coming up included); null for any other agent.
 */
export function adhocStanding(
  agent: AdhocAgentLike | null | undefined,
): 'waiting' | 'stopped' | 'running' | null {
  if (!agent || !isAdhoc(agent)) return null;
  if (agent.runState === 'STOPPED') return 'stopped';
  return agent.phase === 'QUEUED' ? 'waiting' : 'running';
}

/** Whether it is an ad-hoc agent that does not run: a prompt waits until its leader opens it. */
export function adhocAsleep(agent: AdhocAgentLike | null | undefined): boolean {
  const standing = adhocStanding(agent);
  return standing === 'waiting' || standing === 'stopped';
}

/** The command that opens the agent in its leader's terminal, a waiting or a stopped one alike. */
export function restoreCommand(agent: Pick<AdhocAgentLike, 'name'> | null | undefined): string {
  return ['qits agents adhoc restore', agent?.name?.trim()].filter(Boolean).join(' ');
}
