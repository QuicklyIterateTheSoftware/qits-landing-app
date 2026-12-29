import { pollRead, type PolledRead } from '$core/events/poll-while';

/** How often a page with swarm services reads them again while it is visible. */
export const SERVICES_POLL_MS = 15_000;

/** The same while a change is under way: a result that is `pending`, an orphan that is `removing`. */
export const SERVICES_BUSY_POLL_MS = 5_000;

/**
 * Reads the swarm services of a page again (qits-5769), as no event tells of one: every 15 s while the
 * page is visible, every 5 s while `busy()`, and at once when the tab is shown again (`pollRead`).
 * Called in an injection context.
 */
export function pollServices(reads: readonly PolledRead[], busy: () => boolean): void {
  pollRead(reads, SERVICES_BUSY_POLL_MS, busy);
  pollRead(reads, SERVICES_POLL_MS, () => !busy());
}
