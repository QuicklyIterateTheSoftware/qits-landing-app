/** What one surface is called on screen, and where in the product it is. */
export interface SurfaceName {
  /** The heading: what the thing is, in the product's own words. */
  readonly title: string;
  /** Where it is, so a reader can walk to it. */
  readonly where: string;
}

/**
 * The surfaces, named for where they are, not for their keys: `epic.chat` and `workspace.chat`
 * are one word apart and are two different places. The key is still shown beside the name, as it
 * is what a launch sends and a log spells.
 *
 * qits-projects owns the list (`AgentSurfaceDefaults.SURFACES`); a key with no entry here shows
 * under its own key (`surfaceName`), so a new surface is visible at once.
 */
export const SURFACE_NAMES: Readonly<Record<string, SurfaceName>> = {
  'project.work': {
    title: 'Front desk agent',
    where:
      'At the head of a project’s Work desk, where epics are drafted and refined and tickets are filed and triaged.',
  },
  'epic.chat': {
    title: 'Chat tab, refining an epic',
    where:
      'The Chat tab of an epic’s refining workspace: a conversation over pipes, seeded with the prompt that was composed.',
  },
  'epic.agent': {
    title: 'Agents tab, refining an epic',
    where:
      'The Agents tab of an epic’s refining workspace: the full agent terminal, in the same container as the chat.',
  },
  'workspace.chat': {
    title: 'Chat tab, on a workspace',
    where: 'The Chat tab of a workspace opened on its own, outside any epic’s refining route.',
  },
  'workspace.agent': {
    title: 'Agents tab, on a workspace',
    where: 'The Agents tab of a workspace opened on its own: the full agent terminal.',
  },
  'epic.autonomous': {
    title: 'Composed run for an epic',
    where:
      'Nobody presses a button for this one: it is the run a composed task prompt starts, with read-only marked servers and no human watching.',
  },
  'ticket.dispatch': {
    title: 'Agent dispatched for a ticket',
    where:
      'Nobody presses a button for this one either: it is the agent that starts in the workspace a ticket dispatch cuts.',
  },
  'project.delivery': {
    title: 'Delivery desk',
    where:
      'At a project’s Delivery desk, coordinating work across epics, tickets, release requests and workers.',
  },
  'project.ui-builder': {
    title: 'UI builder agent',
    where:
      'The long-running agent behind the UI builder, working on page designs and frontend refinements.',
  },
  'project.agent': {
    title: 'Worker agent',
    where:
      'A long-running worker agent assigned to epics and tickets on the platform, supervising subagents across worktrees.',
  },
};

/** The name for a surface, falling back to its key so an unknown one is still readable. */
export function surfaceName(surface: string): SurfaceName {
  return (
    SURFACE_NAMES[surface] ?? {
      title: surface,
      where: 'This build has no sentence for this surface yet: it is newer than this page.',
    }
  );
}
