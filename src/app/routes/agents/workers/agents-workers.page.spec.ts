import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID, type Provider } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QitsStaleReads } from '@qits/angular';
import { filter, Subject } from 'rxjs';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { REFRESH_DEBOUNCE_MS } from '$core/events/refresh-on';
import { NEW_WORKER_REST_MS, WORKERS_POLL_MS } from '$core/work/workers';
import {
  BUSY,
  ENDING,
  HARNESS_REPORTS,
  LEFT_OVER,
  REFUSED,
  WORK_QUEUES,
  WORKER_LISTS,
  WORKERS_NOW,
  withoutHarnesses,
  withoutQuotas,
  type WorkerListCase,
  type WorkQueueCase,
} from '../../../../testing/workers';
import type { PlatformWorkers, WorkQueue } from '../../../api/projects';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { FakeLiveStreams } from '../../../../testing/live-release';
import { AgentsWorkersPage } from './agents-workers.page';

const QUEUE = '/projects/api/work/queue';
const WORKERS = '/projects/api/workers';
const CAPABILITIES = '/projects/api/agent-capabilities';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** The Workers page (qits-5552, qits-6016), on answers written by the document (`testing/workers.ts`). */
describe('AgentsWorkersPage', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<AgentsWorkersPage>;
  let events: Subject<DomainEvent>;
  /** What `pollWhile` started, called by hand in place of waiting. */
  let polls: (() => void)[];
  /** What ends the rest of New worker after an answer, called by hand as well. */
  let rests: (() => void)[];
  /** How often the page asked what the harnesses reported. */
  let reportsRead: number;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: WORKERS_NOW });
    polls = [];
    rests = [];
    reportsRead = 0;
    const later = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void, after?: number) => {
      if (after !== NEW_WORKER_REST_MS) return later(run, after);
      rests.push(run);
      return later(() => undefined);
    }) as typeof setTimeout);
    const started = globalThis.setInterval;
    vi.spyOn(globalThis, 'setInterval').mockImplementation(((run: () => void, every: number) => {
      if (every !== WORKERS_POLL_MS) return started(run, every);
      polls.push(run);
      return started(() => undefined, 1 << 30);
    }) as typeof setInterval);
    configure();
  });

  function configure(...providers: Provider[]) {
    events = new Subject<DomainEvent>();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        {
          provide: DomainEvents,
          useValue: {
            on: (names: readonly string[]) =>
              events.pipe(filter((event) => names.includes(event.name ?? ''))),
          },
        },
        ...providers,
      ],
    });
    http = TestBed.inject(HttpTestingController);
  }

  afterEach(() => {
    http.verify();
    fixture.destroy();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const textOf = (node: Element | null | undefined) =>
    node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const draw = async () => {
    for (let turn = 0; turn < 3; turn++) {
      TestBed.tick();
      await settle();
      fixture.detectChanges();
    }
  };
  const redraw = async () => {
    await draw();
    // Read once, as soon as the queue is known to have harnesses.
    const reports = http.match(CAPABILITIES);
    reportsRead += reports.length;
    reports.forEach((request) => request.flush(HARNESS_REPORTS));
    if (reports.length) await draw();
  };
  /** The text of the visible element that `selector` finds; undefined for none. */
  const shown = (selector: string, within: ParentNode = element()) => {
    const found = [...within.querySelectorAll(selector)].find(
      (each) => !each.closest('.hidden, .invisible'),
    );
    return found && textOf(found);
  };
  const button = (label: string, within: ParentNode = element()) =>
    [...within.querySelectorAll('button')].find(
      (each) =>
        !each.closest('.hidden') &&
        (textOf(each) === label || each.getAttribute('aria-label') === label),
    );
  const press = async (label: string, within?: ParentNode) => {
    const found = button(label, within);
    if (!found) throw new Error(`no button "${label}"`);
    found.click();
    await redraw();
  };
  const rested = async () => {
    rests.splice(0).forEach((run) => run());
    await redraw();
  };
  const type = async (id: string, value: string) => {
    const field = element().querySelector<HTMLInputElement>(id)!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await redraw();
  };
  const choose = async (mode: string) => {
    element().querySelector<HTMLInputElement>(`input[value=${mode}]`)!.click();
    await redraw();
  };
  const saved = () => [...element().querySelectorAll('form [role=status]')].map(textOf);
  /** The next read finds the queue as `queue`, and the workers as `workers`. */
  const refresh = async (queue: WorkQueue, workers: PlatformWorkers = WORKER_LISTS.several) => {
    polls.forEach((run) => run());
    await redraw();
    http.expectOne({ url: QUEUE, method: 'GET' }).flush(queue);
    http.expectOne({ url: WORKERS, method: 'GET' }).flush(workers);
    await redraw();
  };
  /** The queue that is on, after somebody else has set something. */
  const setBy = (
    changedBy: string,
    mode: WorkQueue['mode'],
    settings: Partial<WorkQueue['settings']> = {},
  ): WorkQueue => ({
    ...WORK_QUEUES.on,
    mode,
    settings: {
      ...WORK_QUEUES.on.settings,
      changedBy,
      changedAt: '2026-12-27T18:29:30Z',
      ...settings,
    },
  });
  const entry = (name: string) => element().querySelector(`[data-worker="${name}"]`)!;
  const listed = (label: string, within: ParentNode = element()) =>
    [...within.querySelectorAll(`ul[aria-label="${label}"] > li`)].map((item) =>
      [...item.children].map(textOf).join(' '),
    );
  const alerts = () =>
    [...element().querySelectorAll('[role=alert]')]
      .filter((each) => !each.closest('.hidden'))
      .map(textOf);

  const answerQueue = (name: WorkQueueCase) =>
    http.expectOne({ url: QUEUE, method: 'GET' }).flush(WORK_QUEUES[name]);
  const answerWorkers = (name: WorkerListCase) =>
    http.expectOne({ url: WORKERS, method: 'GET' }).flush(WORKER_LISTS[name]);
  const answer = async (queue: WorkQueueCase, workers: WorkerListCase) => {
    answerQueue(queue);
    answerWorkers(workers);
    await redraw();
  };
  const start = async () => {
    fixture = TestBed.createComponent(AgentsWorkersPage);
    fixture.detectChanges();
    await redraw();
  };
  const open = async (queue: WorkQueueCase, workers: WorkerListCase = 'several') => {
    await start();
    await answer(queue, workers);
  };
  const write = (method: string, url: string) => http.expectOne({ url, method });
  const refuse = async (
    request: ReturnType<typeof write>,
    status: number,
    body: object | null = null,
  ) => {
    request.flush(body, { status, statusText: 'Refused' });
    await redraw();
  };

  // Criterion 3.
  it('shows what is in work and with whom, what comes next, and what is left alone and why', async () => {
    await open('on');
    // The workers' own entries hold the other three.
    expect(listed('In work')).toEqual([
      'shop-46 Show the totals of a year implementing with the agent developer',
    ]);
    expect(shown('[data-with-workers]')).toBe(
      '3 of them stand with the workers above, the others here.',
    );
    expect(element().querySelectorAll('a[href$="/shop-41"]')).toHaveLength(1);
    expect(listed('Next')).toEqual([
      'shop-39 The basket forgets its last line implementing given back ' +
        'work on it has begun, and an agent held it last, so a worker goes on with it',
      'mail-12 Name the sender in the subject reported',
    ]);
    expect(listed('Left alone')).toEqual([
      'shop-50 Sort the invoices reported it has a refinement room',
    ]);
    expect(textOf(element())).toContain('In work: 4 The next worker comes');
    // The page has one word for them.
    expect(shown('[data-queue-note]')).toBe(
      'The next worker comes when 5 tickets or fewer are in work and enough wait.',
    );
    expect(textOf(element())).toContain('Left alone, and why: 1');
    expect(shown('[data-taken]')).toBe('The next worker takes all of them.');
    expect(button('Show all: Next')).toBeUndefined();
    expect(shown('[data-actions-heading]')).toBe('What it did last');
    expect(listed('Actions')).toEqual([
      '2026-12-27 18:12 UTC mail-7 (Send each reminder only once) is assigned to worker-2.',
    ]);
    // An item opens in its own project.
    expect(element().querySelector('ul[aria-label="Left alone"] a')?.getAttribute('href')).toBe(
      '/work/detail/shop-50',
    );
  });

  it('says in the trial what would be done, and that nothing of it is', async () => {
    await open('trial');
    expect(shown('[data-actions-heading]')).toBe('What it would do now');
    expect(textOf(element())).toContain('This is the trial: nothing of it is done.');
    // A pass on trial counts what it would give out.
    expect(textOf(element())).toContain('Would be in work: 4 ');
    expect(listed('Would be in work')).toHaveLength(1);
    expect(shown('[data-taken]')).toBe('The next worker would take all of them.');
    expect(listed('In work')).toEqual([]);
    expect(listed('Actions')[1]).toContain('worker-4 is created: 4 tickets are in work');
  });

  it('says why the queue gives out no more, and that a list is cut', async () => {
    await open('more');
    expect(shown('[data-queue-note]')).toContain('No node has room');
    expect(shown('[data-more]')).toBe('The list ends after the first 2.');
    expect(shown('[data-taken]')).toBe('The next worker takes the first 10.');
  });

  it('shows of the next tickets what one worker takes, five of those left alone, and the rest on demand', async () => {
    await start();
    const many = (count: number, note: string | null) =>
      Array.from({ length: count }, (_, n) => ({
        ...WORK_QUEUES.on.next[1],
        qualifiedId: `mail-${100 + n}`,
        note,
      }));
    http.expectOne(QUEUE).flush({
      ...WORK_QUEUES.on,
      settings: { ...WORK_QUEUES.on.settings, perWorker: 3, newWorkerAt: 1 },
      next: many(8, null),
      waiting: 8,
      heldUp: many(6, 'it has a refinement room'),
    });
    answerWorkers('several');
    await redraw();
    expect(shown('[data-taken]')).toBe('The next worker takes the first 3.');
    expect(textOf(element())).toContain('Left alone, and why: 6');
    for (const [label, first, all] of [
      ['Next', 3, 8],
      ['Left alone', 5, 6],
    ] as const) {
      expect(listed(label)).toHaveLength(first);
      const more = button(`Show all: ${label}`)!;
      expect([textOf(more), more.getAttribute('aria-expanded')]).toEqual(['Show all', 'false']);
      expect(element().querySelector(`#${more.getAttribute('aria-controls')}`)).toBeTruthy();
      await press(`Show all: ${label}`);
      expect(listed(label)).toHaveLength(all);
      await press(`Show fewer: ${label}`);
      expect(listed(label)).toHaveLength(first);
    }
  });

  it('lists every ticket in work while the workers are not known, and none that their entries show', async () => {
    await start();
    answerQueue('on');
    await refuse(http.expectOne(WORKERS), 503);
    expect(listed('In work')).toHaveLength(4);
    expect(listed('In work')[0]).toBe(
      'shop-41 Export the invoices as CSV implementing with worker-1',
    );
    expect(shown('[data-with-workers]')).toBeUndefined();
    const held = { ...WORK_QUEUES.on, open: 2, items: WORK_QUEUES.on.items.slice(0, 2) };
    await refresh(held);
    expect(listed('In work')).toEqual([]);
    expect(shown('[data-with-workers]')).toBe('All of them stand with the workers above.');
    expect(textOf(element())).not.toContain('Nothing is in work.');
  });

  it('calls who has only the name of a token an agent', async () => {
    const token = 'tok-workspace-admin-agent-01a2b2e8-jfAJVa';
    await start();
    http.expectOne(QUEUE).flush(setBy(token, 'ON'));
    http.expectOne(WORKERS).flush({
      enabled: true,
      workers: [{ ...ENDING, createdBy: token, endingBy: token }],
    });
    await redraw();
    expect(shown('[data-changed]')).toBe('Last changed by an agent, 2026-12-27 18:29 UTC.');
    expect(shown('[data-ending]')).toContain('asked by an agent.');
    expect(shown('[data-facts]')).toContain('Made by an agent,');
    await choose('DRY');
    await refresh(setBy(token, 'OFF'));
    expect(shown('[data-meanwhile=mode]')).toBe(
      'An agent changed this to Off meanwhile. Save sets it to Trial.',
    );
    expect(textOf(element())).not.toContain('tok-');
  });

  it('lists the workers with their tickets while the queue is off, and says that it plans nothing', async () => {
    await open('off');
    expect(shown('[data-queue-off]')).toContain('The queue is off');
    expect(textOf(element())).not.toContain('Nothing waits');
    expect(listed('Open tickets of worker-1', entry('worker-1'))).toHaveLength(2);
    expect(shown('[data-changed]')).toContain('these are the defaults');
    expect(element().querySelector<HTMLInputElement>('#queue-per-worker')!.value).toBe('10');
    expect(element().querySelector<HTMLInputElement>('#queue-target-per-worker')!.value).toBe('20');
    expect(element().querySelector<HTMLInputElement>('#queue-new-worker-at')!.value).toBe('5');
    expect(element().querySelector<HTMLInputElement>('#queue-per-workspace')!.value).toBe('1');
    expect(element().querySelector<HTMLInputElement>('#queue-max-worker-workspaces')!.value).toBe(
      '2',
    );
  });

  it('shows what each worker does, why one does not start and what holds an ending one', async () => {
    await open('on');
    expect(
      ['worker-1', 'worker-2', 'worker-3'].map((name) => shown('ui-chip', entry(name))),
    ).toEqual(['working', 'ending', 'does not start']);
    expect(shown('[data-ending]', entry('worker-2'))).toBe(
      `It is ending since 2026-12-27 18:20 UTC, asked by dana.weber. What still holds it: ${ENDING.heldBecause}`,
    );
    expect(textOf(entry('worker-3'))).toContain('The harness is not signed in on atlas.');
    expect(shown('[data-waits]', entry('worker-1'))).toBe(
      'Waiting since 2026-12-27 17:55 UTC for: the release of shop-41',
    );
    expect(shown('[data-waits]', entry('worker-2'))).toBeUndefined();
    expect(shown('[data-progress]', entry('worker-1'))).toBe('10/20 tickets');
    expect(shown('[data-progress]', entry('worker-2'))).toBe('4/20 tickets');
    expect(shown('[data-progress]', entry('worker-3'))).toBeUndefined();
    expect(shown('[data-note]', entry('worker-1'))).toBe(
      'It gets no more tickets: it has had its 10 tickets.',
    );
    expect(shown('[data-facts]', entry('worker-1'))).toBe(
      'Made by the queue, 2026-12-27 15:02 UTC · on atlas · last sign of life 2026-12-27 18:29 UTC',
    );
    expect(shown('[data-memory]', entry('worker-1'))).toBeUndefined();
    expect(shown('[data-oom]', entry('worker-1'))).toBeUndefined();
  });

  it('shows each worker memory size, pending resize target, and OOM kills', async () => {
    await start();
    answerQueue('on');
    http.expectOne({ url: WORKERS, method: 'GET' }).flush({
      enabled: true,
      workers: [
        { ...BUSY, memoryMb: 8192, memoryTargetMb: 6144, oomKills: 1, lastOomMemoryMb: 4096 },
        { ...ENDING, memoryMb: 4096, memoryTargetMb: 4096, oomKills: 0, lastOomMemoryMb: null },
        { ...REFUSED, memoryMb: null, memoryTargetMb: null, oomKills: null, lastOomMemoryMb: null },
      ],
    });
    await redraw();
    expect(shown('[data-memory]', entry('worker-1'))).toBe('8 GB (target 6 GB)');
    expect(shown('[data-oom]', entry('worker-1'))).toBe('1 OOM kill at 4 GB');
    expect(shown('[data-memory]', entry('worker-2'))).toBe('4 GB');
    expect(shown('[data-oom]', entry('worker-2'))).toBeUndefined();
    expect(shown('[data-memory]', entry('worker-3'))).toBeUndefined();
    expect(shown('[data-oom]', entry('worker-3'))).toBeUndefined();
  });

  it('says once that a worker does not start', async () => {
    await start();
    const refused = { ...WORK_QUEUES.on.workers[0], id: REFUSED.id, name: 'worker-3' };
    const note = `it does not start: ${REFUSED.startRefusal}`;
    http
      .expectOne(QUEUE)
      .flush({ ...WORK_QUEUES.on, workers: [{ ...refused, waitsFor: null, note }] });
    answerWorkers('several');
    await redraw();
    expect(textOf(entry('worker-3')).match(/does not start/g)).toHaveLength(1);
    expect(textOf(entry('worker-3')).split(REFUSED.startRefusal!)).toHaveLength(2);
  });

  it('says in the trial of a worker that the queue would end it', async () => {
    await start();
    const [first] = WORK_QUEUES.trial.workers;
    http.expectOne(QUEUE).flush({
      ...WORK_QUEUES.trial,
      workers: [{ ...first, note: 'the queue would end it' }],
    });
    answerWorkers('busy');
    await redraw();
    expect(shown('[data-note]', entry('worker-1'))).toBe(
      'In the trial it gets no more tickets: the queue would end it.',
    );
  });

  // Criteria 1 and 4.
  it('sends only what was changed, and shows the settings as they were answered', async () => {
    await open('off');
    const trial = element().querySelector<HTMLInputElement>('input[value=DRY]')!;
    expect(button('Save')!.disabled).toBe(true);
    trial.click();
    await redraw();
    // A read meanwhile takes nothing back that was typed.
    polls.forEach((run) => run());
    await redraw();
    await answer('off', 'several');
    expect(trial.checked).toBe(true);
    await press('Save');
    const save = write('PATCH', QUEUE);
    expect(save.request.body).toEqual({ mode: 'DRY' });
    save.flush(WORK_QUEUES.trial);
    await redraw();
    expect(element().querySelector('form [role=status]')?.textContent).toContain('Saved.');
    expect(shown('[data-changed]')).toContain('dana.weber');
    expect(shown('[data-actions-heading]')).toBe('What it would do now');
    await answer('trial', 'several');
  });

  it('checks the numbers, says in a sentence what they do, and sends them', async () => {
    await open('on');
    const batches = () => textOf(element().querySelector('[data-batches]'));
    expect(batches()).toBe(
      'When 5 tickets or fewer are in work, a new worker starts with the next 10 and takes up to 20 in total.',
    );
    await type('#queue-per-worker', '51');
    expect(alerts()).toEqual(['Tickets per worker: a whole number from 1 to 50.']);
    expect(batches()).toBe('');
    expect(button('Save')!.disabled).toBe(true);
    await type('#queue-per-worker', '5');
    expect(alerts()).toEqual(['The next worker must come at fewer tickets than one worker gets.']);
    expect(button('Save')!.disabled).toBe(true);
    await type('#queue-per-worker', '8');
    await type('#queue-new-worker-at', '50');
    expect(alerts()).toEqual(['Start the next worker: a whole number from 0 to 49.']);
    await type('#queue-new-worker-at', '3');
    await type('#queue-target-per-worker', '0');
    expect(alerts()).toEqual(['Target tickets per worker: a whole number from 1 to 100.']);
    expect(
      element()
        .querySelector<HTMLInputElement>('#queue-target-per-worker')!
        .getAttribute('aria-invalid'),
    ).toBe('true');
    expect(batches()).toBe('');
    expect(button('Save')!.disabled).toBe(true);
    await type('#queue-target-per-worker', '101');
    expect(alerts()).toEqual(['Target tickets per worker: a whole number from 1 to 100.']);
    expect(button('Save')!.disabled).toBe(true);
    await type('#queue-target-per-worker', '7');
    expect(alerts()).toEqual([
      'Target tickets per worker must be at least the tickets per worker.',
    ]);
    expect(
      element()
        .querySelector<HTMLInputElement>('#queue-target-per-worker')!
        .getAttribute('aria-invalid'),
    ).toBe('true');
    expect(batches()).toBe('');
    expect(button('Save')!.disabled).toBe(true);
    await type('#queue-target-per-worker', '8');
    expect(alerts()).toEqual([]);
    expect(batches()).toBe(
      'When 3 tickets or fewer are in work, a new worker starts with the next 8.',
    );
    await type('#queue-target-per-worker', '16');
    // The sentence goes by what is typed.
    expect(batches()).toBe(
      'When 3 tickets or fewer are in work, a new worker starts with the next 8 and takes up to 16 in total.',
    );
    await type('#queue-per-workspace', '2');
    await type('#queue-max-worker-workspaces', '0');
    expect(alerts()).toEqual(['Max parallel worker workspaces: a whole number from 1 to 50.']);
    expect(button('Save')!.disabled).toBe(true);
    await type('#queue-max-worker-workspaces', '51');
    expect(alerts()).toEqual(['Max parallel worker workspaces: a whole number from 1 to 50.']);
    expect(button('Save')!.disabled).toBe(true);
    await type('#queue-max-worker-workspaces', '4');
    expect(alerts()).toEqual([]);
    await press('Save');
    const save = write('PATCH', QUEUE);
    expect(save.request.body).toEqual({
      perWorker: 8,
      targetPerWorker: 16,
      newWorkerAt: 3,
      workersPerWorkspace: 2,
      maxWorkerWorkspaces: 4,
    });
    await refuse(save, 503, { message: 'The database does not answer.' });
    expect(alerts()[0]).toContain('not known whether the settings were saved');
    // What was typed stays.
    expect(element().querySelector<HTMLInputElement>('#queue-per-worker')!.value).toBe('8');
    expect(element().querySelector<HTMLInputElement>('#queue-target-per-worker')!.value).toBe('16');
    expect(element().querySelector<HTMLInputElement>('#queue-max-worker-workspaces')!.value).toBe(
      '4',
    );
  });

  it('sends no setting that is back at what is set, so that a change of somebody else stays', async () => {
    await open('on');
    await choose('DRY');
    await choose('ON');
    await type('#queue-per-worker', '12');
    await type('#queue-per-worker', '10');
    expect(button('Save')!.disabled).toBe(true);
    await refresh(setBy('kim.lee', 'OFF', { perWorker: 20 }));
    expect(element().querySelector<HTMLInputElement>('input[value=OFF]')!.checked).toBe(true);
    await type('#queue-per-workspace', '2');
    await press('Save');
    const save = write('PATCH', QUEUE);
    expect(save.request.body).toEqual({ workersPerWorkspace: 2 });
    await refuse(save, 503);
  });

  it('says who changed a setting meanwhile, and to what Save sets it', async () => {
    await open('trial');
    await choose('ON');
    await type('#queue-per-worker', '12');
    await refresh(setBy('kim.lee', 'OFF'));
    const said = (setting: string) => shown(`[data-meanwhile=${setting}]`);
    expect(said('mode')).toBe('kim.lee changed this to Off meanwhile. Save sets it to On.');
    expect(said('perWorker')).toBeUndefined();
    // It stays through a later change of another setting, with the name of who made this one.
    await refresh(setBy('dana.weber', 'OFF', { perWorker: 20 }));
    expect(said('mode')).toContain('kim.lee');
    expect(said('perWorker')).toBe('dana.weber changed this to 20 meanwhile. Save sets it to 12.');
    // Somebody else has set what was typed: no change is left.
    await refresh(setBy('dana.weber', 'ON', { perWorker: 12 }));
    expect(said('mode')).toBeUndefined();
    expect(button('Save')!.disabled).toBe(true);
    expect(button('Undo')).toBeUndefined();
  });

  const chosen = () =>
    [...element().querySelectorAll<HTMLInputElement>('[data-harnesses] input')].map(
      ({ value, checked, disabled }) =>
        `${value}${checked ? ' on' : ''}${disabled ? ' fixed' : ''}`,
    );
  const toggle = async (harness: string) => {
    element().querySelector<HTMLInputElement>(`input[value=${harness}]`)!.click();
    await redraw();
  };

  // qits-5618, criteria 1, 2 and 7.
  it('chooses one harness or several in the order of their turns, and never none', async () => {
    await open('on');
    expect(chosen()).toEqual(['CLAUDE on fixed', 'AGY']);
    expect(shown('[data-turns]')).toBe('Every new worker is Claude Code.');
    await toggle('AGY');
    expect(chosen()).toEqual(['CLAUDE on', 'AGY on']);
    expect(shown('[data-turns]')).toBe(
      'New workers take turns: Claude Code, then Antigravity, and then from the start.',
    );
    await toggle('CLAUDE');
    expect(chosen()).toEqual(['CLAUDE', 'AGY on fixed']);
    await toggle('CLAUDE');
    await press('Save');
    const save = write('PATCH', QUEUE);
    expect(save.request.body).toEqual({ harnesses: ['AGY', 'CLAUDE'] });
    await refuse(save, 503);
    // Back to what is set, it is no change.
    await toggle('AGY');
    expect(button('Save')!.disabled).toBe(true);
  });

  it('asks once what the harnesses reported', async () => {
    await open('on');
    await refresh(WORK_QUEUES.on);
    expect(reportsRead).toBe(1);
  });

  it('says in names who changed the harnesses meanwhile', async () => {
    await open('on');
    await toggle('AGY');
    await refresh(setBy('kim.lee', 'ON', { harnesses: ['AGY'] }));
    expect(shown('[data-meanwhile=harnesses]')).toBe(
      'kim.lee changed this to Antigravity meanwhile. Save sets it to Claude Code, then Antigravity.',
    );
  });

  // Criterion 4: it can be chosen all the same.
  it('says beside a harness that nobody is signed in to it, as far as that is known', async () => {
    await open('on');
    const labels = [...element().querySelectorAll('[data-harnesses] label')].map(textOf);
    expect(labels).toEqual([
      'Claude Code',
      'Antigravity – not signed in, so its turn is passed over',
    ]);
    await toggle('AGY');
    expect(chosen()).toEqual(['CLAUDE on', 'AGY on']);
  });

  // Criteria 4, 5 and 6.
  it('says above all which worker comes next and when, and who is passed over', async () => {
    await open('turns');
    expect(shown('[data-next-worker] p')).toBe(
      'Next worker: Claude Code, after 3 more tickets are finished.',
    );
    expect(shown('[data-passed-over]')).toBe('Antigravity is passed over: it is not signed in.');
    const box = element().querySelector('[data-next-worker]')!;
    const settings = element().querySelector('#settings-heading')!;
    expect(box.compareDocumentPosition(settings)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(shown('[data-harness]', entry('worker-1'))).toBe('Claude Code');
    expect(shown('[data-harness]', entry('worker-2'))).toBe('Antigravity');
  });

  // qits-5726.
  it('shows the quota of both providers, and that a worker waits for its reset', async () => {
    await open('held', 'atLimit');
    expect(
      [...element().querySelectorAll('[data-quota] h3')].map((h) => h.textContent?.trim()),
    ).toEqual([
      'Claude Code',
      'Antigravity, Gemini models',
      expect.stringContaining('Antigravity, other models'),
    ]);
    expect(shown('[data-unused]')).toContain('does not count');
    expect(element().querySelectorAll('[data-limit] ui-chip')).toHaveLength(2);
    expect(shown('[data-held]')).toBeUndefined(); // "passed over" says it
    expect(element().querySelectorAll('[data-passed-over]')).toHaveLength(2);
    expect(entry('worker-1').textContent).toContain('waits for quota');
    expect(shown('[data-waits]', entry('worker-1'))).toBe(
      'Waiting since 2026-12-27 18:05 UTC for: the reset of the weekly limit at 2026-12-29 20:00 UTC',
    );
  });

  it('shows the quota with the queue off, and what is not known', async () => {
    await open('offWithQuota', 'atLimit');
    expect(shown('[data-used]')).toBe(
      '100% used, resets 2026-12-29 20:00 UTC, as of 2026-12-27 18:28 UTC',
    );
    expect(shown('[data-held]')).toContain('Held back: it has used 100% of its weekly limit');
    expect(entry('worker-1').textContent).toContain('waits for quota');
    await refresh(WORK_QUEUES.on);
    expect(shown('[data-quotas]')).toContain('Not known yet.');
    await refresh(withoutQuotas(WORK_QUEUES.on));
    expect(shown('[data-quotas]')).toBeUndefined();
  });

  it('works as before with a service that knows no harness, and hides them', async () => {
    await start();
    http.expectOne(QUEUE).flush(withoutHarnesses(WORK_QUEUES.on));
    const { harness: _harness, ...before } = BUSY;
    http.expectOne(WORKERS).flush({ enabled: true, workers: [before] });
    await redraw();
    expect(reportsRead).toBe(0);
    expect(shown('[data-next-worker]')).toBeUndefined();
    expect(shown('[data-quotas]')).toBeUndefined();
    expect(shown('[data-harnesses]')).toBeUndefined();
    expect(shown('[data-harness]')).toBeUndefined();
    expect(entry('worker-1')).toBeTruthy();
    await type('#queue-per-worker', '12');
    await press('Save');
    const save = write('PATCH', QUEUE);
    expect(save.request.body).toEqual({ perWorker: 12 });
    await refuse(save, 503);
  });

  it('takes Saved back when somebody else changes something', async () => {
    await open('off');
    await choose('DRY');
    await press('Save');
    write('PATCH', QUEUE).flush(WORK_QUEUES.trial);
    await redraw();
    await answer('trial', 'several');
    expect(saved()).toEqual(['Saved. It counts within half a minute.']);
    await refresh(setBy('kim.lee', 'DRY'));
    expect(saved()).toEqual([]);
  });

  it('says beside the setting that workers of one workspace can interrupt each other', async () => {
    await open('off');
    expect(textOf(element().querySelector('#queue-per-worker-hint'))).toBe('1 to 50 at once.');
    expect(textOf(element().querySelector('#queue-target-per-worker-hint'))).toBe(
      '1 to 100 in total.',
    );
    expect(textOf(element().querySelector('#queue-per-workspace-hint'))).toBe(
      '1 to 10. They share the workspace’s memory, so two big builds at the same time can interrupt both.',
    );
    expect(textOf(element().querySelector('#queue-max-worker-workspaces-hint'))).toBe(
      '1 to 50. Limits how many worker workspaces may run in parallel.',
    );
  });

  it('tracks meanwhile changes and patch-only save for target tickets per worker (qits-6222)', async () => {
    await open('on');
    await type('#queue-target-per-worker', '30');
    await refresh(setBy('kim.lee', 'ON', { targetPerWorker: 25 }));
    expect(shown('[data-meanwhile=targetPerWorker]')).toBe(
      'kim.lee changed this to 25 meanwhile. Save sets it to 30.',
    );
    await press('Save');
    const save = write('PATCH', QUEUE);
    expect(save.request.body).toEqual({ targetPerWorker: 30 });
    save.flush(setBy('dana.weber', 'ON', { targetPerWorker: 30 }));
    await redraw();
    expect(shown('[data-meanwhile=targetPerWorker]')).toBeUndefined();
    expect(element().querySelector<HTMLInputElement>('#queue-target-per-worker')!.value).toBe('30');
    await answer('on', 'several');
  });

  it('tracks meanwhile changes and patch-only save for max parallel worker workspaces (qits-6150)', async () => {
    await open('on');
    await type('#queue-max-worker-workspaces', '5');
    await refresh(setBy('kim.lee', 'ON', { maxWorkerWorkspaces: 3 }));
    expect(shown('[data-meanwhile=maxWorkerWorkspaces]')).toBe(
      'kim.lee changed this to 3 meanwhile. Save sets it to 5.',
    );
    await press('Save');
    const save = write('PATCH', QUEUE);
    expect(save.request.body).toEqual({ maxWorkerWorkspaces: 5 });
    save.flush(setBy('dana.weber', 'ON', { maxWorkerWorkspaces: 5 }));
    await redraw();
    expect(shown('[data-meanwhile=maxWorkerWorkspaces]')).toBeUndefined();
    expect(element().querySelector<HTMLInputElement>('#queue-max-worker-workspaces')!.value).toBe(
      '5',
    );
    await answer('on', 'several');
  });

  // Criterion 5.
  it('takes every control away once a change is refused for the role, and still shows everything', async () => {
    await open('on');
    await press('New worker');
    await refuse(write('POST', WORKERS), 403, { message: 'no' });
    await answer('on', 'several');
    expect(shown('[data-read-only]')).toContain('You can see this page but not change it.');
    for (const label of ['New worker', 'Save', 'Decommission worker-1', 'End worker-2 by force']) {
      expect([label, button(label)]).toEqual([label, undefined]);
    }
    expect(
      [...element().querySelectorAll<HTMLInputElement>('form input')].every((each) =>
        each.matches(':disabled'),
      ),
    ).toBe(true);
    expect(listed('In work')).toHaveLength(1);
    expect(entry('worker-1')).toBeTruthy();
  });

  it.each(['settings', 'end'])('does so for the %s as well', async (what) => {
    await open('on');
    if (what === 'settings') {
      element().querySelector<HTMLInputElement>('input[value=OFF]')!.click();
      await redraw();
      await press('Save');
      await refuse(write('PATCH', QUEUE), 403);
      // What counts shows again, not what was refused.
      expect(element().querySelector<HTMLInputElement>('input[value=ON]')!.checked).toBe(true);
    } else {
      await press('Decommission worker-1');
      await press('Decommission it');
      await refuse(write('POST', `${WORKERS}/${BUSY.id}/end`), 403);
      expect(element().querySelector('[role=alertdialog]')).toBeNull();
    }
    expect(shown('[data-read-only]')).toBeTruthy();
    expect(button('New worker')).toBeUndefined();
  });

  // Criterion 8.
  it.each([
    [
      'on',
      'It gets tickets when the queue has some for it. Without one, the queue may end it after an hour.',
    ],
    ['off', 'It waits for tickets that somebody assigns to it, because the queue is not on.'],
  ] as const)('makes a worker with the queue %s', async (queue, then) => {
    await open(queue);
    await press('New worker');
    expect(button('Making it…')!.disabled).toBe(true);
    const made = write('POST', WORKERS);
    expect(made.request.body.requestKey).toMatch(/^[0-9a-f-]{36}$/);
    made.flush({ ...BUSY, name: 'worker-4' });
    await redraw();
    expect(shown('[data-made]')).toBe(`worker-4 is made and starts now. ${then}`);
    await answer(queue, 'several');
    // A click right after the answer was meant for this one.
    expect(button('New worker')!.disabled).toBe(true);
    await rested();
    // The next press is another worker.
    await press('New worker');
    const next = write('POST', WORKERS);
    expect(next.request.body.requestKey).not.toBe(made.request.body.requestKey);
    next.flush({ ...BUSY, name: 'worker-5' });
    await redraw();
    await answer(queue, 'several');
  });

  it.each([
    ['WORKERS_OFF', 409, 'No worker was made. Workers are switched off on this platform.'],
    ['NO_SPACE_AVAILABLE', 409, 'No worker was made. No node has room for another workspace.'],
    [
      'WORKER_NOT_FILLED',
      409,
      'No worker was made. No node could put the files into its workspace.',
    ],
    [
      'CAPACITY_UNKNOWN',
      503,
      'No worker was made. It is not known now whether a node has room. Try again in a moment.',
    ],
  ])('says %s in words', async (error, status, text) => {
    await open('on');
    await press('New worker');
    await refuse(write('POST', WORKERS), status, { error, message: 'atlas has 2 GB free.' });
    expect(alerts()).toEqual([`${text}atlas has 2 GB free.`]);
    expect(button('Try again')).toBeUndefined();
    await answer('on', 'several');
  });

  it('sends the same request again when no answer came, so that there is no second worker', async () => {
    await open('on');
    await press('New worker');
    const first = write('POST', WORKERS);
    first.error(new ProgressEvent('error'));
    await redraw();
    expect(alerts()[0]).toContain('No answer, so it is not known whether the worker was made.');
    await answer('on', 'several');
    await press('Try again');
    const again = write('POST', WORKERS);
    expect(again.request.body).toEqual(first.request.body);
    again.flush({ ...BUSY, name: 'worker-4' });
    await redraw();
    expect(alerts()).toEqual([]);
    expect(shown('[data-made]')).toContain('worker-4');
    await answer('on', 'several');
  });

  it('makes another worker with New worker, also after a press without an answer', async () => {
    await open('on');
    await press('New worker');
    const first = write('POST', WORKERS);
    await refuse(first, 503);
    await answer('on', 'several');
    await rested();
    await press('New worker');
    const next = write('POST', WORKERS);
    expect(next.request.body.requestKey).not.toBe(first.request.body.requestKey);
    next.flush({ ...BUSY, name: 'worker-4' });
    await redraw();
    await answer('on', 'several');
  });

  it('goes by the state: a worker whose end got no answer is not ending', async () => {
    await start();
    answerQueue('on');
    const asked = { ...BUSY, endingAt: ENDING.endingAt, endingBy: 'dana.weber' };
    http.expectOne(WORKERS).flush({ enabled: true, workers: [asked] });
    await redraw();
    expect(shown('ui-chip', entry('worker-1'))).toBe('working');
    expect(shown('[data-ending]')).toBeUndefined();
    expect(button('Decommission worker-1')).toBeTruthy();
    expect(button('End worker-1 by force')).toBeUndefined();
  });

  it('offers no new worker where workers are switched off', async () => {
    await open('off', 'switchedOff');
    expect(shown('[data-switched-off]')).toContain('Workers are switched off');
    expect(button('New worker')!.disabled).toBe(true);
    expect(textOf(element())).toContain('There is no worker.');
  });

  // Criterion 9.
  it('names the tickets that become unassigned before it decommissions a worker', async () => {
    await open('on');
    await press('Decommission worker-1');
    const question = entry('worker-1').querySelector('[role=alertdialog]')!;
    expect(textOf(question)).toContain('Decommission worker-1?');
    expect(textOf(question)).toContain('pushes its work and writes on each ticket where it stands');
    expect(textOf(question)).not.toContain('can be lost');
    expect(listed('Tickets that become unassigned', question)).toEqual([
      'shop-41 Export the invoices as CSV implementing',
      'shop-44 Round the totals verifying',
    ]);
    expect(shown('[data-may-follow]', question)).toBe(
      'The queue is on, so a new worker may follow by itself.',
    );
    await press('Keep it');
    expect(element().querySelector('[role=alertdialog]')).toBeNull();
    http.expectNone(`${WORKERS}/${BUSY.id}/end`);

    await press('Decommission worker-1');
    await press('Decommission it');
    const end = write('POST', `${WORKERS}/${BUSY.id}/end`);
    expect(end.request.body).toEqual({ force: false });
    end.flush({ ...BUSY, state: 'ENDING' });
    await redraw();
    const said = shown('[data-ended]')!;
    expect(said).toContain('worker-1 gets nothing more and hands over. Then it ends.');
    expect(said).toContain('shop-41 Export the invoices as CSV');
    expect(said).toContain('a new worker may follow');
    await answer('on', 'several');
  });

  it('says nothing of a new worker while the queue is off', async () => {
    await open('off');
    await press('Decommission worker-1');
    expect(element().querySelector('[data-may-follow]')).toBeNull();
  });

  // Criterion 10.
  it('ends by force only after a question of its own that names what can be lost', async () => {
    await open('on');
    // One that works is asked first; one that ends or does not run can be forced.
    expect(button('End worker-1 by force')).toBeUndefined();
    expect(button('End worker-3 by force')).toBeTruthy();
    expect(button('Decommission worker-2')).toBeUndefined();
    await press('End worker-2 by force');
    http.expectNone(`${WORKERS}/${ENDING.id}/end`);
    const question = entry('worker-2').querySelector('[role=alertdialog]')!;
    expect(textOf(question)).toContain('End worker-2 by force?');
    expect(textOf(question)).toContain('Work that it has not pushed can be lost.');
    expect(listed('Tickets that become unassigned', question)).toHaveLength(1);
    const why = question.querySelector<HTMLInputElement>('input')!;
    why.value = ' It does not answer. ';
    why.dispatchEvent(new Event('input'));
    await press('End it by force');
    const end = write('POST', `${WORKERS}/${ENDING.id}/end`);
    expect(end.request.body).toEqual({ force: true, reason: 'It does not answer.' });
    end.flush({ ...ENDING, state: 'ENDED', leftOver: LEFT_OVER });
    await redraw();
    const said = shown('[data-ended]')!;
    expect(said).toContain('worker-2 was ended by force.');
    // In full: what it is, and where somebody can still save it.
    expect(said).toContain(`Left behind: ${LEFT_OVER}`);
    await answer('on', 'busy');
  });

  it('forgets a question whose action went away meanwhile', async () => {
    await open('on');
    await press('End worker-2 by force');
    const back = { ...ENDING, state: 'WORKING' as const };
    await refresh(WORK_QUEUES.on, { enabled: true, workers: [back] });
    expect(element().querySelector('[role=alertdialog]')).toBeNull();
    await refresh(WORK_QUEUES.on);
    expect(button('End worker-2 by force')).toBeTruthy();
    expect(element().querySelector('[role=alertdialog]')).toBeNull();
  });

  it('describes the question, takes the focus to it, and back with Escape', async () => {
    await open('on');
    document.body.append(element());
    await press('Decommission worker-1');
    const question = element().querySelector<HTMLElement>('[role=alertdialog]')!;
    expect(document.activeElement).toBe(question);
    const described = document.getElementById(question.getAttribute('aria-describedby')!);
    expect(textOf(described)).toContain('pushes its work');
    expect(textOf(described)).toContain('shop-41');
    question
      .querySelector('input')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await redraw();
    expect(element().querySelector('[role=alertdialog]')).toBeNull();
    expect(document.activeElement).toBe(button('Decommission worker-1'));
    await press('Decommission worker-1');
    await press('Decommission it');
    write('POST', `${WORKERS}/${BUSY.id}/end`).flush({ ...BUSY, state: 'ENDING' });
    await redraw();
    expect(document.activeElement).toBe(element().querySelector('[data-ended]'));
    await answer('on', 'several');
  });

  it.each([
    [404, 'This worker is gone already.'],
    [503, 'No answer, so it is not known whether the worker ends. You can send it again.'],
  ])('says why a worker was not ended (%i)', async (status, text) => {
    await open('on');
    await press('Decommission worker-1');
    await press('Decommission it');
    await refuse(write('POST', `${WORKERS}/${BUSY.id}/end`), status);
    expect(alerts()).toEqual([text]);
  });

  it('shows no empty text and no old data while it loads or cannot read', async () => {
    await start();
    expect(shown('ui-spinner [aria-label=Loading]')).toBe('');
    expect(shown('[data-queue-off]')).toBeUndefined();
    expect(
      [...element().querySelectorAll('p')].find((p) => textOf(p) === 'There is no worker.')
        ?.className,
    ).toContain('invisible');
    await refuse(http.expectOne(QUEUE), 500);
    await refuse(http.expectOne(WORKERS), 503, { message: 'qits-workspaces does not answer.' });
    expect(alerts().map((each) => each.replace(/ Retry$/, ''))).toEqual([
      'The queue could not be read.',
      'The workers could not be read: qits-workspaces does not answer.',
    ]);
    await press('Retry');
    await answer('on', 'several');
    expect(alerts()).toEqual([]);
    expect(entry('worker-1')).toBeTruthy();
  });

  it('keeps what it showed when a later read fails, and says that it is from before', async () => {
    await open('on');
    polls.forEach((run) => run());
    await redraw();
    await refuse(http.expectOne(QUEUE), 500);
    await refuse(http.expectOne(WORKERS), 503);
    expect(alerts()).toHaveLength(2);
    expect(alerts()[1]).toContain('What you see is from before.');
    // The shell's note of failed reads would say it a second time.
    expect(TestBed.inject(QitsStaleReads).all()).toEqual([]);
    expect(listed('In work')).toHaveLength(1);
    expect(entry('worker-1')).toBeTruthy();
  });

  it('says that the queue has not looked yet, and that lists of long ago are old', async () => {
    await open('noPass');
    expect(shown('[data-no-pass]')).toContain('has not looked at the tickets yet');
    polls.forEach((run) => run());
    await redraw();
    await answer('on', 'several');
    expect(shown('[data-passed]')).toBe('As of 2026-12-27 18:30 UTC.');
    expect(shown('[data-old]')).toBeUndefined();
    vi.setSystemTime(WORKERS_NOW.getTime() + 6 * 60_000);
    polls.forEach((run) => run());
    await redraw();
    await answer('on', 'several');
    expect(shown('[data-old]')).toContain('These lists are old');
  });

  it('reads again after an event about a worker or an item', async () => {
    await open('on');
    vi.useRealTimers();
    vi.useFakeTimers();
    events.next({ id: '1', name: 'AgentRemoved', payload: '{}' });
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
    vi.useRealTimers();
    await redraw();
    await answer('on', 'busy');
    expect(element().querySelectorAll('[data-worker]')).toHaveLength(1);
  });

  it('reads again when the live stream names an agent, or is back, and after an item’s event (qits-5603)', async () => {
    const LIVE = '/workspaces/api/live';
    const streams = new FakeLiveStreams();
    TestBed.resetTestingModule();
    configure(streams.provider, provideTestPlatformOrigins());
    await start();
    http.expectNone({ url: QUEUE, method: 'GET' });
    streams.open(LIVE)[0].tell({ kind: 'ready' });
    await redraw();
    await answer('on', 'several');
    streams.open(LIVE)[0].tell({ kind: 'agents', ids: ['an-agent'] });
    await redraw();
    await answer('on', 'busy');
    expect(element().querySelectorAll('[data-worker]')).toHaveLength(1);
    streams.reconnect(LIVE);
    await redraw();
    await answer('on', 'several');

    const after = async (name: string) => {
      vi.useFakeTimers();
      events.next({ id: name, name, payload: '{}' });
      vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
      vi.useRealTimers();
      await redraw();
    };
    await after('AgentActivityChanged');
    http.expectNone({ url: QUEUE, method: 'GET' });
    await after('EntityAssigned');
    await answer('on', 'several');

    streams.left(() => fixture.destroy());
    expect(streams.open(LIVE)).toHaveLength(0);
  });

  it('reads nothing on the server', async () => {
    TestBed.resetTestingModule();
    configure({ provide: PLATFORM_ID, useValue: 'server' });
    await start();
    expect(shown('ui-spinner [aria-label=Loading]')).toBe('');
  });

  it('switches a worker’s harness with target selector, sign-in/quota status, and moving tickets (qits-5993)', async () => {
    await open('held', 'busy');
    const row = entry('worker-1');
    await press('Switch harness of worker-1', row);

    const dialog = row.querySelector('[role=alertdialog][data-asking=transition]')!;
    expect(textOf(dialog)).toContain('Switch worker-1 to another harness?');
    expect(textOf(dialog)).toContain('These tickets move to the replacement worker:');
    expect(textOf(dialog)).toContain('shop-41');
    expect(textOf(dialog)).toContain('shop-44');

    // Target harnesses exclude worker-1's current harness (CLAUDE) and show sign-in / quota notes.
    const radios = [...dialog.querySelectorAll<HTMLInputElement>('input[type=radio]')];
    expect(radios.map((r) => r.value)).not.toContain('CLAUDE');
    expect(textOf(dialog.querySelector('[data-harness-status=AGY]'))).toContain('not signed in');
    expect(textOf(dialog.querySelector('[data-harness-status=AGY]'))).toContain(
      'held back (62% 5-hour)',
    );

    // Choose Antigravity and enter a reason.
    const agyRadio = radios.find((r) => r.value === 'AGY')!;
    agyRadio.click();
    await redraw();
    const reasonInput = dialog.querySelector<HTMLInputElement>('input[type=text]')!;
    reasonInput.value = 'Weekly quota nearly full';
    reasonInput.dispatchEvent(new Event('input'));
    await redraw();

    await press('Switch harness', dialog);
    const req = http.expectOne({
      url: `/projects/api/workers/${BUSY.id}/transition`,
      method: 'POST',
    });
    expect(req.request.body).toEqual({ harness: 'AGY', reason: 'Weekly quota nearly full' });
    req.flush({
      ...BUSY,
      state: 'ENDING',
      transitionTarget: 'AGY',
      transitionStatus: 'ENDING',
    });
    await redraw();
    await answer('held', 'transitioning');

    expect(shown('[data-transitioned]')).toContain('worker-1 is switching to Antigravity');
    expect(shown('[data-transitioned]')).toContain('shop-41');
    const updatedRow = entry('worker-1');
    expect(textOf(updatedRow)).toContain('switching harness');
    expect(shown('[data-transition]', updatedRow)).toContain(
      'Switching to Antigravity — handing over its work before starting the replacement.',
    );
    expect(button('Switch harness of worker-1', updatedRow)).toBeUndefined();
  });

  it('shows SPAWNING transition status on a worker whose replacement is starting (qits-5993)', async () => {
    await open('on', 'spawning');
    const row = entry('worker-1');
    expect(textOf(row)).toContain('switching harness');
    expect(shown('[data-transition]', row)).toContain(
      'Switching to Antigravity — starting the replacement worker and moving its open tickets.',
    );
  });

  it('renders worker headings with <app-agent-name [lazy]="true"> and zero eager agent HTTP calls (qits-6103)', async () => {
    await open('on', 'busy');
    const row = entry('worker-1');
    const trigger = row.querySelector<HTMLButtonElement>(
      'h3 app-agent-name button.app-agent-trigger',
    );
    expect(trigger?.textContent?.trim()).toBe('worker-1');
    http.expectNone(`/workspaces/api/agents/${BUSY.id}`);
  });
});
