import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as systemClient } from '../../../api/system/client.gen';
import { provideHeyApiClient } from '../../../api/system/client/client.gen';
import type { TargetRow } from '$core/system/targets.consumes';
import { systemGoldenMaster, systemGoldenMasters } from '../../../../testing/golden-masters';
import {
  CONNECTED,
  CONNECTED_WITH_LEASES,
  IN_MAINTENANCE,
  WITH_MAINTENANCE_SCHEDULE,
} from '../../../../testing/system-states';
import { TargetMaintenance } from './target-maintenance';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** `lab` out of maintenance, as "a connected target with leases" lists it. */
const outOfWindow = (): TargetRow =>
  systemGoldenMaster<TargetRow[]>(CONNECTED_WITH_LEASES, 'listTargets')[0];

/** `lab` in an ad hoc window without an end, as "a target with a maintenance schedule" lists it. */
const inWindow = (): TargetRow =>
  systemGoldenMaster<TargetRow[]>(WITH_MAINTENANCE_SCHEDULE, 'listTargets')[0];

const ID = outOfWindow().id ?? '';
const MAINTENANCE = `/system/api/targets/${ID}/maintenance`;
const SCHEDULES = `${MAINTENANCE}/schedules`;

/**
 * A target's Maintenance section (qits-3705): what it says of a window holding the target, and
 * the writes its forms send, each answered with qits-system's recording of it.
 */
describe('TargetMaintenance (qits-3705)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(systemClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function ticked(fixture: { detectChanges(): void }) {
    for (let i = 0; i < 3; i++) {
      TestBed.tick();
      await settle();
    }
    fixture.detectChanges();
  }

  function render(row: TargetRow) {
    const fixture = TestBed.createComponent(TargetMaintenance);
    fixture.componentRef.setInput('target', row);
    const changed = vi.fn();
    fixture.componentInstance.changed.subscribe(changed);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    return { fixture, element, changed };
  }

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  const button = (element: HTMLElement, label: string) =>
    [...element.querySelectorAll('button')].find((b) => text(b) === label);

  async function press(fixture: { detectChanges(): void }, target: HTMLButtonElement | undefined) {
    expect(target).toBeDefined();
    target!.click();
    await ticked(fixture);
  }

  async function type(
    fixture: { detectChanges(): void },
    element: HTMLElement,
    name: string,
    value: string,
  ) {
    const input = element.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await ticked(fixture);
    return input;
  }

  async function tick(fixture: { detectChanges(): void }, element: HTMLElement, name: string) {
    const input = element.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    input.checked = true;
    input.dispatchEvent(new Event('change'));
    await ticked(fixture);
  }

  it('says a target out of maintenance, and offers Start maintenance…', () => {
    const { element } = render(outOfWindow());
    expect(text(element)).toContain('Not in maintenance.');
    expect(button(element, 'Start maintenance…')).toBeDefined();
    expect(button(element, 'End maintenance')).toBeUndefined();
  });

  it('says the window holding the target, its kind and who started it, and offers End', () => {
    const { element } = render(inWindow());
    expect(text(element.querySelector('[data-maintenance-line]'))).toBe(
      'In maintenance until cleared (kernel upgrade)',
    );
    expect(text(element)).toMatch(/Ad hoc · started by an-operator .* · running leases finish/);
    expect(button(element, 'End maintenance')).toBeDefined();
    expect(button(element, 'Start maintenance…')).toBeUndefined();
  });

  it('says an ad hoc window still to start', () => {
    const row = inWindow();
    const { element } = render({
      ...row,
      maintenance: outOfWindow().maintenance,
      maintenanceWindow: {
        active: false,
        startsAt: '2099-01-01T08:00:00Z',
        until: null,
        reason: row.maintenanceWindow?.reason ?? null,
        leases: 'DRAIN',
        setBy: row.maintenanceWindow?.setBy ?? null,
        setAt: row.maintenanceWindow?.setAt ?? null,
      },
    });
    expect(text(element.querySelector('[data-maintenance-upcoming]'))).toBe(
      'Maintenance from 1 Jan 2099 08:00:00Z until cleared (kernel upgrade) · set by an-operator',
    );
    expect(button(element, 'End maintenance')).toBeDefined();
  });

  it('start-target-maintenance sent: Start sends until, reason and END, and the targets are read again', async () => {
    const { element, fixture, changed } = render(outOfWindow());
    await press(fixture, button(element, 'Start maintenance…'));
    await type(fixture, element, 'until', '2099-01-01T00:00');
    await type(fixture, element, 'reason', 'kernel upgrade');
    await tick(fixture, element, 'endLeases');
    await press(fixture, button(element, 'Start maintenance'));
    const sent = http.expectOne(MAINTENANCE);
    expect(sent.request.method).toBe('POST');
    expect(sent.request.body).toEqual({
      until: new Date('2099-01-01T00:00').toISOString(),
      reason: 'kernel upgrade',
      leases: 'END',
    });
    sent.flush(systemGoldenMaster(CONNECTED, 'setTargetMaintenance'));
    await ticked(fixture);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(element.querySelector('form')).toBeNull();
    expect(text(element.querySelector('[role="status"]'))).toContain('running leases were ended');
  });

  it('start-target-maintenance sent: with nothing filled in it drains until cleared', async () => {
    const { element, fixture } = render(outOfWindow());
    await press(fixture, button(element, 'Start maintenance…'));
    await press(fixture, button(element, 'Start maintenance'));
    const sent = http.expectOne(MAINTENANCE);
    expect(sent.request.body).toEqual({ leases: 'DRAIN' });
    sent.flush(systemGoldenMaster(CONNECTED, 'setTargetMaintenance'));
    await ticked(fixture);
  });

  it('takes no end in the past', async () => {
    const { element, fixture } = render(outOfWindow());
    await press(fixture, button(element, 'Start maintenance…'));
    const until = await type(fixture, element, 'until', '2000-01-01T00:00');
    expect(until.getAttribute('aria-invalid')).toBe('true');
    expect(button(element, 'Start maintenance')?.disabled).toBe(true);
  });

  it('start-target-maintenance sent: a caller without the write role is told it needs an admin role', async () => {
    const { element, fixture, changed } = render(outOfWindow());
    await press(fixture, button(element, 'Start maintenance…'));
    await press(fixture, button(element, 'Start maintenance'));
    http.expectOne(MAINTENANCE).flush(null, { status: 403, statusText: 'Forbidden' });
    await ticked(fixture);
    expect(text(element.querySelector('[role="alert"]'))).toBe('This needs an admin role.');
    expect(element.querySelector('form')).toBeTruthy();
    expect(changed).not.toHaveBeenCalled();
  });

  it('end-target-maintenance sent: End clears the ad hoc window', async () => {
    const { element, fixture, changed } = render(inWindow());
    await press(fixture, button(element, 'End maintenance'));
    const sent = http.expectOne(MAINTENANCE);
    expect(sent.request.method).toBe('DELETE');
    sent.flush(systemGoldenMaster(IN_MAINTENANCE, 'clearTargetMaintenance'));
    await ticked(fixture);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(text(element.querySelector('[role="status"]'))).toBe('Maintenance ended.');
  });

  it('show-target-maintenance-schedules, remove-target-maintenance-schedule sent: lists and removes a schedule', async () => {
    const { element, fixture, changed } = render(inWindow());
    await press(fixture, button(element, 'Schedules'));
    const recorded = systemGoldenMaster(
      WITH_MAINTENANCE_SCHEDULE,
      'listTargetMaintenanceSchedules',
    );
    http.expectOne(SCHEDULES).flush(recorded);
    await ticked(fixture);
    const rows = [...element.querySelectorAll('tbody tr')].map((row) =>
      [...row.querySelectorAll('td')].map((cell) => text(cell)),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].slice(0, 4)).toEqual([
      'Sat',
      '22:00–06:00 (next day) Europe/Berlin',
      '1 Jan 2026 00:00:00Z',
      'nightly backups added by an-operator',
    ]);
    await press(fixture, button(element, 'Remove'));
    const scheduleId = systemGoldenMasters.operation(
      WITH_MAINTENANCE_SCHEDULE,
      'removeTargetMaintenanceSchedule',
    ).params['scheduleId'];
    const removed = http.expectOne(`${SCHEDULES}/${scheduleId}`);
    expect(removed.request.method).toBe('DELETE');
    removed.flush(null, { status: 204, statusText: 'No Content' });
    await ticked(fixture);
    http.expectOne(SCHEDULES).flush([]);
    await ticked(fixture);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(text(element.querySelector('[data-maintenance-schedules] [role="status"]'))).toBe(
      'No recurring maintenance windows.',
    );
  });

  it('add-target-maintenance-schedule sent: Add schedule sends the days in week order, the times and the zone', async () => {
    const { element, fixture, changed } = render(inWindow());
    await press(fixture, button(element, 'Schedules'));
    http
      .expectOne(SCHEDULES)
      .flush(systemGoldenMaster(IN_MAINTENANCE, 'listTargetMaintenanceSchedules'));
    await ticked(fixture);
    await press(fixture, button(element, 'Add schedule…'));
    expect(button(element, 'Add schedule')?.disabled).toBe(true);
    await tick(fixture, element, 'day-SUNDAY');
    await tick(fixture, element, 'day-SATURDAY');
    await type(fixture, element, 'start', '22:00');
    await type(fixture, element, 'end', '06:00');
    await type(fixture, element, 'zone', 'Europe/Berlin');
    await type(fixture, element, 'scheduleReason', 'nightly backups');
    await press(fixture, button(element, 'Add schedule'));
    const sent = http.expectOne(
      (request) => request.url.endsWith(SCHEDULES) && request.method === 'POST',
    );
    expect(sent.request.body).toEqual(
      systemGoldenMasters.operation(IN_MAINTENANCE, 'addTargetMaintenanceSchedule').body,
    );
    sent.flush(systemGoldenMaster(IN_MAINTENANCE, 'addTargetMaintenanceSchedule'), {
      status: 201,
      statusText: 'Created',
    });
    await ticked(fixture);
    http
      .expectOne(SCHEDULES)
      .flush(systemGoldenMaster(WITH_MAINTENANCE_SCHEDULE, 'listTargetMaintenanceSchedules'));
    await ticked(fixture);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(text(element.querySelector('[role="status"]'))).toBe('Schedule added.');
    expect(element.querySelectorAll('tbody tr')).toHaveLength(1);
  });
});
