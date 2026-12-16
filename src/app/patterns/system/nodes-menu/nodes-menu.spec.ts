import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { Subject } from 'rxjs';
import { client as systemClient } from '../../../api/system/client.gen';
import { provideHeyApiClient } from '../../../api/system/client/client.gen';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { REFRESH_DEBOUNCE_MS } from '$core/events/refresh-on';
import { USAGE_EVENT, USAGE_REFRESH_EVENTS } from '$core/system/target-usage';
import { systemGoldenMaster } from '../../../../testing/golden-masters';
import { REPORTING_USAGE } from '../../../../testing/system-states';
import { NodesMenu } from './nodes-menu';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const USAGE = '/system/api/targets/usage';

describe('NodesMenu', () => {
  let http: HttpTestingController;
  let events: Subject<DomainEvent>;
  let asked: (readonly string[])[];

  beforeEach(() => {
    events = new Subject<DomainEvent>();
    asked = [];
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(systemClient),
        {
          provide: DomainEvents,
          useValue: {
            on: (wanted: readonly string[]) => {
              asked.push(wanted);
              return events.asObservable();
            },
          },
        },
        // The use's resource follows the app's one stream, as `app.config.ts` provides it.
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** The menu, its use read as recorded. */
  async function rendered() {
    const fixture = TestBed.createComponent(NodesMenu);
    fixture.detectChanges();
    await settle();
    http.expectOne(USAGE).flush(systemGoldenMaster(REPORTING_USAGE, 'getTargetsUsage'));
    await settle();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    return { fixture, element, panel: element.querySelector<HTMLElement>('#nodes-menu')! };
  }

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('reads the use from the start and rings the icon with the busiest CPU', async () => {
    const { element } = await rendered();
    expect(element.querySelector('button')?.getAttribute('aria-label')).toBe('Nodes');
    expect(element.querySelector('[data-testid="nodes-ring"]')?.getAttribute('data-busiest')).toBe(
      '43',
    );
  });

  it('shows one row per node with its bars and leases', async () => {
    const { panel } = await rendered();
    const rows = [...panel.querySelectorAll('[data-testid="node-row"]')].map(text);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('lab');
    expect(rows[0]).toContain('1 running · 0 queued');
    expect(rows[0]).toContain('42.5% of 16 cores');
    expect(rows[0]).toContain('12.0 GiB / 32.0 GiB');
    expect(rows[0]).toContain('release 4000 / 8000 MB');
    expect(rows[0]).toContain('200.0 GiB / 512.0 GiB');
    expect(text(panel)).toContain('1 queued lease may run on any node');
    const meters = [...panel.querySelectorAll('[role="meter"]')].map((m) =>
      m.getAttribute('aria-valuenow'),
    );
    expect(meters).toEqual(['43', '38', '39']);
  });

  it('lays a TargetUsageChanged over its node without reading again', async () => {
    const { fixture, element, panel } = await rendered();
    expect(asked).toContainEqual([USAGE_EVENT]);
    const id = systemGoldenMaster(REPORTING_USAGE, 'getTargetsUsage').targets[0].id;
    events.next({
      id: 'e1',
      name: USAGE_EVENT,
      payload: JSON.stringify({
        targetId: id,
        cpuBusyPercent: 91.2,
        cpuCount: 16,
        memoryUsedBytes: 16 * 1024 ** 3,
        memoryTotalBytes: 32 * 1024 ** 3,
        diskUsedBytes: 256 * 1024 ** 3,
        diskTotalBytes: 512 * 1024 ** 3,
        sampledAt: '2099-01-01T00:00:00Z',
      }),
    } as DomainEvent);
    fixture.detectChanges();
    await settle();
    http.expectNone(USAGE);
    expect(text(panel)).toContain('91.2% of 16 cores');
    expect(text(panel)).toContain('16.0 GiB / 32.0 GiB');
    expect(element.querySelector('[data-testid="nodes-ring"]')?.getAttribute('data-busiest')).toBe(
      '91',
    );
  });

  it('reads the use again after a lease or connection event', async () => {
    const { fixture } = await rendered();
    expect(asked).toContainEqual(USAGE_REFRESH_EVENTS);
    vi.useFakeTimers();
    events.next({ id: 'e2', name: 'TargetLeaseChanged' } as DomainEvent);
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
    vi.useRealTimers();
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    await settle();
    http.expectOne(USAGE).flush(systemGoldenMaster(REPORTING_USAGE, 'getTargetsUsage'));
  });

  it('shows no ring while the read fails, and reads again on opening', async () => {
    const fixture = TestBed.createComponent(NodesMenu);
    fixture.detectChanges();
    await settle();
    http.expectOne(USAGE).flush(null, { status: 403, statusText: 'Forbidden' });
    await settle();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('[data-testid="nodes-ring"]')).toBeNull();
    element.querySelector('button')!.click();
    fixture.detectChanges();
    await settle();
    http.expectOne(USAGE).flush(systemGoldenMaster(REPORTING_USAGE, 'getTargetsUsage'));
  });
});
