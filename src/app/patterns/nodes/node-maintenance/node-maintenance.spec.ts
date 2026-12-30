import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { filter, Subject } from 'rxjs';
import { client as nodesClient } from '../../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../../api/nodes/client/client.gen';
import { nodesGoldenMaster } from '../../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../../testing/live-release';
import { localMinute, localTime } from '$core/nodes/node-maintenance';
import type { NodeMaintenanceAnswer } from '$core/nodes/nodes.consumes';
import { READ_FORBIDDEN } from '$core/nodes/nodes-refusals';
import { NodeMaintenance } from './node-maintenance';

const MAINTAINED = 'a node in maintenance, asked by an admin';
const WRONG = 'nodes, asked by an admin with wrong values';
const NOT_ALLOWED =
  'Only an administrator may change the maintenance of a node. Ask one to do it for you.';
const URL = '/nodes/api/nodes/laptop/maintenance';
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** The maintenance of a node (qits-5349): derived from the two recordings, as each test says. */
describe('NodeMaintenance', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<NodeMaintenance>;
  let events: Subject<QitsDomainEvent>;
  let changes: number;

  afterEach(() => http.verify());

  const element = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string) =>
    element().querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
  const redraw = async () => {
    for (let turn = 0; turn < 3; turn++) {
      await settle();
      fixture.detectChanges();
    }
  };
  const button = (label: string) =>
    [...element().querySelectorAll('button')].find((each) => each.textContent?.trim() === label);
  const press = async (label: string) => {
    const found = button(label);
    if (!found) throw new Error(`no button ${label}`);
    found.click();
    await redraw();
  };
  const field = (name: string) =>
    element().querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  const type = async (name: string, value: string) => {
    field(name).value = value;
    field(name).dispatchEvent(new Event('input'));
    await redraw();
  };
  const pick = async (selector: string) => {
    const input = element().querySelector<HTMLInputElement>(selector)!;
    input.checked = true;
    input.dispatchEvent(new Event('change'));
    await redraw();
  };

  /** In maintenance by hand and with stop: nothing runs, a workspace was stopped. */
  const held = () => nodesGoldenMaster<NodeMaintenanceAnswer>(MAINTAINED, 'getNodeMaintenance');
  /** Not in maintenance, with a recurring window; a workspace runs. */
  const ended = () => nodesGoldenMaster<NodeMaintenanceAnswer>(MAINTAINED, 'endNodeMaintenance');
  const JOB = { id: 'job', consumer: 'dev-qits-release', reference: 'step 7', memoryMb: 512 };
  /** The same without a workspace: only a job runs. */
  const withJob = (): NodeMaintenanceAnswer => ({ ...ended(), running: [JOB] });

  async function open(answer: object) {
    await start();
    await answerRead(answer);
  }
  async function start() {
    changes = 0;
    events = new Subject();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(nodesClient),
        {
          provide: QITS_DOMAIN_EVENTS,
          useValue: {
            on: (names: readonly string[]) =>
              events.pipe(filter((event) => names.includes(event.name))),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(NodeMaintenance);
    fixture.componentRef.setInput('node', 'laptop');
    fixture.componentInstance.changed.subscribe(() => changes++);
    fixture.detectChanges();
    await redraw();
  }
  async function answerRead(answer: object) {
    http.expectOne({ method: 'GET', url: URL }).flush(answer);
    await redraw();
  }

  it('shows the maintenance that holds, what it stopped, and the recurring windows', async () => {
    await open(held());
    expect(text('[data-held]')).toBe(
      `In maintenance since ${localMinute('2026-01-01T00:00:00Z')}, until ${localMinute('2026-01-01T00:00:00Z')}: kernel upgrade ` +
        'Its containers were stopped, and start again when it ends.',
    );
    expect(text('[data-stopped]')).toBe('qits-workspaces, workspace 17 (2048 MiB)');
    expect(
      [...element().querySelectorAll('[data-recurring] td')].map((cell) =>
        cell.textContent?.trim(),
      ),
    ).toEqual([
      'Sun',
      '03:00–05:00 Europe/Berlin',
      localMinute('2026-01-01T00:00:00Z'),
      'run on',
      'backups',
      'Remove',
    ]);
    expect(element().querySelector('[data-not-held]')).toBeNull();
  });

  it('says when the next one starts, and what is planned', async () => {
    const window = { ...held().window!, holds: false, until: null };
    await open({ ...ended(), window });
    expect(text('[data-not-held]')).toBe(
      `Not in maintenance. The next one starts at ${localMinute('2026-01-01T00:00:00Z')}.`,
    );
    expect(text('[data-upcoming]')).toBe(
      `Set for ${localMinute('2026-01-01T00:00:00Z')}, until somebody ends it: kernel upgrade. Its containers are stopped then.`,
    );
    await press('Cancel it');
    http.expectOne({ method: 'DELETE', url: URL }).flush(ended());
    await redraw();
    await answerRead({ ...ended(), nextStartsAt: null, schedules: [] });
    expect(text('[data-not-held]')).toBe('Not in maintenance.');
    expect(element().textContent).toContain('None.');
  });

  it('starts one that lets the containers run on, without asking', async () => {
    await open(withJob());
    await press('Start or plan maintenance…');
    expect(element().querySelector<HTMLInputElement>('input[value="keep"]')!.checked).toBe(true);
    await type('reason', 'kernel upgrade');
    await press('Start maintenance');
    const sent = http.expectOne({ method: 'PUT', url: URL });
    expect(sent.request.body).toEqual({ reason: 'kernel upgrade', containers: 'keep' });
    sent.flush(held());
    await redraw();
    await answerRead(held());
    expect(changes).toBe(1);
    expect(element().querySelector('form')).toBeNull();
    expect(text('[data-held]')).toContain('In maintenance');
  });

  it('asks with what runs there now before one that stops it', async () => {
    await open(withJob());
    await press('Start or plan maintenance…');
    await pick('input[value="stop"]');
    await press('Start maintenance');
    http.expectNone({ method: 'PUT', url: URL });
    // The list is read again, and until it is there nothing can be confirmed.
    expect(button('Start maintenance and stop containers')!.disabled).toBe(true);
    await answerRead({
      ...withJob(),
      running: [JOB, { ...JOB, id: 'other', reference: 'step 8' }],
    });
    expect(
      [...element().querySelectorAll('[data-running] li')].map((each) => each.textContent?.trim()),
    ).toEqual(['dev-qits-release, step 7 (512 MiB)', 'dev-qits-release, step 8 (512 MiB)']);
    expect(element().querySelector('[data-later]')).toBeNull();
    expect(element().querySelector('[data-pause]')).toBeNull();
    await press('Start maintenance and stop containers');
    const sent = http.expectOne({ method: 'PUT', url: URL });
    expect(sent.request.body).toEqual({ containers: 'stop' });
    sent.flush(held());
    await redraw();
    await answerRead(held());
    expect(element().querySelector('form')).toBeNull();
  });

  it('offers a stop where a workspace runs, and says that it pauses (qits-5915)', async () => {
    await open(ended());
    await press('Start or plan maintenance…');
    await pick('input[value="stop"]');
    await press('Start maintenance');
    await answerRead(ended());
    expect(element().querySelectorAll('[data-running] li')).toHaveLength(1);
    expect(text('[data-pause]')).toBe(
      'Workspaces and agents there pause until the maintenance ends, and then go on by themselves. ' +
        'Commands that run in them at that time are lost.',
    );
    expect(element().textContent).not.toContain('for good');
    await press('Start maintenance and stop containers');
    const sent = http.expectOne({ method: 'PUT', url: URL });
    expect(sent.request.body).toEqual({ containers: 'stop' });
    sent.flush(held());
    await redraw();
    await answerRead(held());
  });

  it('says it too when a workspace has arrived meanwhile', async () => {
    await open(withJob());
    await press('Start or plan maintenance…');
    await pick('input[value="stop"]');
    await press('Start maintenance');
    expect(element().querySelector('[data-pause]')).toBeNull();
    await answerRead(ended());
    expect(element().querySelector('[data-pause]')).not.toBeNull();
  });

  it('changes the one that holds from its values, without its start', async () => {
    const until = '2199-01-01T10:00:00Z';
    await open({ ...held(), window: { ...held().window!, until, containers: 'keep' } });
    await press('Change…');
    expect(field('startsAt')).toBeNull();
    expect(field('until').value).toBe(localTime(until));
    await type('until', localTime('2020-01-01T10:00:00Z'));
    expect(text('[data-problem]')).toBe('The end lies in the past.');
    expect(button('Save window')!.disabled).toBe(true);
    await type('until', '');
    await press('Save window');
    const sent = http.expectOne({ method: 'PUT', url: URL });
    expect(sent.request.body).toEqual({ reason: 'kernel upgrade', containers: 'keep' });
    sent.flush(held());
    await redraw();
    await answerRead(held());
  });

  it('saves a planned window that starts while its form is open (qits-5915)', async () => {
    const startsAt = new Date(Date.now() + 3_600_000).toISOString();
    const planned = { ...held().window!, startsAt, until: null, holds: false, containers: 'keep' };
    await open({ ...withJob(), window: planned });
    await press('Change…');
    // It is typed in, wrongly, and then the window starts: nothing about its start is left to mend.
    await type('startsAt', localTime('2020-01-01T10:00:00Z'));
    expect(text('[data-problem]')).toBe('The start lies in the past.');
    fixture.componentInstance.reload();
    await redraw();
    await answerRead({ ...withJob(), window: { ...planned, holds: true } });
    expect(field('startsAt')).toBeNull();
    expect(text('[data-problem]')).toBeUndefined();
    await press('Save window');
    const sent = http.expectOne({ method: 'PUT', url: URL });
    expect(sent.request.body).toEqual({ reason: 'kernel upgrade', containers: 'keep' });
    sent.flush(held());
    await redraw();
    await answerRead(held());
  });

  /** A recurring window that somebody ended for this time. */
  const endedOnce = () =>
    nodesGoldenMaster<NodeMaintenanceAnswer>(
      'a node whose recurring maintenance holds, asked by an admin',
      'endMaintenanceOccurrence',
    );
  /** The same window before that. */
  const recurringHolds = (): NodeMaintenanceAnswer => ({
    ...endedOnce(),
    schedules: [{ ...endedOnce().schedules[0], holds: true, endedAt: null }],
  });

  it('ends a recurring window that holds for this time only (qits-5915)', async () => {
    await open(recurringHolds());
    expect(text('[data-recurring]')).toContain('holds now');
    await press('End for this time');
    http
      .expectOne({
        method: 'DELETE',
        url: `${URL}/schedules/${endedOnce().schedules[0].id}/occurrence?startedAt=2026-01-01T00%3A00%3A00Z`,
      })
      .flush(endedOnce());
    await redraw();
    await answerRead(endedOnce());
    expect(text('[data-recurring]')).toContain(
      `ended for this time, next on ${localMinute('2026-01-01T00:00:00Z')}`,
    );
    expect(button('End for this time')).toBeUndefined();
    expect(button('Remove')).toBeDefined();
    expect(changes).toBe(1);
  });

  it('says that a recurring window ended meanwhile by itself', async () => {
    await open(recurringHolds());
    await press('End for this time');
    http
      .expectOne(({ method, url }) => method === 'DELETE' && url.includes('/occurrence'))
      .flush({ code: 'not-holding', message: '…' }, { status: 409, statusText: 'Conflict' });
    await redraw();
    await answerRead(ended());
    expect(text('[data-maintenance-refusal]')).toBe(
      'This recurring window does not hold any more.',
    );
  });

  it('ends nothing when the next occurrence has started by then, and reads again', async () => {
    await open(recurringHolds());
    await press('End for this time');
    http
      .expectOne(({ method, url }) => method === 'DELETE' && url.includes('/occurrence'))
      .flush({ code: 'other-occurrence', message: '…' }, { status: 409, statusText: 'Conflict' });
    await redraw();
    const next = { ...recurringHolds().schedules[0], startedAt: '2026-01-02T00:00:00Z' };
    await answerRead({ ...recurringHolds(), schedules: [next] });
    expect(text('[data-maintenance-refusal]')).toBe(
      'Nothing was ended: the time you saw is over, and the next one of this window has started. End that one if you want to.',
    );
    expect(changes).toBe(0);
    // Pressed again, it is the one that the page shows now.
    await press('End for this time');
    http
      .expectOne(({ urlWithParams }) =>
        urlWithParams.includes('startedAt=2026-01-02T00%3A00%3A00Z'),
      )
      .flush(endedOnce());
    await redraw();
    await answerRead(endedOnce());
    expect(text('[data-maintenance-refusal]')).toBeUndefined();
  });

  it('names no occurrence where nodes-control does not say when it started', async () => {
    const { startedAt: _, ...before } = recurringHolds().schedules[0];
    await open({ ...recurringHolds(), schedules: [before] });
    await press('End for this time');
    const sent = http.expectOne(
      ({ method, url }) => method === 'DELETE' && url.includes('/occurrence'),
    );
    expect(sent.request.urlWithParams).not.toContain('startedAt');
    sent.flush(endedOnce());
    await redraw();
    await answerRead(endedOnce());
  });

  it('does not offer it where nodes-control has no such call yet', async () => {
    const { endedAt: _, ...before } = recurringHolds().schedules[0];
    await open({ ...recurringHolds(), schedules: [before] });
    expect(text('[data-recurring]')).toContain('holds now');
    expect(button('End for this time')).toBeUndefined();
    expect(button('Remove')).toBeDefined();
  });

  it('ends the one that holds', async () => {
    await open(held());
    await press('End maintenance');
    http.expectOne({ method: 'DELETE', url: URL }).flush(ended());
    await redraw();
    await answerRead(ended());
    expect(text('[data-not-held]')).toContain('Not in maintenance.');
    expect(changes).toBe(1);
  });

  it('adds a recurring window that stops, after it said what that means later', async () => {
    await open(withJob());
    await press('Add a recurring window…');
    expect(button('Add window')!.disabled).toBe(true);
    await pick('input[name="day-SUNDAY"]');
    await pick('input[name="day-SATURDAY"]');
    await type('start', '22:00');
    await type('end', '06:00');
    await type('zone', 'Europe/Berlin');
    await pick('input[value="stop"]');
    await press('Add window');
    await answerRead(withJob());
    expect(text('[data-later]')).toBe('It stops whatever runs there when it starts.');
    expect(text('[data-pause]')).toContain('Commands that run in them at that time are lost.');
    await press('Add window and stop containers');
    const sent = http.expectOne({ method: 'POST', url: `${URL}/schedules` });
    expect(sent.request.body).toEqual({
      days: ['SATURDAY', 'SUNDAY'],
      start: '22:00',
      end: '06:00',
      zone: 'Europe/Berlin',
      containers: 'stop',
    });
    sent.flush({}, { status: 201, statusText: 'Created' });
    await redraw();
    await answerRead(withJob());
    expect(element().querySelector('form')).toBeNull();
  });

  it('removes a recurring window', async () => {
    await open(ended());
    await press('Remove');
    http
      .expectOne({ method: 'DELETE', url: `${URL}/schedules/${ended().schedules[0].id}` })
      .flush(null, { status: 204, statusText: 'No Content' });
    await redraw();
    await answerRead({ ...ended(), schedules: [] });
    expect(element().querySelector('[data-recurring]')).toBeNull();
  });

  it('says who may do a refused write, and keeps what was typed', async () => {
    const forbidden = [null, { status: 403, statusText: 'Forbidden' }] as const;
    await open(withJob());
    await press('Remove');
    http
      .expectOne({ method: 'DELETE', url: `${URL}/schedules/${ended().schedules[0].id}` })
      .flush(...forbidden);
    await redraw();
    await answerRead(withJob());
    expect(text('[data-maintenance-refusal]')).toBe(NOT_ALLOWED);
    expect(changes).toBe(0);
    await press('Start or plan maintenance…');
    await type('reason', 'kernel upgrade');
    await press('Start maintenance');
    http.expectOne({ method: 'PUT', url: URL }).flush(...forbidden);
    await redraw();
    await answerRead(withJob());
    expect(text('[data-refusal]')).toBe(NOT_ALLOWED);
    expect(field('reason').value).toBe('kernel upgrade');
  });

  it("says the service's reason for a value it does not take", async () => {
    await open(withJob());
    await press('Add a recurring window…');
    await type('start', '22:00');
    await type('end', '06:00');
    await type('zone', 'Mars/Olympus');
    await press('Add window');
    http
      .expectOne({ method: 'POST', url: `${URL}/schedules` })
      .flush(nodesGoldenMaster<object>(WRONG, 'addMaintenanceSchedule'), {
        status: 400,
        statusText: 'Bad Request',
      });
    await redraw();
    await answerRead(withJob());
    expect(text('[data-refusal]')).toBe(
      'zone is the name of a time zone, such as Europe/Berlin, and not "Mars/Olympus"',
    );
  });

  it('reads again when a window starts or ends by the clock', async () => {
    await open(ended());
    events.next({ name: 'NodesChanged' } as QitsDomainEvent);
    await vi.waitFor(async () => {
      await redraw();
      await answerRead(held());
    }, 4000);
    expect(text('[data-held]')).toContain('kernel upgrade');
  });

  it('says which roles may read it', async () => {
    await start();
    http
      .expectOne({ method: 'GET', url: URL })
      .flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    expect(text('[role="alert"]')).toBe(READ_FORBIDDEN);
  });

  it("reads again when nodes-control's live stream names a node (nodes-104)", async () => {
    const streams = new FakeLiveStreams();
    streams.readyAtOnce = true;
    TestBed.configureTestingModule({ providers: [streams.provider] });
    await open(ended());
    http.expectNone(() => true);
    streams.open('of=nodes')[0].tell({ kind: 'nodes', ids: ['a-node'] });
    await redraw();
    await answerRead(held());
    expect(text('[data-held]')).toContain('kernel upgrade');
  });
});
