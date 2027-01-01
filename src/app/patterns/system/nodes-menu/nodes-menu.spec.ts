import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS, QitsStaleReads } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as nodesClient } from '../../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../../api/nodes/client/client.gen';
import { NODE_RESOURCES_POLL_MS } from '$core/nodes/node-resources';
import type { NodeResourcesEntry } from '$core/nodes/nodes.consumes';
import { nodesGoldenMaster } from '../../../../testing/golden-masters';
import { NodesMenu } from './nodes-menu';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const USAGE = '/nodes/api/resources';

/** laptop is current, at 17.3% of its CPU over 30 s; platform's values are 2 minutes old; spare has none. */
const recorded = () =>
  nodesGoldenMaster<NodeResourcesEntry[]>(
    'the resources of nodes, asked by an agent of the platform',
    'listNodeResources',
  );

describe('NodesMenu', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(nodesClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  // It also finds any request to qits-system, which the menu must work without (qits-5959).
  afterEach(() => http.verify());

  /** The menu, its use read as recorded. */
  async function rendered() {
    const fixture = TestBed.createComponent(NodesMenu);
    fixture.detectChanges();
    await settle();
    http.expectOne(USAGE).flush(recorded());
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
      '17',
    );
  });

  it('marks the icon as drawn from the use (qits-4747)', async () => {
    const { element } = await rendered();
    const marked = element
      .querySelector('[data-testid="nodes-ring"]')!
      .closest('[data-qits-derived]');
    expect(marked?.getAttribute('data-qits-derived')).toBe('');
    expect(marked?.getAttribute('data-qits-source')).toBe(
      'nodes-control-goservice#listNodeResources',
    );
  });

  it('shows each node once, with CPU, segmented Memory, and Storage bars, from nodes-control alone (qits-5959, qits-6166)', async () => {
    const { element, fixture, panel } = await rendered();
    // Opening asks for nothing else.
    element.querySelector('button')!.click();
    fixture.detectChanges();
    await settle();
    const rows = [...panel.querySelectorAll('[data-testid="node-row"]')];
    expect(rows.map((row) => row.getAttribute('data-qits-item'))).toEqual([
      'target=laptop',
      'target=platform',
      'target=spare',
    ]);
    expect(text(rows[0])).toContain('17.3% of 4 cores');
    expect(text(rows[0].querySelector('[data-testid="memory-summary"]'))).toBe(
      '2.76 / 7.76 GiB used · 1.50 GiB free',
    );
    const meters = [...rows[0].querySelectorAll('[role="meter"]')];
    expect(meters.map((meter) => meter.getAttribute('aria-label'))).toEqual([
      'laptop CPU',
      'laptop Memory',
      'laptop Storage',
    ]);
    expect(meters[0].getAttribute('aria-valuenow')).toBe('17');
    expect(meters[1].getAttribute('aria-valuenow')).toBe('36');
    expect(meters[1].getAttribute('aria-valuetext')).toBe(
      '2.76 / 7.76 GiB used, 3.00 GiB reserved, 1.50 GiB free',
    );
    // Memory row marks all contributing fields (memory, containerMemory, load).
    const memoryField = meters[1].closest('[data-qits-derived]');
    expect(memoryField?.getAttribute('data-qits-derived')).toBe('memory containerMemory load');
    // Segmented bar carries consumer bands (with inner solid used fill), host, and right-aligned reserve.
    const segments = [...meters[1].querySelectorAll('[data-memory-segment]')];
    expect(segments.map((s) => s.getAttribute('data-memory-segment'))).toEqual([
      'consumer:qits-release',
      'consumer:qits-workspaces',
      'host',
    ]);
    expect(segments[0].querySelector('[data-memory-used]')).not.toBeNull();
    expect(segments[1].querySelector('[data-memory-used]')).not.toBeNull();
    expect(meters[1].querySelector('[data-memory-reserve]')).not.toBeNull();
    // Compact per-system legend below the bar.
    const legend = [...rows[0].querySelectorAll('[data-memory-legend]')].map((item) => text(item));
    expect(legend).toEqual([
      'Releases 1.00 / 2.00 GiB',
      'Workspaces 512 MiB / 1.00 GiB',
      'Host 1.26 GiB',
      'Reserve 2.00 GiB',
    ]);
    // Tooltip carries the full breakdown.
    const title = meters[1].parentElement?.getAttribute('title') ?? '';
    expect(title).toContain('qits-release: 1.00 GiB used of 2.00 GiB reserved, allotted 2.30 GiB');
    expect(title).toContain('Reserved for system: 2.00 GiB');
  });

  it('says that values are old, or that there are none', async () => {
    const { panel } = await rendered();
    const [laptop, platform, spare] = panel.querySelectorAll('[data-testid="node-row"]');
    const note = (row: Element) => row.querySelector('[data-testid="node-note"]');
    expect(note(laptop)).toBeNull();
    expect(text(note(platform))).toBe('Out of date, received 2m ago');
    expect(platform.querySelectorAll('[role="meter"]')).toHaveLength(3);
    expect(text(note(spare))).toBe('nothing received yet');
    expect(spare.querySelectorAll('[role="meter"]')).toHaveLength(0);
  });

  describe('the clock (qits-5566)', () => {
    let visibility: DocumentVisibilityState;

    beforeEach(() => {
      visibility = 'visible';
      vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] });
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    /** The recorded answer, the CPU of each node that sends its load at `percent` over 30 s. */
    const at = (percent: number) =>
      recorded().map((node) =>
        node.load?.busy
          ? { ...node, load: { ...node.load, busy: { ...node.load.busy, percent } } }
          : node,
      );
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

    it('reads the use again every 15 s and shows the new figures', async () => {
      const menu = await rendered();
      await pass(menu, NODE_RESOURCES_POLL_MS - 1);
      http.expectNone(USAGE);
      await pass(menu, 1);
      http.expectOne(USAGE).flush(at(91.2));
      await drawn(menu);
      expect(text(menu.panel)).toContain('91.2% of 4 cores');
      expect(ring(menu)).toBe('91');
    });

    it('waits for a slow answer instead of asking again', async () => {
      const menu = await rendered();
      await pass(menu, NODE_RESOURCES_POLL_MS);
      const slow = http.expectOne(USAGE);
      await pass(menu, 4 * NODE_RESOURCES_POLL_MS);
      http.expectNone(USAGE);
      expect(slow.cancelled).toBe(false);
      slow.flush(at(50));
      await drawn(menu);
      await pass(menu, NODE_RESOURCES_POLL_MS);
      http.expectOne(USAGE).flush(at(60));
      await drawn(menu);
      expect(ring(menu)).toBe('60');
    });

    it('reads nothing while the tab is hidden, and at once when it is shown again', async () => {
      const menu = await rendered();
      await show(menu, 'hidden');
      await pass(menu, 20 * NODE_RESOURCES_POLL_MS);
      http.expectNone(USAGE);
      await show(menu, 'visible');
      http.expectOne(USAGE).flush(at(70));
      await drawn(menu);
      expect(ring(menu)).toBe('70');
    });

    it('keeps the last figures through a failed read, says so, and goes on', async () => {
      const menu = await rendered();
      const said = () => text(menu.panel.querySelector('[data-testid="nodes-stale"]'));
      await pass(menu, NODE_RESOURCES_POLL_MS);
      http.expectOne(USAGE).flush(null, { status: 503, statusText: 'Service Unavailable' });
      await drawn(menu);
      expect(ring(menu)).toBe('17');
      expect(said()).toBe('The last update did not arrive.');
      // The menu says it, so the shell's note does not.
      expect(TestBed.inject(QitsStaleReads).all()).toHaveLength(0);
      await pass(menu, NODE_RESOURCES_POLL_MS);
      http.expectOne(USAGE).flush(at(70));
      await drawn(menu);
      expect(said()).toBe('');
      expect(ring(menu)).toBe('70');
    });

    it.each(['gives no answer', 'refuses'])(
      'lets no value stay current once nodes-control %s (qits-5959)',
      async (how) => {
        const menu = await rendered();
        const laptop = () => menu.panel.querySelector('[data-testid="node-row"]')!;
        const note = () => text(laptop().querySelector('[data-testid="node-note"]'));
        await pass(menu, NODE_RESOURCES_POLL_MS);
        const asked = http.expectOne(USAGE);
        if (how === 'refuses') asked.flush(null, { status: 403, statusText: 'Forbidden' });
        await pass(menu, 2 * NODE_RESOURCES_POLL_MS);
        expect(note()).toBe('');
        expect(ring(menu)).toBe('17');
        await pass(menu, NODE_RESOURCES_POLL_MS);
        expect(note()).toBe('Out of date, received 1m ago');
        expect(menu.panel.querySelector('[data-testid="node-row"] .bg-success')).toBeNull();
        expect(ring(menu)).toBeUndefined();
        if (how === 'refuses') return;
        asked.flush(at(40));
        await drawn(menu);
        expect(note()).toBe('');
        expect(ring(menu)).toBe('40');
      },
    );

    it('stops for a person whose roles may not read it, until the next opening', async () => {
      const fixture = TestBed.createComponent(NodesMenu);
      fixture.detectChanges();
      await settle();
      http.expectOne(USAGE).flush(null, { status: 403, statusText: 'Forbidden' });
      await drawn({ fixture });
      await pass({ fixture }, 20 * NODE_RESOURCES_POLL_MS);
      http.expectNone(USAGE);
      document.dispatchEvent(new Event('visibilitychange'));
      await drawn({ fixture });
      http.expectNone(USAGE);
      (fixture.nativeElement as HTMLElement).querySelector('button')!.click();
      await drawn({ fixture });
      http.expectOne(USAGE).flush(recorded());
      await drawn({ fixture });
      await pass({ fixture }, NODE_RESOURCES_POLL_MS);
      http.expectOne(USAGE).flush(recorded());
      await drawn({ fixture });
    });

    it('stops when the menu goes', async () => {
      const menu = await rendered();
      menu.fixture.destroy();
      vi.advanceTimersByTime(20 * NODE_RESOURCES_POLL_MS);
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
    http.expectOne(USAGE).flush(recorded());
  });
});
