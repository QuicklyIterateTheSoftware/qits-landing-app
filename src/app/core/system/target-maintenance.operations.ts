import { qitsOperation } from '@qits/angular';
import {
  addTargetMaintenanceSchedule,
  clearTargetMaintenance,
  listTargetMaintenanceSchedules,
  removeTargetMaintenanceSchedule,
  setTargetMaintenance,
} from '../../api/system';
import { MAINTENANCE_SCHEDULES } from './target-maintenance.consumes';
import { STATUS_ONLY, TARGET_REFUSAL } from './targets.consumes';

/*
 * A target's maintenance windows (qits-3705), shown and set by the Maintenance section of its card
 * on the Targets page (`app-target-maintenance`); `target-maintenance.operations.pact.spec.ts`
 * binds each. The writes need qits:admin, qits:admin-agent, qits:desk-admin, qits:desk or
 * qits:system, like every other target write; the schedules' read admits qits:admin,
 * qits:admin-agent, qits:desk-admin, qits:system and qits:agent. A refusal is read as the other
 * target writes' (`TARGET_REFUSAL`) and said by `target-refusals.ts`. The two windows' starts and
 * ends publish `TargetMaintenanceStarted` / `TargetMaintenanceEnded`, which the page reads the list
 * again after; it also reads it again after each of these writes of its own.
 */

/**
 * `TARGET_MAINTENANCE_SET`: puts the target in maintenance, its ad hoc window (`{until?, reason?,
 * leases: DRAIN|END}`; no `until` is until cleared, DRAIN lets running leases finish, END ends
 * them when it starts). 200 with the target, which the page reads again from the list; 400 for a
 * malformed or past `until` or a reason over 1024 characters.
 */
export const TARGET_MAINTENANCE_SET = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'setTargetMaintenance',
  method: 'POST',
  call: setTargetMaintenance,
  consumes: STATUS_ONLY,
  errorConsumes: TARGET_REFUSAL,
});

/**
 * `TARGET_MAINTENANCE_CLEAR`: ends the target's ad hoc window now, active or still to start; its
 * schedules stay. 200 with the target (the same for a target without one).
 */
export const TARGET_MAINTENANCE_CLEAR = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'clearTargetMaintenance',
  method: 'DELETE',
  call: clearTargetMaintenance,
  consumes: STATUS_ONLY,
  errorConsumes: TARGET_REFUSAL,
});

/** `TARGET_MAINTENANCE_SCHEDULES`: the target's recurring windows, read when Schedules open. */
export const TARGET_MAINTENANCE_SCHEDULES = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'listTargetMaintenanceSchedules',
  method: 'GET',
  call: listTargetMaintenanceSchedules,
  consumes: MAINTENANCE_SCHEDULES,
});

/**
 * `TARGET_MAINTENANCE_SCHEDULE_ADD`: a recurring window (`{days?, start, end, zone, reason?}`,
 * HH:mm local time in an IANA zone; no days is every day; an end at or before the start runs over
 * midnight). 201 with the schedule; 400 for an unknown day, time or zone, or a 33rd schedule.
 * The Schedules list is read again after it.
 */
export const TARGET_MAINTENANCE_SCHEDULE_ADD = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'addTargetMaintenanceSchedule',
  method: 'POST',
  call: addTargetMaintenanceSchedule,
  consumes: STATUS_ONLY,
  errorConsumes: TARGET_REFUSAL,
});

/**
 * `TARGET_MAINTENANCE_SCHEDULE_REMOVE`: removes a recurring window (204); one active now ends with
 * it. The Schedules list and the targets are read again after it.
 */
export const TARGET_MAINTENANCE_SCHEDULE_REMOVE = qitsOperation({
  provider: 'qits-system-goservice',
  operationId: 'removeTargetMaintenanceSchedule',
  method: 'DELETE',
  call: removeTargetMaintenanceSchedule,
  consumes: STATUS_ONLY,
  errorConsumes: TARGET_REFUSAL,
});
