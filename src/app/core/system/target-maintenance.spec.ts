import { systemGoldenMaster, systemGoldenMasters } from '../../../testing/golden-masters';
import {
  CONNECTED,
  CONNECTED_WITH_LEASES,
  IN_MAINTENANCE,
  WITH_MAINTENANCE_SCHEDULE,
} from '../../../testing/system-states';
import type { MaintenanceSchedule } from './target-maintenance.consumes';
import {
  emptySchedule,
  holdsAdHocWindow,
  inMaintenance,
  maintenanceBody,
  maintenanceDetail,
  maintenanceLine,
  scheduleBody,
  scheduleDays,
  scheduleValid,
  scheduleWindow,
  untilText,
  untilValid,
  upcomingWindowLine,
} from './target-maintenance';
import type { TargetRow } from './targets.consumes';

/** The recordings' instants are frozen at this one. */
const RECORDED_AT = Date.parse('2026-01-01T00:00:00Z');
const LATER = RECORDED_AT + 2 * 3_600_000;

/** `lab` in an ad hoc window without an end, as "a target with a maintenance schedule" lists it. */
const inWindow = (): TargetRow =>
  systemGoldenMaster<TargetRow[]>(WITH_MAINTENANCE_SCHEDULE, 'listTargets')[0];

/** `lab` out of maintenance, as "a connected target with leases" lists it. */
const outOfWindow = (): TargetRow =>
  systemGoldenMaster<TargetRow[]>(CONNECTED_WITH_LEASES, 'listTargets')[0];

/** `lab` as Start maintenance answered it in "a connected target": until a set time. */
const until = (): TargetRow => systemGoldenMaster<TargetRow>(CONNECTED, 'setTargetMaintenance');

/**
 * `lab` holding an ad hoc window that starts tomorrow and ends its leases: "a target in
 * maintenance"'s window moved a day ahead and made inactive, since no state records one to come.
 */
const upcoming = (): TargetRow => {
  const row = systemGoldenMaster<TargetRow>(IN_MAINTENANCE, 'getTarget');
  return {
    ...row,
    maintenance: outOfWindow().maintenance,
    maintenanceWindow: {
      reason: row.maintenanceWindow?.reason ?? null,
      setBy: row.maintenanceWindow?.setBy ?? null,
      setAt: row.maintenanceWindow?.setAt ?? null,
      active: false,
      startsAt: '2026-01-02T22:00:00Z',
      until: '2026-01-03T06:00:00Z',
      leases: 'END',
    },
  };
};

describe('target maintenance (qits-3705)', () => {
  it('says a window without an end as until cleared, with its reason', () => {
    expect(inMaintenance(inWindow())).toBe(true);
    expect(maintenanceLine(inWindow(), LATER)).toBe(
      'In maintenance until cleared (kernel upgrade)',
    );
  });

  it('says an end on the same day as its time, and another day as the whole instant', () => {
    expect(maintenanceLine(until(), LATER)).toBe('In maintenance until 00:00Z (kernel upgrade)');
    expect(untilText('2026-01-01T18:00:00Z', LATER)).toBe('until 18:00Z');
    expect(untilText('2026-01-02T18:00:00Z', LATER)).toBe('until 2 Jan 2026 18:00:00Z');
    expect(untilText(null, LATER)).toBe('until cleared');
  });

  it('says which kind of window, who started it and when, and what it does to leases', () => {
    expect(maintenanceDetail(inWindow(), LATER)).toBe(
      'Ad hoc · started by an-operator 2h ago · running leases finish, no new ones start',
    );
  });

  it('says nothing of maintenance for a target out of it', () => {
    expect(inMaintenance(outOfWindow())).toBe(false);
    expect(maintenanceLine(outOfWindow())).toBeUndefined();
    expect(maintenanceDetail(outOfWindow())).toBeUndefined();
    expect(upcomingWindowLine(outOfWindow())).toBeUndefined();
    expect(holdsAdHocWindow(outOfWindow())).toBe(false);
  });

  it('says an ad hoc window to come, and End clears it', () => {
    expect(upcomingWindowLine(upcoming(), LATER)).toBe(
      'Maintenance from 2 Jan 2026 22:00:00Z until 3 Jan 2026 06:00:00Z (kernel upgrade)' +
        ' · set by an-operator · running leases will be ended',
    );
    expect(holdsAdHocWindow(upcoming())).toBe(true);
    // The window holding the target now is the headline's, not an upcoming one.
    expect(upcomingWindowLine(inWindow(), LATER)).toBeUndefined();
  });

  it('says a schedule’s days, window and zone', () => {
    const [schedule] = systemGoldenMaster<MaintenanceSchedule[]>(
      WITH_MAINTENANCE_SCHEDULE,
      'listTargetMaintenanceSchedules',
    );
    expect(scheduleDays(schedule.days)).toBe('Sat');
    expect(scheduleWindow(schedule)).toBe('22:00–06:00 (next day) Europe/Berlin');
    expect(scheduleDays([])).toBe('Every day');
    expect(scheduleDays(['MONDAY', 'FRIDAY'])).toBe('Mon, Fri');
    expect(scheduleWindow({ start: '08:00', end: '08:00', zone: 'UTC' })).toBe(
      '08:00–08:00 (whole day) UTC',
    );
    expect(scheduleWindow({ start: '08:00', end: '12:00', zone: 'UTC' })).toBe('08:00–12:00 UTC');
  });

  it('sends DRAIN unless End running leases is ticked, and until and reason only when given', () => {
    expect(maintenanceBody({ until: '', reason: '  ', endLeases: false })).toEqual({
      leases: 'DRAIN',
    });
    const body = maintenanceBody({
      until: '2099-01-01T00:00',
      reason: 'kernel upgrade',
      endLeases: true,
    });
    expect(body.leases).toBe('END');
    expect(body.reason).toBe('kernel upgrade');
    expect(body.until).toBe(new Date('2099-01-01T00:00').toISOString());
  });

  it('takes no end in the past', () => {
    expect(untilValid({ until: '' }, LATER)).toBe(true);
    expect(untilValid({ until: '2099-01-01T00:00' }, LATER)).toBe(true);
    expect(untilValid({ until: '2000-01-01T00:00' }, LATER)).toBe(false);
    expect(untilValid({ until: 'not a time' }, LATER)).toBe(false);
  });

  it('sends a schedule as "a target in maintenance" recorded it, days in week order', () => {
    const recorded = systemGoldenMasters.operation(
      IN_MAINTENANCE,
      'addTargetMaintenanceSchedule',
    ).body;
    const draft = {
      ...emptySchedule('Europe/Berlin'),
      days: ['SUNDAY', 'SATURDAY'] as const,
      start: '22:00',
      end: '06:00',
      reason: 'nightly backups',
    };
    expect(scheduleValid(draft)).toBe(true);
    expect(scheduleBody(draft)).toEqual(recorded);
    expect(scheduleBody({ ...draft, days: [], reason: '' })).toEqual({
      start: '22:00',
      end: '06:00',
      zone: 'Europe/Berlin',
    });
    expect(scheduleValid({ ...draft, start: '25:00' })).toBe(false);
    expect(scheduleValid({ ...draft, zone: ' ' })).toBe(false);
  });
});
