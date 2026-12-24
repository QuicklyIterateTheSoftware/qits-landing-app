import type { AssigneeType } from '../../api/projects';

/**
 * Who holds an epic or a ticket (qits-5034): a user or an agent, by type and id, with the name a
 * person reads. A holder from before the ids has a name alone.
 */
export interface Assignee {
  readonly name: string;
  readonly type?: AssigneeType;
  /** The user's subject at qits-idp, or the agent's id at qits-workspaces. Never shown. */
  readonly id?: string;
}

/** What qits-projects answers about a holder: all three members, `null` for none. */
export interface HeldItem {
  readonly assignee?: string | null;
  /** Not there at all in the answer of a qits-projects from before the ids. */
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
 * Whether the qits-projects that answered `item` takes a holder by type and id: its answer has the
 * member `assigneeType`, be it `null`. One from before the ids refuses the member, so it is sent
 * the name. Goes away once every qits-projects has the ids.
 */
export function takesAssigneeId(item: HeldItem | null | undefined): boolean {
  return item?.assigneeType !== undefined;
}

/**
 * Whether `a` and `b` are the same holder: by id. Where one has no id, only two without one are the
 * same, by name; before the ids (`byId` false) the name alone decides.
 */
export function sameAssignee(a: Assignee | null, b: Assignee | null, byId: boolean): boolean {
  if (!a || !b) return a === b;
  if (!byId || (!a.id && !b.id)) return a.name === b.name;
  return a.type === b.type && a.id === b.id;
}

/** How a write states a holder: the type with the id, or the name when it cannot. */
export function statedAssignee(assignee: Assignee, byId: boolean) {
  return byId && assignee.type && assignee.id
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
