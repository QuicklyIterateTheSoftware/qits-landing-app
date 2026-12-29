import { InjectionToken, signal, type Signal } from '@angular/core';
import type { QitsDomainEvent } from '@qits/angular';
import { followChanged } from '$core/events/live-changes';
import { followSubject, LiveChanges, type Followed } from '$core/events/live-subjects';
import { rowsAsEvents } from '$core/events/row-events';
import { PROJECTS_LIVE_PATH } from '$core/projects/projects-live';
import type { Reloadable } from '$core/resources/owed-reload';
import { isRoomChange, ROOM_EVENTS, roomChangeKind, type RoomChangeKind } from './room-events';

/** A refinement room as its live stream tells it: each row as a `RefinementRoomChanged`. */
export type RoomLive = Signal<Followed<LiveChanges<QitsDomainEvent>> | undefined>;

/**
 * The live stream of the room on show, which the room's page provides to its parts, so that all of
 * them follow one. Without a provider there is none, and a part follows the events.
 */
export const ROOM_LIVE = new InjectionToken<RoomLive>('ROOM_LIVE', {
  providedIn: 'root',
  factory: () => signal(undefined),
});

/**
 * Follows the refinement room of the work item `item` names, while the caller lives (qits-5603), on
 * qits-projects' live stream. An item without a room is followed too: a row says that one opened.
 * Call it in an injection context.
 */
export function followRoom(item: () => string | undefined): RoomLive {
  return followSubject(item, (streams, name) =>
    streams.subject(
      'projects',
      `${PROJECTS_LIVE_PATH}?refinement=${encodeURIComponent(name)}`,
      () => new LiveChanges(rowsAsEvents('room', ROOM_EVENTS[0])),
    ),
  );
}

/** Reads `resource` again when the stream says that one of `kinds` of the room `roomId()` changed. */
export function followRoomChanges(
  live: RoomLive,
  resource: Reloadable,
  kinds: readonly RoomChangeKind[],
  roomId: () => number | null | undefined,
  item?: () => string | undefined,
): void {
  followChanged(live, resource, (rows) =>
    rows.some((row) => isRoomChange(row, kinds, roomId(), item?.())),
  );
}

/**
 * Reads `resource`, a list of the project's rooms, again when the stream says that one of `kinds` of any
 * of them changed. A room's stream tells of the project's other rooms only when they open, go or
 * change their session.
 */
export function followProjectRooms(
  live: RoomLive,
  resource: Reloadable,
  kinds: readonly string[],
): void {
  followChanged(live, resource, (rows) =>
    rows.some((row) => kinds.includes(roomChangeKind(row) ?? '')),
  );
}
