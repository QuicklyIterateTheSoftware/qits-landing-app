import type { Followed } from '$core/events/live-subjects';
import { isRoomChange, roomChangeKind, roomRefresh } from './room-events';

/** A `RefinementRoomChanged` as qits-projects publishes it (qits-3088), payload a JSON string. */
const changed = (kind: string, refinementId: number | string = 7, more: object = {}) => ({
  name: 'RefinementRoomChanged',
  payload: JSON.stringify({
    projectId: 'p1',
    workId: 'w1',
    qualifiedId: 'qits-3088',
    refinementId,
    kind,
    changedAt: '2026-12-04T12:00:00Z',
    ...more,
  }),
});

describe('room events', () => {
  it('reads the kind of a RefinementRoomChanged only', () => {
    expect(roomChangeKind(changed('DRAFT'))).toBe('DRAFT');
    expect(roomChangeKind({ name: 'EntityTransitioned', payload: '{"kind":"DRAFT"}' })).toBe(
      undefined,
    );
  });

  it('matches a change of the room by its id and kind', () => {
    expect(isRoomChange(changed('SESSION'), ['SESSION', 'CHAT'], 7)).toBe(true);
    expect(isRoomChange(changed('SESSION', '7'), ['SESSION'], 7)).toBe(true);
    expect(isRoomChange(changed('SESSION', 8), ['SESSION'], 7)).toBe(false);
    expect(isRoomChange(changed('DRAFT'), ['SESSION'], 7)).toBe(false);
  });

  it('matches a room of the item opened or discarded elsewhere by the item’s qualified id', () => {
    expect(isRoomChange(changed('ROOM', 9), ['ROOM'], undefined, 'qits-3088')).toBe(true);
    expect(isRoomChange(changed('ROOM', 9), ['ROOM'], 7, 'qits-308')).toBe(false);
    expect(isRoomChange(changed('ROOM', 9), ['ROOM'], 7, undefined)).toBe(false);
    // Its UUID names nothing here (qits-4931).
    expect(isRoomChange(changed('ROOM', 9), ['ROOM'], 7, 'w1')).toBe(false);
    // Only a ROOM change is matched by its item: another room's session is not this room's.
    expect(isRoomChange(changed('SESSION', 9), ['SESSION'], 7, 'qits-3088')).toBe(false);
  });

  it('gives a refreshOn that reads the room id when the event arrives, while no stream tells', () => {
    let id: number | undefined;
    let live: Followed<unknown> | undefined;
    const refresh = roomRefresh(
      ['IMAGES'],
      () => id,
      () => live,
    );
    expect(refresh.names).toEqual(['RefinementRoomChanged']);
    expect(refresh.when(changed('IMAGES'))).toBe(false);
    id = 7;
    expect(refresh.when(changed('IMAGES'))).toBe(true);
    expect(refresh.when(changed('DESIGNS'))).toBe(false);
    live = { live: null, mode: () => 'live' } as unknown as Followed<unknown>;
    expect(refresh.when(changed('IMAGES'))).toBe(false);
  });
});
