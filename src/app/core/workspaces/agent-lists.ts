import { projectOfItem } from '$core/work/work-ids';

/** The agents of `agents` that are not removed, in their order. */
export const notRemoved = <T extends { readonly state?: string }>(
  agents: readonly T[] | undefined,
): T[] => (agents ?? []).filter((agent) => agent.state !== 'REMOVED');

/**
 * The slug of the project an agent works for: its own, which only a named or ad-hoc one has, else
 * that of the repository it was dispatched in, else its item's.
 */
export function projectOfAgent(agent: {
  readonly projectSlug?: string | null;
  readonly repositoryProjectSlug?: string | null;
  readonly entityId?: string | null;
}): string | undefined {
  return agent.projectSlug || agent.repositoryProjectSlug || projectOfItem(agent.entityId);
}
