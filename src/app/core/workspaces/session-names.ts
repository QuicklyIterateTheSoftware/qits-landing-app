import { refreshOn } from '$core/events/refresh-on';
import type { QitsReloadable } from '@qits/angular';

/** The events after which qits-workspaces may call an agent's session something else. */
export const SESSION_NAME_EVENTS = ['EntityAssigned', 'EntityTransitioned'] as const;

/**
 * How long after them the agents are read again: qits-workspaces hears the same event, works the name
 * out 6 to 9 s later (measured) and sends no event for it.
 */
export const SESSION_NAME_DELAY_MS = 15_000;

/**
 * Reads `agents` again once a changed session name (`agentTitle`, qits-5785) can be in the answer, while
 * `named` says that one of them has such a name.
 */
export function followSessionNames(agents: QitsReloadable, named: () => boolean): void {
  refreshOn({
    names: SESSION_NAME_EVENTS,
    when: named,
    debounceMs: SESSION_NAME_DELAY_MS,
    refresh: () => void agents.reload(),
  });
}
