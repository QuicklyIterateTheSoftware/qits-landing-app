import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { Subject } from 'rxjs';
import { client as systemClient } from '../../../api/system/client.gen';
import { provideHeyApiClient } from '../../../api/system/client/client.gen';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { REFRESH_DEBOUNCE_MS } from '$core/events/refresh-on';
import type { TargetEntry } from '$core/system/targets.consumes';
import { systemGoldenMaster } from '../../../../testing/golden-masters';
import { RunnerSlots } from './runner-slots';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('RunnerSlots', () => {
  const LIST = '/system/api/targets';
  let http: HttpTestingController;
  let events: Subject<DomainEvent>;
  const recorded = systemGoldenMaster<TargetEntry[]>(
    'a connected target with leases',
    'listTargets',
  );

  beforeEach(() => {
    events = new Subject<DomainEvent>();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(systemClient),
        { provide: DomainEvents, useValue: { on: () => events.asObservable() } },
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** The line with the menu opened, its read on the way; `answer` settles the read. */
  async function render(answer: (request: ReturnType<HttpTestingController['expectOne']>) => void) {
    const fixture = TestBed.createComponent(RunnerSlots);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    await settle();
    http.expectNone(LIST); // nothing until the menu opens
    fixture.componentInstance.load();
    TestBed.tick();
    await settle();
    fixture.detectChanges();
    expect(element.textContent?.trim()).toBe(''); // hidden while loading
    answer(http.expectOne(LIST));
    await settle();
    fixture.detectChanges();
    return { fixture, element };
  }

  /** The grid's rows, each `label value`. */
  const rows = (element: HTMLElement) =>
    Array.from(element.querySelectorAll('[data-row] dt')).map(
      (dt) => `${dt.textContent?.trim()} ${dt.nextElementSibling?.textContent?.trim()}`,
    );

  it('shows runners, slots and the shared pool at the left, and the active types at the right', async () => {
    // The recorded target, connected and busy, plus a second one with a new slot type.
    const [lab] = recorded;
    const { element } = await render((request) =>
      request.flush([
        {
          ...lab,
          connected: true,
          slotsTotal: 8,
          used: { ci: 4, workspace: 5, desk: 0 },
          releaseMemory: { total: 8000, used: 4000, free: 4000 },
        },
        {
          ...lab,
          connected: true,
          slotsTotal: 8,
          used: { ci: 0, workspace: 1, desk: 0, gpu: 1 },
          reservations: { ci: 6, workspace: 0, desk: 1, gpu: 1 },
          releaseMemory: { total: 4000, used: 1000, free: 3000 },
        },
      ]),
    );
    const line = element.querySelector('[data-testid="runner-slots"]')!;
    expect(line.classList).toContain('justify-between');
    const left = Array.from(line.firstElementChild!.children).map((s) =>
      s.textContent?.replace(/\s+/g, ' ').trim(),
    );
    // Deprecated `ci` is excluded. Shared, per target: the first reserves 2 workspace + 1 desk
    // (5 unreserved) and workspace uses 3 beyond its 2; the second reserves 1 desk + 1 gpu
    // (6 unreserved) and workspace uses 1 beyond its 0.
    expect(left).toEqual([
      'runners: 2',
      'slots: 7/16 used / total',
      'shared: 4/11 used / unreserved',
      'release: 5000/12000 MB used / total',
    ]);
    expect(line.querySelector('[data-release-memory]')?.getAttribute('title')).toBe('7000 MB free');
    // The right holds only the active reservations: each type's use, uncapped, of its reservation.
    const right = line.lastElementChild!;
    expect(right.textContent).not.toContain('used / reserved');
    expect(
      Array.from(right.querySelectorAll('[data-row] > *')).every(
        (cell) => cell.getAttribute('title') === 'used / reserved',
      ),
    ).toBe(true);
    expect(right.textContent).not.toContain('shared');
    expect(right.querySelector('.border-t')).toBeNull();
    expect(rows(element)).toEqual(['workspaces: 6/2', 'desk: 0/2', 'agents: 0/0', 'gpu: 1/1']);
  });

  it('shows the recorded target, connected and busy, without ci or empty release memory', async () => {
    const { element } = await render((request) => request.flush(recorded));
    expect(element.textContent).toContain('runners: 1');
    expect(element.textContent).toContain('slots: 1/6');
    expect(element.textContent).toContain('shared: 0/3');
    expect(element.querySelector('[data-release-memory]')).toBeNull();
    expect(rows(element)).toEqual(['workspaces: 1/2', 'desk: 0/1', 'agents: 0/0']);
  });

  it('stays hidden when the read is refused, and reads again on the next opening', async () => {
    const { fixture, element } = await render((request) =>
      request.flush(null, { status: 403, statusText: 'Forbidden' }),
    );
    expect(element.querySelector('[data-testid="runner-slots"]')).toBeNull();
    expect(element.textContent?.trim()).toBe('');
    fixture.componentInstance.load();
    TestBed.tick();
    await settle();
    http.expectOne(LIST).flush(recorded);
    await settle();
    fixture.detectChanges();
    expect(element.textContent).toContain('runners: 1');
  });

  it('marks the line as the targets’ list, its figures derived from it', async () => {
    const { element } = await render((request) => request.flush(recorded));
    const line = element.querySelector('[data-testid="runner-slots"]')!;
    expect(line.getAttribute('data-qits-source')).toBe('qits-system-service#listTargets');
  });

  it('reads the targets again after a lease changes', async () => {
    await render((request) => request.flush(recorded));
    vi.useFakeTimers();
    events.next({ id: '1', name: 'TargetLeaseChanged', payload: '{}' });
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
    vi.useRealTimers();
    TestBed.tick();
    await settle();
    http.expectOne(LIST).flush(recorded);
    await settle();
  });

  it('reads the targets again after a target connects or drops', async () => {
    await render((request) => request.flush(recorded));
    vi.useFakeTimers();
    events.next({ id: '1', name: 'TargetConnectionChanged', payload: '{}' });
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
    vi.useRealTimers();
    TestBed.tick();
    await settle();
    http.expectOne(LIST).flush(recorded);
    await settle();
  });
});
