import type { QitsDomainEvent } from '@qits/angular';
import { isAway, type Followed } from '$core/events/live-subjects';
import { payloadField, type WithPayload } from '$core/events/refresh-on';

/**
 * What says that a refinement room changed: the rows of its live stream (`room-live.ts`, qits-5603)
 * and, while there is none, qits-projects' event `RefinementRoomChanged` (qits-3088), read through
 * `QITS_DOMAIN_EVENTS`; never the room's own `/refinements/{id}/events` stream. Both have one payload names the room (`refinementId`, a number), its item
 * (`qualifiedId`), its project (`projectId`) and what changed (`kind`).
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
 * room of the item `item` names (its qualified id): a room opened elsewhere has an
 * id this page does not know yet, and one discarded elsewhere is gone from the item.
 */
export function isRoomChange(
  event: WithPayload,
  kinds: readonly RoomChangeKind[],
  roomId: number | null | undefined,
  item?: string,
): boolean {
  const kind = roomChangeKind(event) as RoomChangeKind | undefined;
  if (!kind || !kinds.includes(kind)) return false;
  if (roomId != null && payloadField(event, 'refinementId') === String(roomId)) return true;
  return kind === 'ROOM' && !!item && payloadField(event, 'qualifiedId') === item;
}

/**
 * A `qitsResource`'s `refreshOn` for `kinds` of the room `roomId()` (read when the event arrives),
 * while no stream tells of the room: beside it goes `followRoomChanges`.
 */
export function roomRefresh(
  kinds: readonly RoomChangeKind[],
  roomId: () => number | null | undefined,
  live: () => Followed<unknown> | undefined,
): { readonly names: readonly string[]; readonly when: (event: QitsDomainEvent) => boolean } {
  return {
    names: ROOM_EVENTS,
    when: (event) => isAway(live()) && isRoomChange(event, kinds, roomId()),
  };
}
