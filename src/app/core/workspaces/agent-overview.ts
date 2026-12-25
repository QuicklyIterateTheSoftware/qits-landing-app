import { isUnfinishedState } from '$core/projects/release-request-states';
import type { AgentReleaseRequest, AgentWorkItem } from './agent-overview.consumes';

/** The pure part of an agent's Overview tab (qits-5254). */

/** The events after which the work assigned to an agent may have changed; each names the project. */
export const AGENT_WORK_EVENTS: readonly string[] = [
  'EntityTransitioned',
  'EntityAssigned',
  'EntityCreated',
  'EntityBlockChanged',
];

/** How many rows a list shows at first, and how many more each "Show more" adds. */
export const OVERVIEW_CHUNK = 20;

const CLOSED_WORK: ReadonlySet<string> = new Set([
  'VERIFIED',
  'DONE',
  'DROPPED',
  'RESOLVED',
  'OBSOLETE',
]);

/** Whether nothing is left to do for the agent on `item`: VERIFIED work waits for a person. */
export function isClosedWork(item: AgentWorkItem): boolean {
  return CLOSED_WORK.has(item.status ?? '');
}

/** The number of a qualified id, `5254` of `qits-5254`. */
const numberOf = (id: string | null | undefined) => Number(id?.match(/\d+$/)?.[0] ?? 0);

/** An agent's items: the ones still to do in the service's order, then the closed, newest first. */
export function orderedWork(items: readonly AgentWorkItem[]): readonly AgentWorkItem[] {
  return [
    ...items.filter((item) => !isClosedWork(item)),
    ...items.filter(isClosedWork).sort((a, b) => numberOf(b.qualifiedId) - numberOf(a.qualifiedId)),
  ];
}

/** What stands beside a request's state: why it stands there while it is open, else its version. */
export function requestNote(request: AgentReleaseRequest): string {
  return (isUnfinishedState(request.state) ? request.detail : null) || request.version || '';
}

/**
 * Whose requests qits-release is asked for: a project's long-running agent (`STANDING`) by its
 * name, which its one token carries, any other by its id.
 */
export function participantOf(agent: {
  readonly agentId?: string | null;
  readonly name?: string | null;
  readonly kind?: string | null;
}): string | undefined {
  return (agent.kind === 'STANDING' && agent.name?.trim()) || agent.agentId || undefined;
}

/** When a wait ends at the latest: `ends in 3h 56m`; null when it says no end. */
export function waitEnd(expiresAt: string | null | undefined, now: number): string | null {
  const end = Date.parse(expiresAt ?? '');
  if (Number.isNaN(end)) return null;
  const minutes = Math.round((end - now) / 60_000);
  if (minutes < 1) return 'ends now';
  const hours = Math.floor(minutes / 60);
  return hours ? `ends in ${hours}h ${minutes % 60}m` : `ends in ${minutes}m`;
}
