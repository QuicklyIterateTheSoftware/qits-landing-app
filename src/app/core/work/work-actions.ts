import type { ActionDetails, ActionVariant } from '$ui/components/action-button/action';
import type { ArchetypeEntry, DispatchPhase, LegalMove } from './archetypes.consumes';

/**
 * Which actions a work item's page offers, from qits-projects' archetype registry
 * (`ArchetypesStore`) for the item's archetype and status. Pure: the page maps each action to a
 * callback. By USER RULE the app holds no status model and no dispatch phases of its own: the
 * Agent and Status groups are exactly what the registry serves.
 *
 * Three groups, each left out when empty:
 *
 * - `agent`: a dispatch press, from `phases[status]`: "Dispatch" runs the whole `flow` (its
 *   popover lists the phases), the next phase's button (`next`, labelled by its word, e.g.
 *   "Implement") runs that one phase. Each is left out when the registry has none (`next` null,
 *   `flow` empty; a feature and a task have no phases).
 * - `status`: every move the registry serves out of the status, in its order (`transitions`), then
 *   Block wherever the Agent group has something to run; Unblock instead whenever the item is
 *   blocked (qits-3087). A CLOSE move ("Close as
 *   done", qits-1757) shows only while every direct child is closed (`allClosed`): the service
 *   refuses it otherwise (its CHILDREN_CLOSED gate), so the page holds it back until it can pass.
 *   A ticket's VERIFIED -> DONE move is held back unconditionally: the registry still lists it
 *   (the platform uses it itself, closing a ticket once its wrapper release finalizes), but every
 *   other caller gets a 409 (qits-150), so the page never offers it for a TICKET.
 * - `plan` (Edit, Reshape, Refinement room): Edit and Reshape at REPORTED and REFINED; TODO: the
 *   registry does not say yet when the plan can change. Refinement room (the item's room page,
 *   qits-3086) where the next phase is refine.
 *
 * `itemActions` adds a fourth group, `item` (qits-3087): Reserve for a person (or Unreserve),
 * Supersede and Delete.
 */

/** One action a work item's page can offer. */
export type WorkAction =
  | { readonly kind: 'dispatch'; readonly flow: readonly DispatchPhase[] }
  | { readonly kind: 'nextPhase'; readonly phase: DispatchPhase }
  | { readonly kind: 'move'; readonly move: LegalMove }
  | { readonly kind: 'block' | 'unblock' | 'edit' | 'reshape' | 'refine' }
  | { readonly kind: 'reserve'; readonly reserved: boolean }
  | { readonly kind: 'supersede' | 'delete'; readonly confirming: boolean };

/** The groups, in the order the page shows them. */
export type WorkActionGroupId = 'agent' | 'status' | 'plan' | 'item';

/** One non-empty group of available actions. */
export interface WorkActionGroup {
  readonly id: WorkActionGroupId;
  readonly actions: readonly WorkAction[];
}

/** Statuses where the plan can still change. TODO: from the registry, once it says so. */
const PLANNING: ReadonlySet<string> = new Set(['REPORTED', 'REFINED']);

/** The statuses a child counts as closed in, for a CLOSE move's CHILDREN_CLOSED gate. */
const CLOSED: ReadonlySet<string> = new Set(['DONE', 'DROPPED']);

/**
 * Whether a CLOSE move may show: the item has at least one direct child (an epic's features, a
 * feature's tasks) and every one of them is DONE or DROPPED. `children` are
 * their own statuses; undefined (not known) counts as none.
 */
export function allClosed(children: readonly (string | null | undefined)[] | undefined): boolean {
  return !!children?.length && children.every((status) => !!status && CLOSED.has(status));
}

/**
 * The actions available for `archetype` at `status`, by group; empty groups are left out.
 * `registry` is the archetype's registry entry: without it (not loaded yet) there are no Agent or
 * Status actions. `children` are the statuses of the item's direct children, for `allClosed`.
 * `blocked`: whether the item is blocked now (Unblock in place of Block).
 */
export function workActions(
  registry: ArchetypeEntry | undefined,
  archetype: string | undefined,
  status: string | null | undefined,
  children?: readonly (string | null | undefined)[],
  blocked = false,
): readonly WorkActionGroup[] {
  const s = status ?? '';
  const phases = registry?.phases?.[s];
  const closable = allClosed(children);
  // The registry still lists a ticket's VERIFIED -> DONE move: the platform uses it itself, once
  // the workspace's wrapper release request is finalized. Every other caller gets a 409 (qits-150),
  // so the page never offers it.
  const moves = (registry?.transitions?.[s] ?? [])
    .filter((m) => m.kind !== 'CLOSE' || closable)
    .filter((m) => !(archetype === 'TICKET' && m.to === 'DONE'));

  const agent: WorkAction[] = [];
  const flow = phases?.flow ?? [];
  if (flow.length) agent.push({ kind: 'dispatch', flow });
  if (phases?.next) agent.push({ kind: 'nextPhase', phase: phases.next });

  const moving: WorkAction[] = moves.map((move) => ({ kind: 'move', move }));
  if (blocked) moving.push({ kind: 'unblock' });
  else if (agent.length) moving.push({ kind: 'block' });

  const plan: WorkAction[] = [];
  if (PLANNING.has(s)) plan.push({ kind: 'edit' }, { kind: 'reshape' });
  if (phases?.next?.phase === 'refine') plan.push({ kind: 'refine' });

  const groups: WorkActionGroup[] = [
    { id: 'agent', actions: agent },
    { id: 'status', actions: moving },
    { id: 'plan', actions: plan },
  ];
  return groups.filter((g) => g.actions.length > 0);
}

/** What `itemActions` needs to know of the item besides its archetype and status. */
export interface ItemState {
  /** Whether it is reserved for a person; undefined until its own read is in. */
  readonly reserved?: boolean;
  /** Which two-press action waits for its second press. */
  readonly confirming?: 'supersede' | 'delete' | null;
}

/**
 * The `item` group (qits-3087, as qits-projects-frontend's entity page offers them):
 *
 * - Reserve for a person, or Unreserve: an epic or a ticket that is not closed, once its own read
 *   says whether it is reserved.
 * - Supersede: an epic past its first status (REPORTED) that the registry lets drop, still open.
 *   The service drops it and spawns its successor draft.
 * - Delete: a ticket. The service removes it with its comments and dossier.
 *
 * Supersede and Delete ask twice: the first press only arms them (`confirming`).
 */
export function itemActions(
  registry: ArchetypeEntry | undefined,
  archetype: string | undefined,
  status: string | null | undefined,
  state: ItemState = {},
): WorkActionGroup | undefined {
  const s = status ?? '';
  const open = s !== 'DONE' && s !== 'DROPPED';
  const actions: WorkAction[] = [];
  if ((archetype === 'EPIC' || archetype === 'TICKET') && open && state.reserved !== undefined) {
    actions.push({ kind: 'reserve', reserved: state.reserved });
  }
  const drops = (registry?.transitions?.[s] ?? []).some((move) => move.kind === 'DROP');
  if (archetype === 'EPIC' && s !== 'REPORTED' && open && drops) {
    actions.push({ kind: 'supersede', confirming: state.confirming === 'supersede' });
  }
  if (archetype === 'TICKET') {
    actions.push({ kind: 'delete', confirming: state.confirming === 'delete' });
  }
  return actions.length ? { id: 'item', actions } : undefined;
}

/** How an action looks: its label, its variant and, for Dispatch, its popover. */
export interface WorkActionLook {
  readonly label: string;
  readonly variant: ActionVariant;
  readonly details?: ActionDetails;
}

/** A status word as a label shows it: `IMPLEMENTED` → `implemented`, `READY_FOR_DEV` → `ready for dev`. */
const word = (status: string | undefined) => (status ?? '').toLowerCase().replaceAll('_', ' ');

/** A phase word as a button shows it: `implement` → `Implement`. */
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** How `action` looks on the page. */
export function lookOf(action: WorkAction): WorkActionLook {
  switch (action.kind) {
    case 'dispatch':
      return {
        label: 'Dispatch',
        variant: 'success',
        details: {
          title: 'Runs',
          items: action.flow.map((p) => `${p.phase ?? ''} → ${p.endsIn ?? ''}`),
        },
      };
    case 'nextPhase':
      return { label: capital(action.phase.phase ?? 'Next phase'), variant: 'muted' };
    case 'move':
      return moveLook(action.move);
    case 'block':
      return { label: 'Block', variant: 'muted' };
    case 'unblock':
      return { label: 'Unblock', variant: 'success' };
    case 'reserve':
      return action.reserved
        ? { label: 'Unreserve', variant: 'muted' }
        : { label: 'Reserve for a person', variant: 'muted' };
    case 'supersede':
      return { label: action.confirming ? 'Confirm supersede?' : 'Supersede', variant: 'danger' };
    case 'delete':
      return { label: action.confirming ? 'Confirm delete?' : 'Delete', variant: 'danger' };
    case 'edit':
      return { label: 'Edit', variant: 'muted' };
    case 'reshape':
      return { label: 'Reshape', variant: 'muted' };
    case 'refine':
      return { label: 'Refinement room', variant: 'muted' };
  }
}

/** A move's label and variant, by its kind; a kind this app does not know is a plain move. */
function moveLook(move: LegalMove): WorkActionLook {
  const to = word(move.to);
  switch (move.kind) {
    case 'FORWARD':
      return { label: `Mark ${to}`, variant: 'success' };
    case 'SKIP':
      return { label: `Skip to ${to}`, variant: 'muted' };
    case 'BACK':
      return { label: `Back to ${to}`, variant: 'muted' };
    case 'CLOSE':
      return { label: 'Close as done', variant: 'success' };
    case 'DROP':
      return { label: 'Drop', variant: 'danger' };
    case 'REOPEN':
      return { label: 'Reopen', variant: 'muted' };
    default:
      return { label: `Move to ${to}`, variant: 'muted' };
  }
}
