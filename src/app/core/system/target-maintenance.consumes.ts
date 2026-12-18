import type { Consumed } from '@qits/angular';
import type { ListTargetMaintenanceSchedulesResponses } from '../../api/system';

/**
 * What the app reads from qits-system's maintenance doors (qits-3705): each operation in
 * `target-maintenance.operations.ts` declares one of these as its `consumes`, and
 * `target-maintenance.operations.pact.spec.ts` binds the same lists.
 */

/**
 * `TARGET_MAINTENANCE_SCHEDULES`: a target's recurring maintenance windows, oldest first, as the
 * card's Schedules list shows them: the days a window starts on, its start and end (HH:mm local
 * time in its zone), the zone, why, who added it and when its next window starts.
 */
export const MAINTENANCE_SCHEDULES = [
  '[].id',
  '[].days',
  '[].start',
  '[].end',
  '[].zone',
  '[].reason',
  '[].createdBy',
  '[].nextStartsAt',
] as const;

/** A target's schedules, cut to what the card reads. */
export type MaintenanceSchedules = Consumed<
  ListTargetMaintenanceSchedulesResponses[200],
  typeof MAINTENANCE_SCHEDULES
>;

/** One recurring maintenance window. */
export type MaintenanceSchedule = MaintenanceSchedules[number];
