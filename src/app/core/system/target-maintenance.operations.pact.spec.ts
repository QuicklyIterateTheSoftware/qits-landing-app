import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as systemClient } from '../../api/system/client.gen';
import { provideHeyApiClient } from '../../api/system/client/client.gen';
import { addGoldenInteraction, assertPactPart } from '@qits/angular/testing';
import { isRecorded, systemGoldenMasters as masters } from '../../../testing/golden-masters';
import {
  CONNECTED,
  IN_MAINTENANCE,
  WITH_MAINTENANCE_SCHEDULE,
} from '../../../testing/system-states';
import type { InteractionSlug } from '../../interactions';
import {
  TARGET_MAINTENANCE_CLEAR,
  TARGET_MAINTENANCE_SCHEDULE_ADD,
  TARGET_MAINTENANCE_SCHEDULE_REMOVE,
  TARGET_MAINTENANCE_SCHEDULES,
  TARGET_MAINTENANCE_SET,
} from './target-maintenance.operations';

/**
 * The maintenance windows' part of qits-landing-app's pact with qits-system-goservice (qits-3705,
 * `target-maintenance.operations.ts`), in `pacts/qits-landing-app_qits-system-goservice.json` — the
 * same file `targets.operations.pact.spec.ts` owns the targets' part of (`assertPactPart`). The
 * list showing a target in maintenance is that spec's (`show-targets` in "a target with a
 * maintenance schedule").
 *
 * Start maintenance (`start-target-maintenance`, `setTargetMaintenance`) in "a connected target",
 * with the recorded body (until 2099, "kernel upgrade", DRAIN); End maintenance
 * (`end-target-maintenance`, `clearTargetMaintenance`) and Add schedule
 * (`add-target-maintenance-schedule`, Saturday and Sunday 22:00–06:00 Europe/Berlin) in "a target in
 * maintenance", where the Schedules list none; the Schedules list (`show-target-maintenance-schedules`) and Remove
 * (`remove-target-maintenance-schedule`, 204) in "a target with a maintenance schedule". Every
 * write binds the status only: the page reads the targets again after it. Each interaction skips
 * itself on a `@qits/system-goservice-golden-masters` pin that does not record it (before
 * 2026.1217.175428). Ids in a path are the states' params.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-system-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

/** The operations this spec owns in that file. */
const OPERATIONS = [
  'setTargetMaintenance',
  'clearTargetMaintenance',
  'listTargetMaintenanceSchedules',
  'addTargetMaintenanceSchedule',
  'removeTargetMaintenanceSchedule',
];

/** Each interaction: its state, operation and slug. */
const ROWS = [
  [CONNECTED, 'setTargetMaintenance', 'start-target-maintenance'],
  [IN_MAINTENANCE, 'clearTargetMaintenance', 'end-target-maintenance'],
  [
    WITH_MAINTENANCE_SCHEDULE,
    'listTargetMaintenanceSchedules',
    'show-target-maintenance-schedules',
  ],
  [IN_MAINTENANCE, 'addTargetMaintenanceSchedule', 'add-target-maintenance-schedule'],
  [
    WITH_MAINTENANCE_SCHEDULE,
    'removeTargetMaintenanceSchedule',
    'remove-target-maintenance-schedule',
  ],
] as const;

const recorded = (state: string, operationId: string) => isRecorded(state, operationId, masters);

/** Whether the pin records any of them: else the run writes no pact, and there is no part to compare. */
const ANY = ROWS.some(([state, operationId]) => recorded(state, operationId));

/** A state's param, as the recording names it. */
const param = (state: string, operationId: string, name: string): string =>
  masters.operation(state, operationId).params[name];

/** A recorded request body, as the provider replays it. */
const sent = <T>(state: string, operationId: string): T =>
  masters.operation(state, operationId).body as T;

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-maintenance-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** The interaction `slug` in `state`, binding `consumes` of `operationId`'s recorded answer. */
const given = (
  state: string,
  operationId: string,
  slug: InteractionSlug,
  consumes: readonly string[],
) =>
  addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction: slug },
    consumes,
  });

/** Runs `call` with the client pointed at the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(systemClient),
    ],
  });
  systemClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

describe('qits-landing-app → qits-system-goservice pact: the maintenance windows', () => {
  afterAll(() => {
    systemClient.setConfig({ baseUrl: '' });
    try {
      if (ANY) {
        assertPactPart(
          join(dir, `${CONSUMER}-${PROVIDER}.json`),
          COMMITTED,
          OPERATIONS,
          'QITS_GOLDEN_UPDATE',
        );
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('declares the provider this spec binds', () => {
    for (const operation of [
      TARGET_MAINTENANCE_SET,
      TARGET_MAINTENANCE_CLEAR,
      TARGET_MAINTENANCE_SCHEDULES,
      TARGET_MAINTENANCE_SCHEDULE_ADD,
      TARGET_MAINTENANCE_SCHEDULE_REMOVE,
    ]) {
      expect(operation.provider).toBe(PROVIDER);
    }
  });

  it.skipIf(!recorded(CONNECTED, 'setTargetMaintenance'))(
    'start-target-maintenance: Start maintenance puts the target in maintenance',
    () =>
      given(
        CONNECTED,
        'setTargetMaintenance',
        'start-target-maintenance',
        TARGET_MAINTENANCE_SET.consumes,
      ).executeTest(async (server) => {
        const id = param(CONNECTED, 'setTargetMaintenance', 'targetId');
        const body = sent<Parameters<typeof TARGET_MAINTENANCE_SET.fetch>[0]['body']>(
          CONNECTED,
          'setTargetMaintenance',
        );
        expect(body).toEqual({
          until: '2099-01-01T00:00:00Z',
          reason: 'kernel upgrade',
          leases: 'DRAIN',
        });
        const { response, error } = await at(server.url, () =>
          TARGET_MAINTENANCE_SET.fetch({ path: { id }, body }),
        );
        expect(error).toBeUndefined();
        expect(response?.status).toBe(200);
      }),
  );

  it.skipIf(!recorded(IN_MAINTENANCE, 'clearTargetMaintenance'))(
    'end-target-maintenance: End maintenance ends the ad hoc window',
    () =>
      given(
        IN_MAINTENANCE,
        'clearTargetMaintenance',
        'end-target-maintenance',
        TARGET_MAINTENANCE_CLEAR.consumes,
      ).executeTest(async (server) => {
        const id = param(IN_MAINTENANCE, 'clearTargetMaintenance', 'targetId');
        const { response, error } = await at(server.url, () =>
          TARGET_MAINTENANCE_CLEAR.fetch({ path: { id } }),
        );
        expect(error).toBeUndefined();
        expect(response?.status).toBe(200);
      }),
  );

  it.skipIf(!recorded(WITH_MAINTENANCE_SCHEDULE, 'listTargetMaintenanceSchedules'))(
    'show-target-maintenance-schedules: the Schedules list the target’s recurring windows',
    () =>
      given(
        WITH_MAINTENANCE_SCHEDULE,
        'listTargetMaintenanceSchedules',
        'show-target-maintenance-schedules',
        TARGET_MAINTENANCE_SCHEDULES.consumes,
      ).executeTest(async (server) => {
        const id = param(WITH_MAINTENANCE_SCHEDULE, 'listTargetMaintenanceSchedules', 'targetId');
        const { data, error } = await at(server.url, () =>
          TARGET_MAINTENANCE_SCHEDULES.fetch({ path: { id } }),
        );
        expect(error).toBeUndefined();
        const [schedule] = data ?? [];
        expect(data).toHaveLength(1);
        expect(schedule.days).toEqual(['SATURDAY']);
        expect(schedule.start).toBe('22:00');
        expect(schedule.end).toBe('06:00');
        expect(schedule.zone).toBe('Europe/Berlin');
        expect(schedule.reason).toBe('nightly backups');
        expect(schedule.createdBy).toBe('an-operator');
        expect(schedule.nextStartsAt).toBeTruthy();
      }),
  );

  it.skipIf(!recorded(IN_MAINTENANCE, 'listTargetMaintenanceSchedules'))(
    'show-target-maintenance-schedules: a target holding none lists none',
    () =>
      given(
        IN_MAINTENANCE,
        'listTargetMaintenanceSchedules',
        'show-target-maintenance-schedules',
        TARGET_MAINTENANCE_SCHEDULES.consumes,
      ).executeTest(async (server) => {
        const id = param(IN_MAINTENANCE, 'listTargetMaintenanceSchedules', 'targetId');
        const { data, error } = await at(server.url, () =>
          TARGET_MAINTENANCE_SCHEDULES.fetch({ path: { id } }),
        );
        expect(error).toBeUndefined();
        expect(data).toEqual([]);
      }),
  );

  it.skipIf(!recorded(IN_MAINTENANCE, 'addTargetMaintenanceSchedule'))(
    'add-target-maintenance-schedule: Add schedule adds a recurring window',
    () =>
      given(
        IN_MAINTENANCE,
        'addTargetMaintenanceSchedule',
        'add-target-maintenance-schedule',
        TARGET_MAINTENANCE_SCHEDULE_ADD.consumes,
      ).executeTest(async (server) => {
        const id = param(IN_MAINTENANCE, 'addTargetMaintenanceSchedule', 'targetId');
        const body = sent<Parameters<typeof TARGET_MAINTENANCE_SCHEDULE_ADD.fetch>[0]['body']>(
          IN_MAINTENANCE,
          'addTargetMaintenanceSchedule',
        );
        const { response, error } = await at(server.url, () =>
          TARGET_MAINTENANCE_SCHEDULE_ADD.fetch({ path: { id }, body }),
        );
        expect(error).toBeUndefined();
        expect(response?.status).toBe(201);
      }),
  );

  it.skipIf(!recorded(WITH_MAINTENANCE_SCHEDULE, 'removeTargetMaintenanceSchedule'))(
    'remove-target-maintenance-schedule: Remove takes a recurring window away',
    () =>
      given(
        WITH_MAINTENANCE_SCHEDULE,
        'removeTargetMaintenanceSchedule',
        'remove-target-maintenance-schedule',
        TARGET_MAINTENANCE_SCHEDULE_REMOVE.consumes,
      ).executeTest(async (server) => {
        const op = 'removeTargetMaintenanceSchedule';
        const id = param(WITH_MAINTENANCE_SCHEDULE, op, 'targetId');
        const scheduleId = param(WITH_MAINTENANCE_SCHEDULE, op, 'scheduleId');
        const { response, error } = await at(server.url, () =>
          TARGET_MAINTENANCE_SCHEDULE_REMOVE.fetch({ path: { id, scheduleId } }),
        );
        expect(error).toBeUndefined();
        expect(response?.status).toBe(204);
      }),
  );
});
