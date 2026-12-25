import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { filter, Subject } from 'rxjs';
import { client as deploymentsClient } from '../../api/deployments/client.gen';
import { provideHeyApiClient } from '../../api/deployments/client/client.gen';
import {
  EDGE_READ_FORBIDDEN,
  ENDPOINT_FORBIDDEN,
  PUBLIC_EDGE_POLL_MS,
} from '$core/deployments/public-edge';
import { deploymentsGoldenMasters } from '../../../testing/golden-masters';
import { EDGE_NOW, PUBLIC_EDGES, type PublicEdgeCase } from '../../../testing/public-edge';
import { PublicPage } from './public.page';

const EDGE = '/deployments/api/public-edge';
const ENDPOINT = '/deployments/api/endpoints/00000000-0000-4000-8000-000000000001';
/** The recorded answers of the two writes; they are for a port, whose fields read are a path's too. */
const answered = (operationId: string) =>
  deploymentsGoldenMasters.body('a published port waiting for a person', operationId) as Record<
    string,
    unknown
  >;

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('PublicPage', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<PublicPage>;
  let events: Subject<QitsDomainEvent>;
  /** What `pollWhile` started, called by hand in place of waiting 30 s. */
  let polls: { every: number; run: () => void }[];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: EDGE_NOW });
    polls = [];
    const started = globalThis.setInterval;
    vi.spyOn(globalThis, 'setInterval').mockImplementation(((run: () => void, every: number) => {
      if (every !== PUBLIC_EDGE_POLL_MS) return started(run, every);
      polls.push({ every, run });
      return started(() => undefined, 1 << 30);
    }) as typeof setInterval);
    events = new Subject();
    const named = (names: readonly string[]) =>
      events.pipe(filter((event) => names.includes(event.name)));
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', children: [] }]),
        provideHeyApiClient(deploymentsClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: named } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    fixture.destroy();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const redraw = async () => {
    for (let turn = 0; turn < 3; turn++) {
      await settle();
      fixture.detectChanges();
    }
  };
  const answer = async (name: PublicEdgeCase) => {
    http.expectOne(EDGE).flush(PUBLIC_EDGES[name]);
    await redraw();
  };
  const start = async () => {
    fixture = TestBed.createComponent(PublicPage);
    fixture.detectChanges();
    await redraw();
  };
  const open = async (name: PublicEdgeCase) => {
    await start();
    await answer(name);
  };
  const row = (path: string) =>
    [...element().querySelectorAll<HTMLElement>('[data-public-path]')].find((each) =>
      each.dataset['publicPath']!.endsWith(path),
    )!;
  const buttons = (within: ParentNode) =>
    [...within.querySelectorAll('button')].map((each) => each.textContent?.trim());
  const press = async (label: string, within: ParentNode = element()) => {
    const found = [...within.querySelectorAll('button')].find(
      (each) => each.textContent?.trim() === label,
    );
    if (!found) throw new Error(`no button ${label}`);
    found.click();
    await redraw();
  };
  const states = () =>
    [...element().querySelectorAll<HTMLElement>('[data-public-path]')].map((each) => [
      each.dataset['publicPath']!.replace(/^.*:8443/, ''),
      each.dataset['state'],
    ]);
  const statement = () => element().querySelector('[data-edge]')?.textContent ?? '';

  it('lists each path below its public host, with whose it is and what it was asked', async () => {
    await open('differing');
    expect(
      [...element().querySelectorAll('[data-host] h2')].map((host) => host.textContent?.trim()),
    ).toEqual(['mail.public.example.test', 'nodes.public.example.test']);
    expect(states()).toEqual([
      ['/admin', 'refused'],
      ['/hooks', 'down'],
      ['/old', 'undeclared'],
      ['/download', 'live'],
      ['/join', 'live'],
      ['/taken', 'not public'],
    ]);
    const join = row('/join');
    expect(join.querySelector('a')?.getAttribute('href')).toBe(
      'https://nodes.public.example.test:8443/join',
    );
    expect([...join.querySelectorAll('dd')].map((fact) => fact.textContent?.trim())).toEqual([
      'nodes',
      'nodes-control',
      '2m ago',
      '0.42',
      '12,304',
    ]);
    expect(join.querySelector('[data-sentence]')?.textContent).toContain('Live since 24 Dec 2026');
    expect(row('/admin').textContent).toContain('Refused by ada.');
  });

  it('names what is down and what is undeclared first', async () => {
    await open('differing');
    const differences = element().querySelector('[data-differences]')!;
    expect(
      [...differences.querySelectorAll('li ui-chip')].map((chip) => chip.textContent?.trim()),
    ).toEqual(['down', 'undeclared']);
    expect(
      differences.compareDocumentPosition(element().querySelector('[data-host]')!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('names no difference when there is none', async () => {
    await open('agreeing');
    expect(element().querySelector('[data-differences]')).toBeNull();
    expect(statement()).toContain('The edge answers');
  });

  it.each([
    ['unreachable', 'The edge does not answer', '25 Dec 2026 08:00:00Z (2h ago)'],
    ['unsupported', 'The edge cannot say what it serves', 'It has not given an answer yet'],
    ['absent', 'No edge is deployed here', 'only what is declared'],
  ] as const)('%s: says so, and calls no path down', async (name, title, text) => {
    await open(name);
    expect(statement()).toContain(title);
    expect(statement()).toContain(text);
    expect(element().querySelector('[data-differences]')).toBeNull();
    for (const [, state] of states()) expect(['unknown', 'refused', 'not public']).toContain(state);
    expect(states()).toContainEqual(['/join', 'unknown']);
  });

  it('keeps the figures of the last good answer while the edge does not answer', async () => {
    await open('unreachable');
    expect(row('/join').textContent).toContain('12,304');
    expect(row('/join').textContent).toContain('Whether it is live is not known.');
  });

  it('says that nothing is declared when there is no path', async () => {
    await open('empty');
    expect(element().textContent).toContain('No path to show');
  });

  it('refuses a path only after it was confirmed, says what the answer adds, and reads again', async () => {
    await open('agreeing');
    await press('Refuse…', row('/join'));
    const dialog = row('/join').querySelector('[role="alertdialog"]')!;
    expect(dialog.textContent).toContain('Nobody outside the platform reaches');
    await press('Keep it open', dialog);
    expect(row('/join').querySelector('[role="alertdialog"]')).toBeNull();

    await press('Refuse…', row('/join'));
    await press('Refuse /join', row('/join'));
    const post = http.expectOne(`${ENDPOINT}/refuse`);
    expect(post.request.method).toBe('POST');
    // The recorded answer, with the note of a path that a shorter one serves all the same.
    post.flush({ ...answered('refuseEndpoint'), note: '/ serves it all the same' });
    await redraw();
    await answer('agreeing');
    expect(row('/join').querySelector('[role="status"]')?.textContent).toBe(
      'Refused. The edge drops the path within seconds. / serves it all the same',
    );
  });

  it('opens a refused path again, and says when it is not public all the same', async () => {
    await open('differing');
    expect(buttons(row('/admin'))).toEqual(['Open again']);
    await press('Open again', row('/admin'));
    const post = http.expectOne(`${ENDPOINT}/approve`);
    expect(post.request.method).toBe('POST');
    // The recorded answer, with another application that has the path by now.
    post.flush({ ...answered('approveEndpoint'), refused: 'mail-web has /admin' });
    await redraw();
    await answer('differing');
    expect(row('/admin').querySelector('[role="status"]')?.textContent).toBe(
      'No longer refused, but not public yet: mail-web has /admin',
    );
  });

  it('says who may refuse a path when the viewer may not, and keeps it', async () => {
    await open('agreeing');
    await press('Refuse…', row('/join'));
    await press('Refuse /join', row('/join'));
    http.expectOne(`${ENDPOINT}/refuse`).flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    await answer('agreeing');
    expect(row('/join').querySelector('[role="alert"]')?.textContent).toBe(ENDPOINT_FORBIDDEN);
    expect(row('/join').dataset['state']).toBe('live');
  });

  it('offers nothing for a path that cannot be refused', async () => {
    await open('differing');
    expect(buttons(row('/old'))).toEqual([]);
  });

  it('names no person and offers nothing for a path that no person refused', async () => {
    await open('differing');
    expect(row('/taken').textContent).not.toContain('Refused by');
    expect(buttons(row('/taken'))).toEqual([]);
  });

  it('shows a path once for each application during a hand-over', async () => {
    await open('handover');
    expect(states()).toEqual([
      ['/join', 'still served'],
      ['/join', 'down'],
    ]);
    expect(
      [...element().querySelectorAll('[data-differences] li')].map((each) => each.textContent),
    ).toEqual([expect.stringContaining('nodes-next'), expect.stringContaining('nodes-control')]);
  });

  it('reads again every 30 s, and keeps the last answer when that fails', async () => {
    await open('differing');
    expect(polls.map(({ every }) => every)).toEqual([30_000]);
    polls[0].run();
    await redraw();
    http.expectOne(EDGE).flush(null, { status: 502, statusText: 'Bad Gateway' });
    await redraw();
    expect(element().querySelector('ui-load-failure')?.textContent).toContain(
      'What follows is its last answer',
    );
    expect(element().querySelector('[data-differences]')).toBeNull();
    expect(states()).toContainEqual(['/hooks', 'unknown']);
    expect(row('/join').textContent).toContain('12,304');

    polls[0].run();
    await redraw();
    await answer('differing');
    expect(states()).toContainEqual(['/hooks', 'down']);
  });

  it('reads again when the tab is shown again, and after a deployment', async () => {
    await open('agreeing');
    document.dispatchEvent(new Event('visibilitychange'));
    await redraw();
    await answer('differing');
    events.next({ name: 'DeploymentActive' } as QitsDomainEvent);
    await vi.waitFor(async () => {
      await redraw();
      http.expectOne(EDGE).flush(PUBLIC_EDGES.agreeing);
    }, 4000);
    await redraw();
    expect(element().querySelector('[data-differences]')).toBeNull();
  });

  it('names the roles that may read when the viewer may not', async () => {
    await start();
    http.expectOne(EDGE).flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    expect(element().querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      EDGE_READ_FORBIDDEN,
    );
  });

  it('offers to try again when it could not be read at all', async () => {
    await start();
    http.expectOne(EDGE).flush(null, { status: 502, statusText: 'Bad Gateway' });
    await redraw();
    expect(element().textContent).toContain('What is public could not be read.');
    await press('Retry');
    await answer('agreeing');
    expect(states()).toHaveLength(2);
  });
});
