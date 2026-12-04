import type { QitsDomainEvent } from '@qits/angular';
import { payloadField, payloadIds, type WithPayload } from '$core/events/refresh-on';

/**
 * How the refinement room follows a room live (qits-3088): qits-projects' `RefinementRoomChanged`,
 * read through the app's one stream (`DomainEvents`, as `QITS_DOMAIN_EVENTS`), never the room's own
 * `/refinements/{id}/events` stream. Its payload names the room (`refinementId`, a number), its item
 * (`workId`, `qualifiedId`), its project (`projectId`) and what changed (`kind`).
 */
export const ROOM_EVENTS = ['RefinementRoomChanged'] as const;

/**
 * What a `RefinementRoomChanged` says changed:
 *
 * - `ROOM`: the room was opened or discarded;
 * - `SESSION`: the session's state (starting, running, stopped, failed, the desk's word);
 * - `CHAT`: the conversation moved to another command (the chat attaches again);
 * - `DRAFT`, `IMAGES`, `DESIGNS`: that part of the room.
 */
export type RoomChangeKind = 'ROOM' | 'SESSION' | 'CHAT' | 'DRAFT' | 'IMAGES' | 'DESIGNS';

/** The kind a `RefinementRoomChanged` names; undefined for another event. */
export function roomChangeKind(event: WithPayload): string | undefined {
  return event.name === ROOM_EVENTS[0] ? payloadField(event, 'kind') : undefined;
}

/**
 * Whether `event` changed one of `kinds` of the room `roomId`, or (for `ROOM`) opened or discarded a
 * room of the item `itemIds` names (its entity id, its qualified id): a room opened elsewhere has an
 * id this page does not know yet, and one discarded elsewhere is gone from the item.
 */
export function isRoomChange(
  event: WithPayload,
  kinds: readonly RoomChangeKind[],
  roomId: number | null | undefined,
  itemIds: readonly (string | null | undefined)[] = [],
): boolean {
  const kind = roomChangeKind(event) as RoomChangeKind | undefined;
  if (!kind || !kinds.includes(kind)) return false;
  if (roomId != null && payloadField(event, 'refinementId') === String(roomId)) return true;
  if (kind !== 'ROOM') return false;
  const ids = itemIds.filter((id): id is string => !!id);
  return (
    payloadIds(event).workIds.some((id) => ids.includes(id)) ||
    ids.includes(payloadField(event, 'qualifiedId') ?? '')
  );
}

/**
 * A `qitsResource`'s `refreshOn` for `kinds` of the room `roomId()` (read when the event arrives).
 */
export function roomRefresh(
  kinds: readonly RoomChangeKind[],
  roomId: () => number | null | undefined,
): { readonly names: readonly string[]; readonly when: (event: QitsDomainEvent) => boolean } {
  return { names: ROOM_EVENTS, when: (event) => isRoomChange(event, kinds, roomId()) };
}
