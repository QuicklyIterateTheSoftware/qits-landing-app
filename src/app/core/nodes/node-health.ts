import { localMinute } from './node-maintenance';

/**
 * Why a node gets no new containers now, in one line (nodes-145, nodes-control's contract §14.14). The
 * reason is the service's own text for people: more checks can come, so nothing goes by `check`.
 */
export const healthTitle = (health: { since: string; reason: string }): string =>
  `no new containers since ${localMinute(health.since)}: ${health.reason}`;
