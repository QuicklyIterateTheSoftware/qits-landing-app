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
  DECLARED,
  RUNNING_RELEASE_LEASE,
  WITH_MAINTENANCE_SCHEDULE,
} from '../../../../testing/system-states';
import { targetReleaseMemory } from '../../../../testing/target-release-memory';
import { chipClass } from '$ui/components/chip/chip';
import { TargetCard } from './target-card';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** `lab`, as "a connected target with leases" lists it: it offers no release memory (null). */
const recorded = (): TargetRow =>
  systemGoldenMaster<TargetRow[]>(CONNECTED_WITH_LEASES, 'listTargets')[0];

/**
 * `lab` offering `total` MB of release memory with `used` of it leased: the recorded target with
 * `releaseMemory` set, since no pinned state lists a target offering any yet (qits-3532).
 */
const offering = (total: number, used: number): TargetRow => ({
  ...recorded(),
  releaseMemory: targetReleaseMemory(total, used),
});

const ID = recorded().id ?? '';
const TARGET = `/system/api/targets/${ID}`;
const LEASES = `/system/api/leases?targetId=${ID}`;
const PREPARERS = '/release/api/preparers';

/**
 * `lab`'s leases with RELEASE ones beside them: the recorded slot leases ("a connected target
 * with leases"), then "a running release lease"'s lease (4000 MB, `rel-rr-1`, step
 * `rr-1-build`, placed on `lab`) and the same lease as qits-system holds it while QUEUED (no
 * grant). No pinned state records a target's list holding a RELEASE lease yet.
 */
function leases(): TargetLease[] {
  const slots = systemGoldenMaster<TargetLease[]>(CONNECTED_WITH_LEASES, 'listLeases');
  const [running] = systemGoldenMaster<TargetLease[]>(RUNNING_RELEASE_LEASE, 'listLeases');
  const queued: TargetLease = {
    ...running,
    id: '00000000-0000-4000-8000-000000000009',
    ownerRef: 'rr-1-test',
    state: 'QUEUED',
    grantedAt: null,
    releaseMemory: 6000,
    detail: 'target lab has 4000 MB of release memory free, not 6000',
  };
  return [...slots, running, queued];
}

/**
 * A target's card (qits-2351) on what its screenshots cannot show yet (qits-3532): release memory
 * offered and leased, the platform's queued RELEASE leases, a target's RELEASE leases in their own
 * table, and Save sending and clearing release memory. Each answer is derived from qits-system's
 * recordings, as each helper says.
 */
describe('TargetCard: release memory (qits-3532)', () => {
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

  function render(row: TargetRow, queued?: number) {
    const fixture = TestBed.createComponent(TargetCard);
    fixture.componentRef.setInput('target', row);
    fixture.componentRef.setInput('releaseQueued', queued);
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

  const releaseRow = (element: HTMLElement) => text(element.querySelector('[data-release-memory]'));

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

  it('shows a target offering no release memory as a quiet none, beside the slot types', () => {
    const { element } = render(recorded(), 0);
    expect(releaseRow(element)).toBe('release none');
    const cells = [...element.querySelectorAll('tbody tr')].map((row) =>
      text(row.firstElementChild),
    );
    expect(cells).toEqual(['workspace', 'desk', 'release']);
  });

  it('shows release memory as memory: leased of offered, free, and the queued leases', async () => {
    const { element, fixture } = render(offering(8000, 0));
    expect(releaseRow(element)).toBe('release 0 / 8000 MB leased · 8000 MB free');
    fixture.componentRef.setInput('target', offering(8000, 4000));
    fixture.componentRef.setInput('releaseQueued', 0);
    fixture.detectChanges();
    expect(releaseRow(element)).toBe('release 4000 / 8000 MB leased · 4000 MB free');
    fixture.componentRef.setInput('target', offering(8000, 8000));
    fixture.componentRef.setInput('releaseQueued', 2);
    fixture.detectChanges();
    expect(releaseRow(element)).toBe(
      'release 8000 / 8000 MB leased · 0 MB free · 2 leases wait for release memory',
    );
  });

  it('lists the RELEASE leases in their own table, a queued one waiting for release memory', async () => {
    const { element, fixture } = render(offering(8000, 4000), 1);
    await press(fixture, button(element, 'Leases'));
    http.expectOne(LEASES).flush(leases());
    http.expectOne(PREPARERS).flush({ preparers: [] });
    await ticked(fixture);
    const slotTable = element.querySelector('table[aria-label="lab leases"]');
    expect(
      [...slotTable!.querySelectorAll('tbody tr')].map((row) => text(row.firstElementChild)),
    ).toEqual(
      systemGoldenMaster<TargetLease[]>(CONNECTED_WITH_LEASES, 'listLeases').map((l) => l.slotType),
    );
    const release = element.querySelector('table[data-release-leases]')!;
    expect(text(release.querySelector('caption'))).toBe('Release leases');
    expect([...release.querySelectorAll('thead th')].map((th) => text(th))).toEqual([
      'Work key',
      'Step',
      'Memory',
      'State',
      'Age',
    ]);
    const rows = [...release.querySelectorAll('tbody tr')].map((row) =>
      [...row.querySelectorAll('td')].map((cell) => text(cell)),
    );
    expect(rows).toHaveLength(2);
    expect(rows[0].slice(0, 4)).toEqual(['rel-rr-1', 'rr-1-build', '4000 MB', 'Running']);
    expect(rows[1].slice(0, 3)).toEqual(['rel-rr-1', 'rr-1-test', '6000 MB']);
    const queuedState = release.querySelectorAll('tbody tr')[1].querySelectorAll('td')[3];
    expect(text(queuedState.querySelector('ui-chip'))).toBe('Queued · waits for release memory');
    expect(text(queuedState.querySelector('span.block'))).toBe(
      'target lab has 4000 MB of release memory free, not 6000',
    );
    expect(release.querySelectorAll('tbody tr')[1].getAttribute('data-state')).toBe('QUEUED');
    // Ages count from the grant, or the request while queued: both the recording's instant.
    expect(rows[0][4]).not.toBe('—');
    expect(rows[1][4]).toBe(rows[0][4]);
  });

  it('reads the leases again every 5 s while they are open (qits-5566)', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    onTestFinished(() => void vi.useRealTimers());
    const { element, fixture } = render(offering(8000, 4000), 1);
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

  it('scrolls each leases table in a box of its own, its long values kept wide on a phone (qits-4374)', async () => {
    const { fixture, element } = render(offering(8000, 4000));
    await press(fixture, button(element, 'Leases'));
    const ref = '8273c743-e0bb-4d93-90d4-391aa10d9151';
    const detail =
      'target lab has 4000 MB of release memory free, not 6000; it waits for rr-1204-build';
    const long = leases().map((lease) => ({ ...lease, ownerRef: ref, workKey: ref, detail }));
    http.expectOne(LEASES).flush(long);
    http.expectOne(PREPARERS).flush([]);
    await ticked(fixture);
    const tables = [...element.querySelectorAll('[data-leases] table')];
    expect(tables.map((table) => table.getAttribute('aria-label'))).toEqual([
      'lab leases',
      'lab release leases',
    ]);
    /** The columns, by header, whose cells do not shrink below a readable width on a phone. */
    const wide = tables.map((table) => {
      const headers = [...table.querySelectorAll('thead th')].map((th) => text(th));
      const cells = [...table.querySelectorAll('tbody tr:first-child td')];
      return headers.filter((_, i) => cells[i].classList.contains('max-md:min-w-48'));
    });
    expect(wide).toEqual([
      ['Ref', 'Detail'],
      ['Work key', 'Step', 'State'],
    ]);
    for (const table of tables) {
      // Each value is announced with its column.
      for (const th of table.querySelectorAll('thead th'))
        expect(th.getAttribute('scope')).toBe('col');
      expect(table.parentElement!.classList).toContain('overflow-x-auto');
      // Every value whole in its cell, none cut or left out.
      expect(text(table.querySelector('tbody tr'))).toContain(ref);
      expect(text(table.querySelector('tbody tr'))).toContain(detail);
    }
  });

  it('says a target holds no leases when it holds neither kind', async () => {
    const { element, fixture } = render(recorded());
    await press(fixture, button(element, 'Leases'));
    http.expectOne(LEASES).flush([]);
    http.expectOne(PREPARERS).flush({ preparers: [] });
    await ticked(fixture);
    expect(text(element.querySelector('[data-leases] [role="status"]'))).toBe(
      'This target holds no leases.',
    );
    expect(element.querySelector('table')).toBeTruthy(); // the slots table only
    expect(element.querySelector('table[data-release-leases]')).toBeNull();
  });

  /** The recorded release lease as the target's preparer holds it (qits-4253); no state lists one. */
  const preparerLease = (): TargetLease => ({
    ...systemGoldenMaster<TargetLease[]>(RUNNING_RELEASE_LEASE, 'listLeases')[0],
    id: '00000000-0000-4000-8000-000000000041',
    ownerRef: `preparer-${ID}`,
    workKey: null,
    releaseMemory: 0,
    role: 'PREPARER',
  });

  it('shows the preparer as a block of its own, never as a row of the release leases', async () => {
    const { element, fixture } = render(offering(8000, 4000));
    await press(fixture, button(element, 'Leases'));
    http.expectOne(LEASES).flush([...leases(), preparerLease()]);
    http
      .expectOne(PREPARERS)
      .flush(onTarget(releaseGoldenMasters.body(IDLE_PREPARER, 'getReleasePreparers')));
    await ticked(fixture);
    expect(element.querySelectorAll('[data-release-leases] tbody tr')).toHaveLength(2);
    expect(text(element.querySelector('[data-release-leases]'))).not.toContain('preparer-');
    const block = element.querySelector('section[app-target-preparer]');
    expect(block?.getAttribute('aria-label')).toBe('lab preparer');
    expect(text(block)).toContain('idle, limit 128 MB');
  });

  it('keeps the other leases when the preparer cannot be read', async () => {
    const { element, fixture } = render(offering(8000, 4000));
    await press(fixture, button(element, 'Leases'));
    http.expectOne(LEASES).flush([...leases(), preparerLease()]);
    http.expectOne(PREPARERS).flush(null, { status: 503, statusText: 'Service Unavailable' });
    await ticked(fixture);
    expect([...element.querySelectorAll('[role="alert"]')].map((a) => text(a))).toEqual([
      expect.stringContaining('This target’s preparer could not be read.'),
    ]);
    expect(element.querySelectorAll('[data-release-leases] tbody tr')).toHaveLength(2);
  });

  it('says a target holds no other leases when the preparer’s is its only one', async () => {
    const { element, fixture } = render(offering(8000, 0));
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

  it('edit-target sent: Save sets release memory in MB, and the targets are read again', async () => {
    const { element, fixture, changed } = render(recorded());
    await press(fixture, button(element, 'Edit'));
    const field = element.querySelector<HTMLInputElement>('input[name="releaseMemory"]')!;
    expect(field.value).toBe('');
    expect(button(element, 'Offer none')?.disabled).toBe(true);
    await type(fixture, element, 'releaseMemory', '8000');
    await press(fixture, button(element, 'Save'));
    const patch = http.expectOne(TARGET);
    expect(patch.request.method).toBe('PATCH');
    expect(patch.request.body).toEqual({ releaseMemory: 8000 });
    // The recorded patch of "a declared target": the card reads none of the answer.
    patch.flush(systemGoldenMaster(DECLARED, 'patchTarget'));
    await ticked(fixture);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(text(element.querySelector('[role="status"]'))).toBe('Saved.');
    expect(element.querySelector('form')).toBeNull();
  });

  it('edit-target sent: Offer none clears it with an explicit null', async () => {
    const { element, fixture } = render(offering(8000, 4000));
    await press(fixture, button(element, 'Edit'));
    const field = element.querySelector<HTMLInputElement>('input[name="releaseMemory"]')!;
    expect(field.value).toBe('8000');
    await press(fixture, button(element, 'Offer none'));
    expect(field.value).toBe('');
    await press(fixture, button(element, 'Save'));
    const patch = http.expectOne(TARGET);
    expect(patch.request.body).toEqual({ releaseMemory: null });
    patch.flush(systemGoldenMaster(DECLARED, 'patchTarget'));
    await ticked(fixture);
    expect(text(element.querySelector('[role="status"]'))).toBe('Saved.');
  });

  it('says release memory that is no whole number of MB under it, and Save sends nothing', async () => {
    const { element, fixture } = render(recorded());
    await press(fixture, button(element, 'Edit'));
    const field = await type(fixture, element, 'releaseMemory', '8 GB');
    const said = 'Release memory is a whole number of MB, 0 or more.';
    expect(text(element.querySelector('form'))).toContain(said);
    expect(field.getAttribute('aria-invalid')).toBe('true');
    const described = element.querySelector(`#${field.getAttribute('aria-describedby')}`);
    expect(text(described)).toBe(said);
    expect(button(element, 'Save')?.disabled).toBe(true);
    await type(fixture, element, 'releaseMemory', '-1');
    expect(button(element, 'Save')?.disabled).toBe(true);
    await type(fixture, element, 'releaseMemory', '4000');
    expect(field.getAttribute('aria-invalid')).toBeNull();
    expect(button(element, 'Save')?.disabled).toBe(false);
  });

  it('edit-target sent: more than the node holds is refused under it, in the service’s words', async () => {
    const { element, fixture, changed } = render(recorded());
    await press(fixture, button(element, 'Edit'));
    const field = await type(fixture, element, 'releaseMemory', '64000');
    await press(fixture, button(element, 'Save'));
    const message =
      'Target lab holds at most 7000 MB of release memory (its memory less its node memory' +
      ' reserve), not 64000';
    http
      .expectOne(TARGET)
      .flush(
        { code: 'RELEASE_MEMORY_EXCEEDS_MEMORY', message },
        { status: 400, statusText: 'Bad Request' },
      );
    await ticked(fixture);
    const alerts = [...element.querySelectorAll('[role="alert"]')].map((alert) => text(alert));
    expect(alerts).toEqual([message]);
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(text(element.querySelector(`#${field.getAttribute('aria-describedby')}`))).toBe(message);
    expect(field.value).toBe('64000');
    expect(changed).not.toHaveBeenCalled();
  });

  it('edit-target sent: a caller without the write role is told it needs an admin role', async () => {
    const { element, fixture, changed } = render(recorded());
    await press(fixture, button(element, 'Edit'));
    await type(fixture, element, 'releaseMemory', '8000');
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
