import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { Subject } from 'rxjs';
import { client as nodesClient } from '../../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../../api/nodes/client/client.gen';
import { nodesGoldenMaster } from '../../../../testing/golden-masters';
import type { NodeCleanupAnswer } from '$core/nodes/nodes.consumes';
import { READ_FORBIDDEN } from '$core/nodes/nodes-refusals';
import { NodeCleanup } from './node-cleanup';

const CLEANED = 'a node with unused images, asked by an admin';
const UNREPORTED = 'nodes, asked by an admin';
const URL = '/nodes/api/nodes/laptop/cleanup';
const NOTHING = 'It has removed nothing in the last 30 days.';
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('NodeCleanup', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<NodeCleanup>;

  afterEach(() => http.verify());

  const element = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string) =>
    element().querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
  const count = (selector: string) => element().querySelectorAll(selector).length;
  const redraw = async () => {
    for (let turn = 0; turn < 3; turn++) {
      await settle();
      fixture.detectChanges();
    }
  };
  const press = async (label: string) => {
    const found = [...element().querySelectorAll('button')].find((each) =>
      each.textContent?.trim().startsWith(label),
    );
    if (!found) throw new Error(`no button ${label}`);
    found.click();
    await redraw();
  };
  const recorded = (state = CLEANED) =>
    nodesGoldenMaster<NodeCleanupAnswer>(state, 'getNodeCleanup');

  async function start() {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(nodesClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => new Subject<QitsDomainEvent>() } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(NodeCleanup);
    fixture.componentRef.setInput('node', 'laptop');
    fixture.detectChanges();
    await redraw();
  }
  async function open(answer: object = recorded()) {
    await start();
    http.expectOne(URL).flush(answer);
    await redraw();
  }

  it('shows what was removed, and a dash for a size nobody knows', async () => {
    await open();
    expect(text('[data-looked]')).toBe('Last looked at 2026-01-01 00:00 UTC.');
    expect(text('[data-cleaned-total]')).toBe('Removed: 3, 200 MiB freed');
    const rows = [...element().querySelectorAll('[data-removed]')].map((row) =>
      [...row.querySelectorAll('td')].map((cell) => cell.textContent?.trim()),
    );
    expect(rows).toEqual([
      ['2026-01-01 00:00 UTC', 'network', 'removed-net', '–'],
      ['2026-01-01 00:00 UTC', 'image', 'registry.qits.example.org/qits/example:0', '200 MiB'],
      ['2026-01-01 00:00 UTC', 'container', 'nodes-00000000-0000-4000-8000-000000000006', '–'],
    ]);
    expect(text('[data-only-reports]')).toBe(
      'Removing is switched off: the agents only report what is unused.',
    );
    expect(element().textContent).not.toContain('Show all');
  });

  it('shows what could not be removed first, with the reason as text', async () => {
    const answer = recorded();
    const reason = 'conflict: <b>unable</b> to delete';
    await open({
      ...answer,
      removals: answer.removals.map((row) => (row.problem ? { ...row, problem: reason } : row)),
    });
    expect(text('[data-failures] h3')).toBe('Could not be removed (1)');
    const failure = text('[data-failure]');
    expect(failure).toContain('registry.qits.example.org/qits/another:1');
    expect(failure).toContain('last try 2026-01-01 00:00 UTC');
    expect(failure).toContain(reason);
    const order = element()
      .querySelector('[data-failures]')!
      .compareDocumentPosition(element().querySelector('table')!);
    expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows the newest ten of each list, then all', async () => {
    const answer = recorded();
    const many = (from: object | undefined, name: string) =>
      Array.from({ length: 12 }, (_, at) => ({
        ...from,
        id: `${name}-${at}`,
        name: `${name}:${at}`,
      }));
    await open({
      ...answer,
      removed: 12,
      removals: [
        ...many(
          answer.removals.find((row) => row.problem === null),
          'gone',
        ),
        ...many(
          answer.removals.find((row) => row.problem !== null),
          'stuck',
        ),
      ],
    });
    expect([count('[data-failure]'), count('[data-removed]')]).toEqual([10, 10]);
    expect(element().querySelector('[data-removed="gone-0"]')).not.toBeNull();
    // The first button is that of the failures, which come first.
    await press('Show all 12');
    expect([count('[data-failure]'), count('[data-removed]')]).toEqual([12, 10]);
    await press('Show all 12');
    expect([count('[data-failure]'), count('[data-removed]')]).toEqual([12, 12]);
    await press('Show fewer');
    expect([count('[data-failure]'), count('[data-removed]')]).toEqual([10, 12]);
  });

  it('says when it removed nothing', async () => {
    await open({ ...recorded(), remove: true, removed: 0, freedBytes: 0, removals: [] });
    expect(text('[data-nothing-removed]')).toBe(NOTHING);
    expect(text('[data-looked]')).toContain('Last looked at');
    expect(element().querySelector('[data-only-reports]')).toBeNull();
    expect(element().querySelector('[data-failures]')).toBeNull();
    expect(element().querySelector('table')).toBeNull();
  });

  it('says that no clean-up was reported yet, and still shows older removals', async () => {
    await open(recorded(UNREPORTED));
    expect(text('[data-looked]')).toBe('Its agent has not reported a clean-up yet.');
    expect(element().querySelector('[data-nothing-removed]')).toBeNull();
    fixture.componentInstance.reload();
    await redraw();
    http.expectOne(URL).flush({ ...recorded(), lookedAt: null });
    await redraw();
    expect(text('[data-looked]')).toBe('Its agent has not reported a clean-up yet.');
    expect(count('[data-removed]')).toBe(3);
  });

  it('offers Retry when the read fails, and says nothing about removals before the answer', async () => {
    await start();
    expect(element().textContent).not.toContain(NOTHING);
    http.expectOne(URL).flush(null, { status: 503, statusText: 'Service Unavailable' });
    await redraw();
    const failure = element().querySelector('ui-load-failure')!;
    expect(failure.classList.contains('hidden')).toBe(false);
    expect(failure.textContent).toContain('The clean-up could not be read.');
    await press('Retry');
    http.expectOne(URL).flush(recorded());
    await redraw();
    expect(failure.classList.contains('hidden')).toBe(true);
    expect(count('[data-removed]')).toBe(3);
  });

  it('says which roles may read it', async () => {
    await start();
    http.expectOne(URL).flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    expect(text('[role="alert"]')).toBe(READ_FORBIDDEN);
  });
});
