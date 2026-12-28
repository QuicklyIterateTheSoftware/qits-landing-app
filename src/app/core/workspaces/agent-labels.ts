/**
 * How an agent and its slot read, as words: ported from qits-workspaces-frontend's
 * `detail/agent-labels.ts`, `ui/format.ts` and `detail/status-strip.ts` (epic qits-1230), so the
 * landing app's workspace pages say what the old pages said. Pure functions over the fields the
 * stores read; every one takes the clock as an argument, so a spec pins it.
 */

import { needName, unmetNeeds, type NeedView } from '$core/work/work-needs';
import {
  adhocStanding,
  isAdhoc,
  restoreCommand,
  WAITS_FOR_TERMINAL,
  type AdhocAgentLike,
  type AdhocLed,
} from './adhoc';

/** What is drawn where there is nothing to draw. */
export const NONE = '—';

/** The run states and activities qits-workspaces answers, as plain strings. */
type RunStated = AdhocAgentLike;

interface Waiting {
  readonly waitingOn?: string | null;
  readonly waitingOnSince?: string | null;
}

/**
 * How long ago an instant was, in the coarsest unit that is still true: `4m ago`, `2h ago`, `3d
 * ago`, and `just now` under a minute. An unparseable instant is {@link NONE}.
 */
export function relativeSince(iso: string, now: Date = new Date()): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return NONE;
  const seconds = Math.max(0, Math.round((now.getTime() - then) / 1000));
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

/**
 * How an agent's run state reads: whether it runs in its slot, waits for one, or was stopped. An
 * ad-hoc agent (qits-4758) waits for its leader's terminal instead, and only that starts it again
 * (`app-agent-status` names the command).
 */
export function runStateLabel(agent: RunStated): string {
  switch (adhocStanding(agent)) {
    case 'waiting':
      return WAITS_FOR_TERMINAL;
    case 'stopped':
      return 'stopped';
  }
  switch (agent.runState) {
    case 'RUNNING':
      return 'running';
    case 'QUEUED':
      return 'queued — no free slot yet';
    case 'STOPPED':
      return 'stopped — by a person; starts again when restarted or prompted';
    default:
      return String(agent.runState ?? 'unknown').toLowerCase();
  }
}

/**
 * What the agent waits on, from its open declared waits (qits-1229): `waiting on <labels> · 4m ago`.
 * The age is `waitingOnSince`'s, the oldest open wait's creation, and is left out when the service
 * does not send it. Null when the agent declares no wait. A declared wait is on a release request,
 * a CI run or a work item, never on a person: this line never says "you".
 */
export function agentWaitLabel(agent: Waiting, now?: Date): string | null {
  const on = agent.waitingOn?.trim();
  if (!on) return null;
  return agent.waitingOnSince
    ? `waiting on ${on} · ${relativeSince(agent.waitingOnSince, now)}`
    : `waiting on ${on}`;
}

/**
 * What a finished item's agent reads as (qits-1776): `done, awaiting acceptance` while its item is
 * VERIFIED (the work is finished and only waits for a person to accept it), `done` once it is DONE;
 * null for any other status. Case-insensitive.
 */
export function itemDoneLabel(entityStatus: string | null | undefined): string | null {
  switch (entityStatus?.trim().toUpperCase()) {
    case 'VERIFIED':
      return 'done, awaiting acceptance';
    case 'DONE':
      return 'done';
    default:
      return null;
  }
}

/**
 * What the agent waits on from its item's needs (qits-2494): the needs not met yet, while the agent
 * is neither working nor ended, declared no wait (a declared wait wins, {@link agentWaitLabel}) and
 * its item is not VERIFIED or DONE. The desk moves the item on by itself once they are met, so no
 * person is awaited. Empty otherwise.
 */
export function agentNeedsWait(
  agent: {
    readonly activity?: string | null;
    readonly entityStatus?: string | null;
  } & Waiting,
  needs: readonly NeedView[] | null | undefined,
): readonly NeedView[] {
  return mayWaitOnNeeds(agent) ? unmetNeeds(needs) : [];
}

/** Whether an agent may wait on its item's needs: it neither works nor declared a wait nor is done. */
export function mayWaitOnNeeds(
  agent: {
    readonly activity?: string | null;
    readonly entityStatus?: string | null;
  } & Waiting,
): boolean {
  if (agent.activity === 'BUSY' || agent.activity === 'ENDED') return false;
  return !agent.waitingOn?.trim() && !itemDoneLabel(agent.entityStatus);
}

/** The needs an agent waits on, in one line: `waits on qits-2347 (IMPLEMENTING), qits-2352 (REFINED)`. */
export function needsWaitLabel(needs: readonly NeedView[]): string | null {
  if (!needs.length) return null;
  const items = needs.map((need) =>
    need.currentStatus ? `${needName(need)} (${need.currentStatus})` : needName(need),
  );
  return `waits on ${items.join(', ')}`;
}

/**
 * What the agent is doing, from its daemon's hooks; null when nothing is reported. WAITING is
 * "waiting on you" only when nothing else explains the wait: the agent declared no wait (one on a
 * release request, a CI run or a work item is not a person's; {@link agentWaitLabel} says what it
 * waits on) and its item has no need left unmet (`unmetNeeds`, qits-2494; {@link agentNeedsWait}
 * says which). An agent that is neither working nor ended, on a VERIFIED or DONE item, is done
 * ({@link itemDoneLabel}, qits-1776), not idle and not waiting on you.
 */
export function activityLabel(
  activity: string | null | undefined,
  waitingOn?: string | null,
  entityStatus?: string | null,
  unmetNeedCount = 0,
): string | null {
  switch (activity) {
    case 'BUSY':
      return 'working';
    case 'ENDED':
      return 'ended';
  }
  const done = itemDoneLabel(entityStatus);
  if (done) return done;
  switch (activity) {
    case 'WAITING':
      return waitingOn?.trim() || unmetNeedCount > 0 ? null : 'waiting on you';
    case 'IDLE':
      return 'idle';
    default:
      return null;
  }
}

/**
 * Whether a person is awaited: the agent waits for input, declared no wait of its own, its item has
 * no need left unmet (`needs`, the item's needs as the work read holds them) and is not already
 * VERIFIED or DONE.
 */
export function waitsOnYou(
  agent: { readonly activity?: string | null; readonly entityStatus?: string | null } & Waiting,
  needs?: readonly NeedView[] | null,
): boolean {
  return (
    activityLabel(agent.activity, agent.waitingOn, agent.entityStatus, unmetNeeds(needs).length) ===
    'waiting on you'
  );
}

/**
 * {@link activityLabel}'s words for the person who looks: an ad-hoc agent somebody else leads never
 * waits on you, but on its leader (qits-4758).
 */
export function awaitedLabel(doing: string | null, opens: boolean): string | null {
  return doing === 'waiting on you' && !opens ? 'waiting on its leader' : doing;
}

/**
 * What an agent is called on screen: its work item's qualified id, else its display name (an ad-hoc
 * agent's, `Ad hoc 1`, qits-5788), else its name, else its id.
 */
export function agentName(agent: {
  readonly entityId?: string | null;
  readonly displayName?: string | null;
  readonly name?: string | null;
  readonly agentId?: string;
}): string {
  return agent.entityId?.trim() || shownName(agent) || agent.agentId || '';
}

/** The names of an agent: what people see it called, where it has one, and its identifier. */
interface Names {
  readonly displayName?: string | null;
  readonly name?: string | null;
}

/** What an agent's own name reads as; an older qits-workspaces answers no display name. */
function shownName(agent: Names): string {
  return agent.displayName?.trim() || agent.name?.trim() || '';
}

/** The name that commands, mentions and assignees use, where the agent is shown by another. */
export function identifierOf(agent: Names): string | undefined {
  const name = agent.name?.trim();
  return name && name !== shownName(agent) ? name : undefined;
}

/** The fields an agent's title is read from. */
type Titled = Parameters<typeof agentName>[0] & { readonly sessionName?: string | null };

/**
 * An agent's title (qits-5785): what its session is called, as qits-workspaces says it, for an ad-hoc
 * agent and a worker (`1/2 qits-12 Fix the login`, `1/3 Ad hoc 1`); {@link agentName} for any other.
 */
export function agentTitle(agent: Titled): string {
  return agent.sessionName?.trim() || agentName(agent);
}

/** What the agent itself is called, where its title, behind the counter, is something else. */
export function nameBesideTitle(agent: Titled): string | undefined {
  const name = shownName(agent);
  const titled = agent.sessionName?.trim().replace(/^\d+\/\d+ /, '');
  return titled && name && titled !== name ? name : undefined;
}

/** The agent fields what it waits on is read from: its item, and what it does. */
export interface NeedsAgent {
  readonly entityId?: string | null;
  readonly entityStatus?: string | null;
  readonly activity?: string | null;
  readonly waitingOn?: string | null;
}

/** A slot's runtime status, lower case; `runtime unknown` when none is reported. */
export function runtimeLabel(runtimeStatus: string | null | undefined): string {
  return runtimeStatus?.toLowerCase() ?? 'runtime unknown';
}

/** What a slot's placement fields hold. */
export interface Placed extends AdhocLed {
  readonly placement?: string | null;
  readonly runtimeStatus?: string | null;
  readonly queuedAt?: string | null;
  readonly daemonConnectedAt?: string | null;
  /** `lease` (qits-system's runner) or `nodes` (a container nodes-control placed), qits-5341. */
  readonly home?: string | null;
  /** The node nodes-control placed its container on, by its target's name. */
  readonly node?: string | null;
  readonly runtimeError?: string | null;
}

/**
 * How qits-workspaces starts the runtime detail of a workspace whose node nodes-control has heard
 * nothing of (qits-5341): the container most probably runs on, and is left alone.
 */
const NODE_AWAY = 'node away';

/** Whether a workspace's node is away, as its runtime detail says. */
export function nodeAway(slot: Pick<Placed, 'home' | 'runtimeError'>): boolean {
  return slot.home === 'nodes' && (slot.runtimeError ?? '').startsWith(NODE_AWAY);
}

/** Whether a workspace's container is placed through nodes-control, so its placement can be given up. */
export function placedOnNodes(slot: Pick<Placed, 'home'>): boolean {
  return slot.home === 'nodes';
}

/**
 * Whether a slot is placed on an execution target, rather than directly on the platform host.
 * qits-system renames the placement `RUNNER` to `TARGET` (epic qits-1481); both read the same
 * until every service has made the move.
 */
function isOnRunner(placement: string | null | undefined): boolean {
  return placement === 'RUNNER' || placement === 'TARGET';
}

/**
 * Where a slot stands and why, as one sentence: waiting for a slot, or offline; "on the platform
 * host" for a DIRECT slot. qits-1481 drops the runner's name from here — qits-workspaces-service
 * no longer sends `workspace.runner` — so this says only that a slot waits or is offline, with no
 * name; a later change says which target it is on. An ad-hoc workspace (qits-4758) runs on its
 * leader's machine and takes no slot.
 *
 * A workspace whose container nodes-control placed (`home: nodes`, qits-5341) names its node, and says
 * when that node is away (`nodeAway`); without a node yet its next start chooses one.
 */
export function placementNote(slot: Placed, now?: Date): string {
  if (isAdhoc(slot)) {
    if (slot.runtimeStatus === 'QUEUED') return WAITS_FOR_TERMINAL;
    if (slot.runtimeStatus === 'STOPPED') return `starts again with ${restoreCommand(null)}`;
    return 'on its leader’s machine, uses no slot';
  }
  if (placedOnNodes(slot)) {
    if (!slot.node) return 'no node yet: its next start chooses one';
    return nodeAway(slot) ? `on node ${slot.node}, which is away` : `on node ${slot.node}`;
  }
  if (!isOnRunner(slot.placement)) return 'on the platform host';
  switch (slot.runtimeStatus) {
    case 'QUEUED': {
      const since = slot.queuedAt ? ` since ${relativeSince(slot.queuedAt, now)}` : '';
      return `waiting for a runner${since}`;
    }
    case 'UNAVAILABLE': {
      const base = 'its runner is offline';
      return slot.daemonConnectedAt ? `${base} — the session is still up` : base;
    }
    default:
      return 'placed on a runner';
  }
}

/** What can be said about a slot's in-container daemon. */
export type DaemonState = 'connected' | 'gone' | 'not-running';

/**
 * The daemon, from the slot alone: connected while the container runs and the daemon reported in;
 * gone when it should be up and is not; not running when there is no container to hold one. An
 * UNAVAILABLE slot with a live daemon reads like a RUNNING one: its control socket rides the edge,
 * not the runner.
 */
export function daemonState(slot: Placed): DaemonState {
  const live =
    slot.runtimeStatus === 'RUNNING' ||
    (slot.runtimeStatus === 'UNAVAILABLE' && !!slot.daemonConnectedAt);
  if (!live) return 'not-running';
  return slot.daemonConnectedAt ? 'connected' : 'gone';
}
