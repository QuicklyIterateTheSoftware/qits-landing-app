import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient as provideReleaseClient } from '../../../api/release/client/client.gen';
import { client as systemClient } from '../../../api/system/client.gen';
import { provideHeyApiClient } from '../../../api/system/client/client.gen';
import type { TargetLease } from '$core/system/leases.consumes';
import { TARGETS_POLL_MS } from '$core/system/target-events';
import type { TargetRow } from '$core/system/targets.consumes';
import { releaseGoldenMasters, systemGoldenMaster } from '../../../../testing/golden-masters';
import { IDLE_PREPARER, onTarget } from '../../../../testing/preparer-states';
import {
  CONNECTED_WITH_LEASES,
  RUNNING_RELEASE_LEASE,
  WITH_MAINTENANCE_SCHEDULE,
} from '../../../../testing/system-states';
import { chipClass } from '$ui/components/chip/chip';
import { TargetCard } from './target-card';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** `lab`, as "a connected target with leases" lists it. */
const recorded = (): TargetRow =>
  systemGoldenMaster<TargetRow[]>(CONNECTED_WITH_LEASES, 'listTargets')[0];

const ID = recorded().id ?? '';
const TARGET = `/system/api/targets/${ID}`;
const LEASES = `/system/api/leases?targetId=${ID}`;
const PREPARERS = '/release/api/preparers';

/**
 * `lab`'s recorded leases of its slots ("a connected target with leases").
 */
const slotLeases = (): TargetLease[] =>
  systemGoldenMaster<TargetLease[]>(CONNECTED_WITH_LEASES, 'listLeases');

/**
 * Those with a RELEASE one beside them, "a running release lease"'s (step `rr-1-build`, placed on
 * `lab`). No pinned state records a target's list holding one.
 */
const leases = (): TargetLease[] => [
  ...slotLeases(),
  ...systemGoldenMaster<TargetLease[]>(RUNNING_RELEASE_LEASE, 'listLeases'),
];

/**
 * A target's card (qits-2351) on its Leases, on what its screenshots cannot show: a RELEASE lease and
 * the release preparer's in the answer, and the clock. Each answer is derived from qits-system's
 * recordings, as each helper says.
 */
describe('TargetCard: leases', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(systemClient),
        provideReleaseClient(releaseClient),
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
    const fixture = TestBed.createComponent(TargetCard);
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

  it('shows no release memory and no release lease, and sets none (qits-6002)', async () => {
    // As qits-system still answers a target: release memory offered, a RELEASE lease held.
    const releaseMemory = { total: 8000, used: 4000, free: 4000 };
    const { element, fixture } = render({ ...recorded(), releaseMemory } as TargetRow);
    const types = [...element.querySelectorAll('tbody tr')].map((row) =>
      text(row.firstElementChild),
    );
    expect(types).toEqual(['workspace', 'desk']);
    await press(fixture, button(element, 'Leases'));
    http.expectOne(LEASES).flush(leases());
    http.expectOne(PREPARERS).flush({ preparers: [] });
    await ticked(fixture);
    const rows = [...element.querySelectorAll('[data-leases] tbody tr')];
    expect(rows.map((row) => text(row.firstElementChild))).toEqual(
      slotLeases().map((lease) => lease.slotType),
    );
    await press(fixture, button(element, 'Edit'));
    expect(element.querySelector('form')).toBeTruthy();
    expect(element.querySelector('input[name="releaseMemory"]')).toBeNull();
    expect(text(element)).not.toMatch(/release (memory|leases?)/i);
    expect(text(element)).not.toContain('RELEASE');
  });

  it('reads the leases again every 5 s while they are open (qits-5566)', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    onTestFinished(() => void vi.useRealTimers());
    const { element, fixture } = render(recorded());
    await press(fixture, button(element, 'Leases'));
    const answer = (rows: TargetLease[]) => {
      http.expectOne(LEASES).flush(rows);
      http.expectOne(PREPARERS).flush({ preparers: [] });
    };
    answer(leases());
    await ticked(fixture);
    vi.advanceTimersByTime(TARGETS_POLL_MS);
    await ticked(fixture);
    const [first] = leases();
    answer([first]);
    await ticked(fixture);
    expect(element.querySelectorAll('table[aria-label="lab leases"] tbody tr')).toHaveLength(1);
    await press(fixture, button(element, 'Leases'));
    vi.advanceTimersByTime(4 * TARGETS_POLL_MS);
    await ticked(fixture);
    http.expectNone(() => true);
  });

  it('scrolls the leases table in a box of its own, its long values kept wide on a phone (qits-4374)', async () => {
    const { fixture, element } = render(recorded());
    await press(fixture, button(element, 'Leases'));
    const ref = '8273c743-e0bb-4d93-90d4-391aa10d9151';
    const detail = 'target lab has no free workspace slot; it waits for another one to end there';
    const long = leases().map((lease) => ({ ...lease, ownerRef: ref, detail }));
    http.expectOne(LEASES).flush(long);
    http.expectOne(PREPARERS).flush([]);
    await ticked(fixture);
    const tables = [...element.querySelectorAll('[data-leases] table')];
    expect(tables.map((table) => table.getAttribute('aria-label'))).toEqual(['lab leases']);
    const [table] = tables;
    // The columns, by header, whose cells do not shrink below a readable width on a phone.
    const headers = [...table.querySelectorAll('thead th')].map((th) => text(th));
    const cells = [...table.querySelectorAll('tbody tr:first-child td')];
    expect(headers.filter((_, i) => cells[i].classList.contains('max-md:min-w-48'))).toEqual([
      'Ref',
      'Detail',
    ]);
    // Each value is announced with its column.
    for (const th of table.querySelectorAll('thead th'))
      expect(th.getAttribute('scope')).toBe('col');
    expect(table.parentElement!.classList).toContain('overflow-x-auto');
    // Every value whole in its cell, none cut or left out.
    expect(text(table.querySelector('tbody tr'))).toContain(ref);
    expect(text(table.querySelector('tbody tr'))).toContain(detail);
  });

  it('says a target holds no leases when it holds none', async () => {
    const { element, fixture } = render(recorded());
    await press(fixture, button(element, 'Leases'));
    http.expectOne(LEASES).flush([]);
    http.expectOne(PREPARERS).flush({ preparers: [] });
    await ticked(fixture);
    expect(text(element.querySelector('[data-leases] [role="status"]'))).toBe(
      'This target holds no leases.',
    );
    expect(element.querySelector('[data-leases] table')).toBeNull();
  });

  /** The recorded release lease as the target's preparer holds it (qits-4253); no state lists one. */
  const preparerLease = (): TargetLease => ({
    ...systemGoldenMaster<TargetLease[]>(RUNNING_RELEASE_LEASE, 'listLeases')[0],
    id: '00000000-0000-4000-8000-000000000041',
    ownerRef: `preparer-${ID}`,
    role: 'PREPARER',
  });

  it('shows the preparer as a block of its own, never as a row of the leases', async () => {
    const { element, fixture } = render(recorded());
    await press(fixture, button(element, 'Leases'));
    http.expectOne(LEASES).flush([...leases(), preparerLease()]);
    http
      .expectOne(PREPARERS)
      .flush(onTarget(releaseGoldenMasters.body(IDLE_PREPARER, 'getReleasePreparers')));
    await ticked(fixture);
    expect(element.querySelectorAll('[data-leases] tbody tr')).toHaveLength(slotLeases().length);
    expect(text(element.querySelector('[data-leases]'))).not.toContain('preparer-');
    const block = element.querySelector('section[app-target-preparer]');
    expect(block?.getAttribute('aria-label')).toBe('lab preparer');
    expect(text(block)).toContain('idle, limit 128 MB');
  });

  it('keeps the other leases when the preparer cannot be read', async () => {
    const { element, fixture } = render(recorded());
    await press(fixture, button(element, 'Leases'));
    http.expectOne(LEASES).flush([...leases(), preparerLease()]);
    http.expectOne(PREPARERS).flush(null, { status: 503, statusText: 'Service Unavailable' });
    await ticked(fixture);
    expect([...element.querySelectorAll('[role="alert"]')].map((a) => text(a))).toEqual([
      expect.stringContaining('This target’s preparer could not be read.'),
    ]);
    expect(element.querySelectorAll('[data-leases] tbody tr')).toHaveLength(slotLeases().length);
  });

  it('says a target holds no other leases when the preparer’s is its only one', async () => {
    const { element, fixture } = render(recorded());
    await press(fixture, button(element, 'Leases'));
    http.expectOne(LEASES).flush([preparerLease()]);
    http
      .expectOne(PREPARERS)
      .flush(onTarget(releaseGoldenMasters.body(IDLE_PREPARER, 'getReleasePreparers')));
    await ticked(fixture);
    expect(text(element.querySelector('[data-leases] [role="status"]'))).toBe(
      'This target holds no other leases.',
    );
  });

  it('edit-target sent: a caller without the write role is told it needs an admin role', async () => {
    const { element, fixture, changed } = render(recorded());
    await press(fixture, button(element, 'Edit'));
    await type(fixture, element, 'description', 'the lab box, rebuilt');
    await press(fixture, button(element, 'Save'));
    http.expectOne(TARGET).flush(null, { status: 403, statusText: 'Forbidden' });
    await ticked(fixture);
    expect(text(element.querySelector('[role="alert"]'))).toBe('This needs an admin role.');
    // The draft stays open; nothing was changed.
    expect(element.querySelector('form')).toBeTruthy();
    expect(changed).not.toHaveBeenCalled();
  });
});

/**
 * A target's card on its connection (qits-3630): a runner draining before its upgrade shows as
 * Upgrading, from which version to which, not as Disconnected. No pinned state records a target
 * upgrading yet, so the recorded connected target is given the fields qits-system sends.
 */
describe('TargetCard: connection (qits-3630)', () => {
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
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  function render(
    row: Omit<TargetRow, 'connectionState'> & Partial<Pick<TargetRow, 'connectionState'>>,
  ) {
    const fixture = TestBed.createComponent(TargetCard);
    fixture.componentRef.setInput('target', row);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const chip = element.querySelector('[data-connection]');
    const line = text(element.querySelector('[data-connection-line]'));
    return { chip: text(chip), tone: chip?.className ?? '', line };
  }

  it('shows a connected target as Connected', () => {
    const { chip, tone } = render({ ...recorded(), connectionState: 'CONNECTED' });
    expect(chip).toBe('Connected');
    expect(tone).toContain(chipClass('ok'));
  });

  it('shows an upgrading target as Upgrading, from and to which version, finishing its leases', () => {
    const { chip, tone, line } = render({
      ...recorded(),
      connected: false,
      connectionState: 'UPGRADING',
      upgradingFrom: '2026.1208.1',
      upgradingTo: '2026.1209.1',
      upgradingSince: null,
    });
    expect(chip).toBe('Upgrading');
    expect(tone).toContain(chipClass('waiting'));
    expect(line).toBe(
      'Upgrading runner from 2026.1208.1 to 2026.1209.1 · finishes its leases first, takes no new ones',
    );
  });

  it('shows a disconnected target as Disconnected', () => {
    const { chip, tone, line } = render({
      ...recorded(),
      connected: false,
      connectionState: 'DISCONNECTED',
    });
    expect(chip).toBe('Disconnected');
    expect(tone).toContain(chipClass('neutral'));
    expect(line).toMatch(/^Last seen /);
  });

  it('falls back to connected from a service that sends no connectionState', () => {
    // The recording with its `connectionState` taken out: newer recordings carry one (qits-3661).
    const { connectionState: _sent, ...row } = recorded();
    expect('connectionState' in row).toBe(false);
    expect(render(row).chip).toBe('Connected');
    expect(render({ ...row, connected: false }).chip).toBe('Disconnected');
  });
});

/**
 * A target's card on its maintenance (qits-3705): an In maintenance chip in the header while a window
 * holds the target, and the Maintenance section below (`target-maintenance.spec.ts` covers it).
 */
describe('TargetCard: maintenance (qits-3705)', () => {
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
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  function render(row: TargetRow): HTMLElement {
    const fixture = TestBed.createComponent(TargetCard);
    fixture.componentRef.setInput('target', row);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows an In maintenance chip and the window while one holds the target', () => {
    const element = render(
      systemGoldenMaster<TargetRow[]>(WITH_MAINTENANCE_SCHEDULE, 'listTargets')[0],
    );
    const chip = element.querySelector('header [data-maintenance-chip]');
    expect(text(chip)).toBe('In maintenance');
    expect(chip?.className).toContain(chipClass('waiting'));
    expect(text(element.querySelector('[data-maintenance-line]'))).toBe(
      'In maintenance until cleared (kernel upgrade)',
    );
  });

  it('shows no chip for a target out of maintenance', () => {
    const element = render(recorded());
    expect(element.querySelector('[data-maintenance-chip]')).toBeNull();
    expect(text(element.querySelector('section[data-maintenance]'))).toContain(
      'Not in maintenance.',
    );
  });
});
