import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS, QitsStaleReads } from '@qits/angular';
import { filter, Subject } from 'rxjs';
import { client as systemClient } from '../../../api/system/client.gen';
import { provideHeyApiClient } from '../../../api/system/client/client.gen';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { REFRESH_DEBOUNCE_MS } from '$core/events/refresh-on';
import { USAGE_POLL_MS } from '$core/system/target-usage';
import { systemGoldenMaster } from '../../../../testing/golden-masters';
import type { TargetEntry, TargetsUsage } from '$core/system/targets.consumes';
import { CONNECTED_WITH_LEASES, REPORTING_USAGE } from '../../../../testing/system-states';
import { NodesMenu } from './nodes-menu';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const USAGE = '/system/api/targets/usage';
const LIST = '/system/api/targets';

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
            // As the stream does: each subscriber hears only the names it asked for.
            on: (wanted: readonly string[]) => {
              asked.push(wanted);
              return events.pipe(filter((event) => wanted.includes(event.name ?? '')));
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
    expect(element.querySelector('button')?.getAttribute('aria-label')).toBe('Machines');
    expect(element.querySelector('[data-testid="nodes-ring"]')?.getAttribute('data-busiest')).toBe(
      '43',
    );
  });

  it('marks the icon as drawn from the use (qits-4747)', async () => {
    const { element } = await rendered();
    const marked = element
      .querySelector('[data-testid="nodes-ring"]')!
      .closest('[data-qits-derived]');
    expect(marked?.getAttribute('data-qits-derived')).toBe('targets');
    expect(marked?.getAttribute('data-qits-source')).toBe('qits-system-goservice#getTargetsUsage');
  });

  it('shows one row per node with its bars and leases', async () => {
    const { panel } = await rendered();
    const rows = [...panel.querySelectorAll('[data-testid="node-row"]')].map(text);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('lab');
    expect(rows[0]).toContain('1 running · 0 queued');
    expect(rows[0]).toContain('42.5% of 16 cores');
    expect(rows[0]).toContain('12.0 GiB / 32.0 GiB');
    expect(rows[0]).toContain('4000 / 8000 MB leased');
    expect(rows[0]).toContain('200.0 GiB / 512.0 GiB');
    expect(text(panel)).toContain('1 queued lease may run on any node');
    const meters = [...panel.querySelectorAll('[role="meter"]')].map((m) =>
      m.getAttribute('aria-label'),
    );
    expect(meters).toEqual(['lab CPU', 'lab Memory', 'lab Storage', 'lab Release']);
    expect(
      [...panel.querySelectorAll('[role="meter"]')].map((m) => m.getAttribute('aria-valuenow')),
    ).toEqual(['43', '38', '39', '50']);
    // Before the first opening the targets are not read: no slots, and the fleet line has only
    // the release memory, from the use.
    http.expectNone(LIST);
    expect(panel.querySelector('[data-testid="node-slots"]')).toBeNull();
    expect(text(panel.querySelector('[data-testid="nodes-fleet"]'))).toBe('release 4000 / 8000 MB');
  });

  /** The menu opened, its targets read as recorded (one connected target, the use's name). */
  async function openedWithSlots() {
    const opened = await rendered();
    opened.element.querySelector('button')!.click();
    opened.fixture.detectChanges();
    await settle();
    http.expectOne(LIST).flush(systemGoldenMaster(CONNECTED_WITH_LEASES, 'listTargets'));
    await settle();
    opened.fixture.detectChanges();
    return opened;
  }

  it('reads the targets on its first opening and shows each node’s slots and the fleet line', async () => {
    const { fixture, element, panel } = await openedWithSlots();
    // Joined by name: the recorded target is the use's node.
    const slots = panel.querySelector('[data-testid="node-row"] [data-testid="node-slots"]');
    expect(text(slots)).toContain('2 / 6 in use');
    expect(text(slots)).toContain('workspaces 1/2 · desk 1/1');
    expect(slots?.querySelector('[role="meter"]')?.getAttribute('aria-valuenow')).toBe('33');
    expect(slots?.getAttribute('data-qits-item')).toBe('name=lab');
    expect(text(panel.querySelector('[data-testid="nodes-fleet"]'))).toBe(
      '1 runner·slots 2 / 6·release 4000 / 8000 MB',
    );
    // A second opening reads them again: no event told their slots in use meanwhile.
    element.querySelector('button')!.click();
    fixture.detectChanges();
    element.querySelector('button')!.click();
    fixture.detectChanges();
    await settle();
    http.expectOne(LIST).flush(systemGoldenMaster(CONNECTED_WITH_LEASES, 'listTargets'));
    await settle();
  });

  it('shows no slots bar for a node with no slots and none in use', async () => {
    const { fixture, element, panel } = await rendered();
    element.querySelector('button')!.click();
    fixture.detectChanges();
    await settle();
    const [lab] = systemGoldenMaster<TargetEntry[]>(CONNECTED_WITH_LEASES, 'listTargets');
    http
      .expectOne(LIST)
      .flush([{ ...lab, slotsTotal: 0, used: { workspace: 0 }, reservations: { workspace: 0 } }]);
    await settle();
    fixture.detectChanges();
    expect(panel.querySelector('[data-testid="node-slots"]')).toBeNull();
    expect(text(panel.querySelector('[data-testid="nodes-fleet"]'))).toBe(
      '1 runner·slots 0 / 0·release 4000 / 8000 MB',
    );
  });

  it('reads the targets again after a target event, once they were read', async () => {
    const { fixture } = await openedWithSlots();
    expect(asked.some((names) => names.includes('TargetLoginChanged'))).toBe(true);
    vi.useFakeTimers();
    events.next({ id: 'e3', name: 'TargetLoginChanged' } as DomainEvent);
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
    vi.useRealTimers();
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    await settle();
    http.expectOne(LIST).flush(systemGoldenMaster(CONNECTED_WITH_LEASES, 'listTargets'));
    http.expectNone(USAGE);
  });

  it('shows no slots when the targets are refused, and reads them again on the next opening', async () => {
    const { fixture, element, panel } = await rendered();
    const button = element.querySelector('button')!;
    button.click();
    fixture.detectChanges();
    await settle();
    http.expectOne(LIST).flush(null, { status: 403, statusText: 'Forbidden' });
    await settle();
    fixture.detectChanges();
    expect(panel.querySelector('[data-testid="node-slots"]')).toBeNull();
    expect(text(panel.querySelector('[data-testid="nodes-fleet"]'))).toBe('release 4000 / 8000 MB');
    expect(text(panel)).toContain('4000 / 8000 MB leased');
    button.click();
    fixture.detectChanges();
    button.click();
    fixture.detectChanges();
    await settle();
    http.expectOne(LIST).flush(systemGoldenMaster(CONNECTED_WITH_LEASES, 'listTargets'));
    await settle();
    fixture.detectChanges();
    expect(panel.querySelector('[data-testid="node-slots"]')).not.toBeNull();
  });

  describe('the clock (qits-5566)', () => {
    let visibility: DocumentVisibilityState;

    beforeEach(() => {
      visibility = 'visible';
      vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    const recorded = () => systemGoldenMaster<TargetsUsage>(REPORTING_USAGE, 'getTargetsUsage');
    /** The recorded answer, each node's CPU at `busyPercent`. */
    const at = (busyPercent: number) => {
      const usage = recorded();
      return {
        ...usage,
        targets: usage.targets?.map((node) => ({ ...node, cpu: { ...node.cpu, busyPercent } })),
      };
    };
    type Rendered = Awaited<ReturnType<typeof rendered>>;
    async function drawn({ fixture }: Pick<Rendered, 'fixture'>) {
      for (let turn = 0; turn < 3; turn++) {
        await settle();
        fixture.detectChanges();
      }
    }
    /** Lets `ms` pass on the poll's clock. */
    async function pass(menu: Pick<Rendered, 'fixture'>, ms: number) {
      vi.advanceTimersByTime(ms);
      await drawn(menu);
    }
    async function show(menu: Rendered, state: DocumentVisibilityState) {
      visibility = state;
      document.dispatchEvent(new Event('visibilitychange'));
      await drawn(menu);
    }
    const ring = ({ element }: Rendered) =>
      element.querySelector('[data-testid="nodes-ring"]')?.getAttribute('data-busiest');

    it('reads the use again every 5 s and shows the new figures', async () => {
      const menu = await rendered();
      await pass(menu, USAGE_POLL_MS - 1);
      http.expectNone(USAGE);
      await pass(menu, 1);
      http.expectOne(USAGE).flush(at(91.2));
      await drawn(menu);
      expect(text(menu.panel)).toContain('91.2% of 16 cores');
      expect(ring(menu)).toBe('91');
    });

    it('asks the stream for no event of the use: neither figures nor leases', async () => {
      await rendered();
      expect(asked.flat()).not.toContain('TargetUsageChanged');
      events.next({ id: 'e2', name: 'TargetLeaseChanged' } as DomainEvent);
      await new Promise((resolve) => setTimeout(resolve, REFRESH_DEBOUNCE_MS + 50));
      http.expectNone(USAGE);
    });

    it('waits for a slow answer instead of asking again', async () => {
      const menu = await rendered();
      await pass(menu, USAGE_POLL_MS);
      const slow = http.expectOne(USAGE);
      await pass(menu, 4 * USAGE_POLL_MS);
      http.expectNone(USAGE);
      expect(slow.cancelled).toBe(false);
      slow.flush(at(50));
      await drawn(menu);
      await pass(menu, USAGE_POLL_MS);
      http.expectOne(USAGE).flush(at(60));
      await drawn(menu);
      expect(ring(menu)).toBe('60');
    });

    it('reads nothing while the tab is hidden, and at once when it is shown again', async () => {
      const menu = await rendered();
      await show(menu, 'hidden');
      await pass(menu, 20 * USAGE_POLL_MS);
      http.expectNone(USAGE);
      await show(menu, 'visible');
      http.expectOne(USAGE).flush(at(70));
      await drawn(menu);
      expect(ring(menu)).toBe('70');
    });

    it('keeps the last figures through a failed read, says so, and goes on', async () => {
      const menu = await rendered();
      const said = () => text(menu.panel.querySelector('[data-testid="nodes-stale"]'));
      await pass(menu, USAGE_POLL_MS);
      http.expectOne(USAGE).flush(null, { status: 503, statusText: 'Service Unavailable' });
      await drawn(menu);
      expect(ring(menu)).toBe('43');
      expect(said()).toBe('The last update did not arrive.');
      // The menu says it, so the shell's note does not.
      expect(TestBed.inject(QitsStaleReads).all()).toHaveLength(0);
      await pass(menu, USAGE_POLL_MS);
      http.expectOne(USAGE).flush(at(70));
      await drawn(menu);
      expect(said()).toBe('');
      expect(ring(menu)).toBe('70');
    });

    it('stops for a person whose roles may not read it, until the next opening', async () => {
      const fixture = TestBed.createComponent(NodesMenu);
      fixture.detectChanges();
      await settle();
      http.expectOne(USAGE).flush(null, { status: 403, statusText: 'Forbidden' });
      await drawn({ fixture });
      await pass({ fixture }, 20 * USAGE_POLL_MS);
      http.expectNone(USAGE);
      document.dispatchEvent(new Event('visibilitychange'));
      await drawn({ fixture });
      http.expectNone(USAGE);
      (fixture.nativeElement as HTMLElement).querySelector('button')!.click();
      await drawn({ fixture });
      http.expectOne(LIST).flush(null, { status: 403, statusText: 'Forbidden' });
      http.expectOne(USAGE).flush(recorded());
      await drawn({ fixture });
      await pass({ fixture }, USAGE_POLL_MS);
      http.expectOne(USAGE).flush(recorded());
      await drawn({ fixture });
    });

    it('reads the targets’ slots with the use while the panel is open, and not while it is closed', async () => {
      const menu = await openedWithSlots();
      await pass(menu, USAGE_POLL_MS);
      http.expectOne(USAGE).flush(at(70));
      const [lab] = systemGoldenMaster<TargetEntry[]>(CONNECTED_WITH_LEASES, 'listTargets');
      http.expectOne(LIST).flush([{ ...lab, used: { ...lab.used, workspace: 2 } }]);
      await drawn(menu);
      expect(text(menu.panel.querySelector('[data-testid="node-slots"]'))).toContain(
        '3 / 6 in use',
      );
      menu.element.querySelector('button')!.click();
      await drawn(menu);
      await pass(menu, USAGE_POLL_MS);
      http.expectOne(USAGE).flush(at(70));
      http.expectNone(LIST);
      await drawn(menu);
    });

    it('stops when the menu goes', async () => {
      const menu = await rendered();
      menu.fixture.destroy();
      vi.advanceTimersByTime(20 * USAGE_POLL_MS);
      await settle();
      http.expectNone(USAGE);
    });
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
    http.expectOne(LIST).flush(systemGoldenMaster(CONNECTED_WITH_LEASES, 'listTargets'));
  });
});
