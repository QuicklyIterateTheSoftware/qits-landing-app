import { REFINER_AGENT } from '$core/named-agents/named-agents';
import type { AssigneeType } from '../../api/projects';

/** What the Assignee menu calls starting a new worker for the item (qits-5414). */
export const NEW_AGENT_LABEL = 'New agent';

/** The Refiner named agent's assignee name (qits-6152, qits-6153). */
export const REFINER_ASSIGNEE = REFINER_AGENT;

/**
 * Who holds an epic or a ticket (qits-5034): a user or an agent, by type and id, with the name a
 * person reads. A holder from before the ids has a name alone. `newWorker` is a form choice only:
 * on Save, a new worker is created together with the item (qits-5414).
 */
export interface Assignee {
  readonly name: string;
  readonly type?: AssigneeType;
  /** The user's subject at qits-idp, or the agent's id at qits-workspaces. Never shown. */
  readonly id?: string;
  /** True when the choice means starting a new worker on Save (qits-5414). */
  readonly newWorker?: true;
}

/** The form choice that starts a new worker together with the item on Save (qits-5414). */
export const NEW_AGENT: Assignee = { name: NEW_AGENT_LABEL, newWorker: true };

/** Whether `assignee` is the form choice to start a new worker on Save (qits-5414). */
export function isNewAgent(assignee: Assignee | null | undefined): boolean {
  return assignee?.newWorker === true;
}

/** What qits-projects answers about a holder: all three members, `null` for none. */
export interface HeldItem {
  readonly assignee?: string | null;
  readonly assigneeType?: AssigneeType | null;
  readonly assigneeId?: string | null;
}

/** Who holds `item`; null for nobody. */
export function assigneeOf(item: HeldItem | null | undefined): Assignee | null {
  const name = item?.assignee?.trim();
  if (!name) return null;
  return item?.assigneeType && item.assigneeId
    ? { name, type: item.assigneeType, id: item.assigneeId }
    : { name };
}

/**
 * Whether anyone holds `item` (by name, or by type and id), matching `holderKey(entry) !== UNASSIGNED`
 * so `WorkGraph` and `AssigneeFilter` agree on whether an item is assigned (qits-6079).
 */
export function hasAssignee(item: HeldItem | null | undefined): boolean {
  return Boolean(item?.assignee?.trim() || (item?.assigneeType && item?.assigneeId));
}

/**
 * Whether `item` is held by the Refiner named agent (qits-6152, qits-6153): matches both
 * name-only rows (`assignee: 'refiner', assigneeType: null`) and agent-id rows
 * (`assignee: 'refiner', assigneeType: 'AGENT'`), never a human `USER` who happens to share
 * the name.
 */
export function isRefinerAssignee(item: HeldItem | null | undefined): boolean {
  return item?.assignee?.trim().toLowerCase() === REFINER_ASSIGNEE && item?.assigneeType !== 'USER';
}

/**
 * Whether `item` is held by someone whose ownership places open pre-`VERIFIED` work on In
 * Progress (qits-6152): any holder other than the Refiner named agent.
 */
export function hasInProgressAssignee(item: HeldItem | null | undefined): boolean {
  return hasAssignee(item) && !isRefinerAssignee(item);
}

/**
 * Whether `a` and `b` are the same holder: by id. Where one has no id, only two without one are the
 * same, by name.
 */
export function sameAssignee(a: Assignee | null, b: Assignee | null): boolean {
  if (!a || !b) return a === b;
  if (a.newWorker || b.newWorker) return a.newWorker === b.newWorker;
  if (!a.id && !b.id) return a.name === b.name;
  return a.type === b.type && a.id === b.id;
}

/** How a write states a holder: the type with the id, or the name of one that has no id. */
export function statedAssignee(assignee: Assignee) {
  return assignee.type && assignee.id
    ? { assigneeType: assignee.type, assigneeId: assignee.id }
    : { assignee: assignee.name };
}

/**
 * Who a write says holds the item now (qits-5133): the holder as the person saw it, by id, else by
 * name. qits-projects changes or clears the assignee of a held item only when this is right.
 */
export function expectedAssignee(shown: Assignee | null) {
  return shown && !shown.id
    ? { expectedAssignee: shown.name }
    : { expectedAssigneeId: shown?.id ?? null };
}

/** What a user or an agent is called here, and its id. */
interface Named {
  readonly id?: string | null;
  readonly name?: string | null;
}

/** The holder a user or an agent makes; null while it lacks a name or an id. */
export function asAssignee(type: AssigneeType, { id, name }: Named): Assignee | null {
  return id && name?.trim() ? { type, id, name: name.trim() } : null;
}

/**
 * What an agent is called as a holder, as qits-projects names it: its own name, else the qualified
 * id of the item it was dispatched onto.
 */
export function agentHolderName(agent: {
  readonly name?: string | null;
  readonly entityId?: string | null;
}): string {
  return agent.name?.trim() || agent.entityId?.trim() || '';
}
