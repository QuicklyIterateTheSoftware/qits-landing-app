import { formatRelativeTime } from '$core/release-requests/release-request-model';
import type { ChipTone } from '$ui/components/chip/chip';

/**
 * A target's connection (qits-3630), as qits-system's `connectionState` names it. CONNECTED takes
 * new leases. UPGRADING is online but drains before a runner upgrade: it finishes its leases and
 * takes no new ones, so `connected` is false. DISCONNECTED has no runner session.
 */
export type ConnectionState = 'CONNECTED' | 'UPGRADING' | 'DISCONNECTED';

const STATES: readonly string[] = ['CONNECTED', 'UPGRADING', 'DISCONNECTED'];

/** The fields a target's connection is read from. Every one may be absent from an older service. */
export interface ConnectionFields {
  readonly connected?: boolean | null;
  readonly connectionState?: string | null;
  readonly upgradingFrom?: string | null;
  readonly upgradingTo?: string | null;
  readonly upgradingSince?: string | null;
  readonly connectedSince?: string | null;
  readonly lastSeenAt?: string | null;
  readonly runnerVersion?: string | null;
}

/**
 * A target's connection state: `connectionState` when qits-system sends a known one, else derived
 * from `connected` (a service from before qits-3630 knows no UPGRADING).
 */
export function connectionStateOf(
  row: Pick<ConnectionFields, 'connected' | 'connectionState'>,
): ConnectionState {
  const state = row.connectionState;
  if (typeof state === 'string' && STATES.includes(state)) return state as ConnectionState;
  return row.connected ? 'CONNECTED' : 'DISCONNECTED';
}

/** The chip of a target's connection: its label and tone. */
export interface ConnectionChip {
  readonly label: string;
  readonly tone: ChipTone;
}

const CHIPS: Readonly<Record<ConnectionState, ConnectionChip>> = {
  CONNECTED: { label: 'Connected', tone: 'ok' },
  // On its way to the new version: not a fault, and not the quiet tone of a missing runner.
  UPGRADING: { label: 'Upgrading', tone: 'waiting' },
  DISCONNECTED: { label: 'Disconnected', tone: 'neutral' },
};

/** The chip a target's card shows for its connection. */
export const connectionChip = (row: ConnectionFields): ConnectionChip =>
  CHIPS[connectionStateOf(row)];

/**
 * The line under a target's name (qits-2351, qits-3630):
 * - CONNECTED: `Connected since 5m ago · runner 2026.1209.1`;
 * - UPGRADING: `Upgrading runner from 2026.1208.1 to 2026.1209.1 since 2m ago · finishes its
 *   leases first, takes no new ones`; each version and the time only when sent;
 * - DISCONNECTED: `Last seen 3h ago · runner …`, or `Never connected` before any hello.
 */
export function connectionLine(row: ConnectionFields, nowMs = Date.now()): string {
  const version = row.runnerVersion ? ` · runner ${row.runnerVersion}` : '';
  switch (connectionStateOf(row)) {
    case 'CONNECTED':
      return `Connected since ${formatRelativeTime(row.connectedSince, nowMs)}${version}`;
    case 'UPGRADING': {
      const from = row.upgradingFrom ?? row.runnerVersion;
      const versions =
        (from ? ` from ${from}` : '') + (row.upgradingTo ? ` to ${row.upgradingTo}` : '');
      const since = row.upgradingSince
        ? ` since ${formatRelativeTime(row.upgradingSince, nowMs)}`
        : '';
      return `Upgrading runner${versions}${since} · finishes its leases first, takes no new ones`;
    }
    case 'DISCONNECTED':
      return row.lastSeenAt
        ? `Last seen ${formatRelativeTime(row.lastSeenAt, nowMs)}${version}`
        : `Never connected${version}`;
  }
}
