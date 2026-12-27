import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { QITS_DOMAIN_EVENTS, REFRESH_DEBOUNCE_MS } from '@qits/angular';
import { filter, Subject } from 'rxjs';
import { client as orchestratorClient } from '../../../../api/orchestrator/client.gen';
import { provideHeyApiClient } from '../../../../api/orchestrator/client/client.gen';
import {
  isRecorded,
  orchestratorGoldenMaster,
  orchestratorGoldenMasters,
} from '../../../../../testing/golden-masters';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { PROCESS_RUN_POLL_MS } from '$core/orchestrator/process-events';
import type { ProcessRun } from '$core/orchestrator/processes.consumes';
import { OrchestratorProcessPage } from './orchestrator-process.page';

/**
 * The process page (qits-2359), its reads answered with qits-orchestrator's recordings: "the gc
 * process", "a finished gc dry run" (one dry run, 21 steps) and "no active gc run" (a start's 202).
 * What the browser spec cannot show is here: the request Run now sends (no recording holds a real
 * start, so the pact binds the dry run's), that the run is always read without bodies, and what
 * the page reads again after qits-orchestrator's run events (qits-2472), driven through a fake
 * `DomainEvents`; how it follows a running run's steps by a clock (qits-5566); and that a process without a dry run (qits-2490,
 * "the scan process", "a finished scan run", "no active scan run") is never offered one, nor before
 * the process is read. The whole spec skips itself while the pinned `@qits/orchestrator-golden-masters` lacks the
 * recordings (they come with qits-orchestrator's release carrying qits-2359).
 */
const PROCESS = 'the gc process';
const FINISHED = 'a finished gc dry run';
const IDLE = 'no active gc run';
const SCAN = 'the scan process';
const SCAN_FINISHED = 'a finished scan run';
const SCAN_IDLE = 'no active scan run';
const SCAN_RUNS = '/orchestrator/api/processes/scan/runs';
const RUN_ID = '00000000-0000-4000-8000-000000000001';
const PROCESSES = '/orchestrator/api/processes';
const RUNS = '/orchestrator/api/processes/gc/runs';
/** The shown run's read, without bodies. */
const RUN = `/orchestrator/api/runs/${RUN_ID}?bodies=false`;
/** The step "a finished gc dry run" records whole. */
const STEP_ID = 'artifacts.plan';
const STEP = `/orchestrator/api/runs/${RUN_ID}/steps/${STEP_ID}`;

const RECORDED =
  isRecorded(PROCESS, 'listProcesses', orchestratorGoldenMasters) &&
  isRecorded(FINISHED, 'getProcessRun', orchestratorGoldenMasters) &&
  isRecorded(IDLE, 'startProcessRun', orchestratorGoldenMasters) &&
  isRecorded(SCAN_IDLE, 'startProcessRun', orchestratorGoldenMasters);

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe.skipIf(!RECORDED)('OrchestratorProcessPage', () => {
  let http: HttpTestingController;
  let events: Subject<DomainEvent>;
  /** The names the page's resources asked the stream for. */
  let asked: string[];

  beforeEach(() => {
    events = new Subject<DomainEvent>();
    asked = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'orchestrator/processes/:kind', component: OrchestratorProcessPage },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(orchestratorClient),
        // The resources' `refreshOn` follows the app's one stream, faked here.
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
        {
          provide: DomainEvents,
          useValue: {
            on: (names: readonly string[]) => {
              asked.push(...names);
              return events.pipe(filter((event) => names.includes(event.name ?? '')));
            },
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function answered(harness: RouterTestingHarness) {
    for (let i = 0; i < 3; i++) {
      await settle();
      TestBed.tick();
      harness.fixture.detectChanges();
    }
  }

  /** The page with the process, the runs and the newest run answered from `state`. */
  async function render(state = FINISHED, url = '/orchestrator/processes/gc') {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    await answered(harness);
    http.expectOne(PROCESSES).flush(orchestratorGoldenMaster(PROCESS, 'listProcesses'));
    http.expectOne(RUNS).flush(orchestratorGoldenMaster(state, 'listProcessRuns'));
    await answered(harness);
    http.expectOne(RUN).flush(orchestratorGoldenMaster(state, 'getProcessRun'));
    await answered(harness);
    return { harness, element: harness.routeNativeElement as HTMLElement };
  }

  /** A qits-orchestrator run event as qits-events delivers it: its payload a JSON string. */
  const event = (name: string, payload: object): DomainEvent => ({
    name,
    payload: JSON.stringify(payload),
  });
  const runChanged = (kind: string, runId = RUN_ID) =>
    event('ProcessRunChanged', { kind, runId, status: 'SUCCEEDED', dryRun: true });

  /** Sends `sent` and lets the resources' debounce pass. */
  async function receive(harness: RouterTestingHarness, ...sent: DomainEvent[]) {
    vi.useFakeTimers();
    try {
      for (const one of sent) events.next(one);
      vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
    } finally {
      vi.useRealTimers();
    }
    await answered(harness);
  }

  const reads = (url: string) =>
    http.match((request) => request.method === 'GET' && request.urlWithParams === url);

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const press = async (harness: RouterTestingHarness, label: string) => {
    const element = harness.routeNativeElement as HTMLElement;
    const button = [...element.querySelectorAll('button')].find((b) => text(b) === label);
    if (!button) throw new Error(`no button ${label}`);
    button.click();
    await answered(harness);
  };

  it('reads the shown run without any step’s bodies', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/orchestrator/processes/gc');
    await answered(harness);
    http.expectOne(PROCESSES).flush(orchestratorGoldenMaster(PROCESS, 'listProcesses'));
    // No `limit`: the door's default, the latest 20.
    http.expectOne(RUNS).flush(orchestratorGoldenMaster(FINISHED, 'listProcessRuns'));
    await answered(harness);
    // The client writes the query into the URL: the run is read with `bodies=false`, always.
    http.expectOne(RUN).flush(orchestratorGoldenMaster(FINISHED, 'getProcessRun'));
    await answered(harness);
  });

  it('reads the runs again after a run of this process opens or closes, never another process’s', async () => {
    const { harness } = await render();
    await receive(harness, runChanged('other', 'other-run'), runChanged('other', 'another-run'));
    expect(reads(RUNS)).toHaveLength(0);
    expect(reads(RUN)).toHaveLength(0);

    // A run started elsewhere (gc's deploy trigger, another operator) names this process.
    await receive(harness, runChanged('gc', 'another-run'));
    const listed = reads(RUNS);
    expect(listed).toHaveLength(1);
    listed[0].flush(orchestratorGoldenMaster(FINISHED, 'listProcessRuns'));
    await answered(harness);
    // Not the shown run: it is not read again.
    expect(reads(RUN)).toHaveLength(0);
  });

  it('reads the shown run again after an event of the run itself', async () => {
    const { harness } = await render();
    await receive(harness, runChanged('gc'));
    reads(RUNS).forEach((read) =>
      read.flush(orchestratorGoldenMaster(FINISHED, 'listProcessRuns')),
    );
    const run = reads(RUN);
    expect(run).toHaveLength(1);
    run[0].flush(orchestratorGoldenMaster(FINISHED, 'getProcessRun'));
    await answered(harness);
  });

  it('asks for no event of a step (qits-5566)', async () => {
    const { harness } = await render(FINISHED, `/orchestrator/processes/gc?step=${STEP_ID}`);
    http.expectOne(STEP).flush(orchestratorGoldenMaster(FINISHED, 'getProcessRunStep'));
    await answered(harness);
    expect(asked).toContain('ProcessRunChanged');
    expect(asked).not.toContain('ProcessRunStepChanged');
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

    /** Lets `ms` pass on the poll's clock. */
    async function pass(harness: RouterTestingHarness, ms: number) {
      vi.advanceTimersByTime(ms);
      await answered(harness);
    }
    async function show(harness: RouterTestingHarness, state: DocumentVisibilityState) {
      visibility = state;
      document.dispatchEvent(new Event('visibilitychange'));
      await answered(harness);
    }
    /** The recorded finished run, made one that runs: `STEP_ID` runs, or ended as recorded. */
    const run = (stepStatus?: string) => {
      const recorded = orchestratorGoldenMaster<ProcessRun>(FINISHED, 'getProcessRun');
      return {
        ...recorded,
        status: 'RUNNING',
        steps: recorded.steps?.map((step) =>
          step.id === STEP_ID && stepStatus ? { ...step, status: stepStatus } : step,
        ),
      };
    };
    /** The page on a running run. */
    async function running(url = '/orchestrator/processes/gc', stepStatus?: string) {
      const harness = await RouterTestingHarness.create();
      await harness.navigateByUrl(url);
      await answered(harness);
      http.expectOne(PROCESSES).flush(orchestratorGoldenMaster(PROCESS, 'listProcesses'));
      http.expectOne(RUNS).flush(orchestratorGoldenMaster(FINISHED, 'listProcessRuns'));
      await answered(harness);
      http.expectOne(RUN).flush(run(stepStatus));
      await answered(harness);
      return harness;
    }

    it('reads a running run again every 5 s until it is over, and nothing else', async () => {
      const harness = await running();
      await pass(harness, PROCESS_RUN_POLL_MS - 1);
      expect(reads(RUN)).toHaveLength(0);
      await pass(harness, 1);
      http.expectOne(RUN).flush(run());
      await answered(harness);
      await pass(harness, PROCESS_RUN_POLL_MS);
      http.expectOne(RUN).flush(orchestratorGoldenMaster(FINISHED, 'getProcessRun'));
      await answered(harness);
      // Over: never again.
      await pass(harness, 10 * PROCESS_RUN_POLL_MS);
      expect(reads(RUN)).toHaveLength(0);
      expect(reads(RUNS)).toHaveLength(0);
    });

    it('never reads a finished run again', async () => {
      const { harness } = await render();
      await pass(harness, 10 * PROCESS_RUN_POLL_MS);
      expect(reads(RUN)).toHaveLength(0);
    });

    it('waits for a slow answer instead of asking again', async () => {
      const harness = await running();
      await pass(harness, PROCESS_RUN_POLL_MS);
      const slow = http.expectOne(RUN);
      await pass(harness, 3 * PROCESS_RUN_POLL_MS);
      expect(reads(RUN)).toHaveLength(0);
      slow.flush(run());
      await answered(harness);
      await pass(harness, PROCESS_RUN_POLL_MS);
      http.expectOne(RUN).flush(run());
      await answered(harness);
    });

    it('reads nothing while the tab is hidden, and at once when it is shown again', async () => {
      const harness = await running();
      await show(harness, 'hidden');
      await pass(harness, 10 * PROCESS_RUN_POLL_MS);
      expect(reads(RUN)).toHaveLength(0);
      await show(harness, 'visible');
      http.expectOne(RUN).flush(run());
      await answered(harness);
    });

    it('reads the open step again once the run says it moved on', async () => {
      const harness = await running(`/orchestrator/processes/gc?step=${STEP_ID}`, 'RUNNING');
      const step = () => orchestratorGoldenMaster(FINISHED, 'getProcessRunStep');
      const first = http.expectOne(STEP);
      // The step ends while its first read is still open: it is read again after it.
      await pass(harness, PROCESS_RUN_POLL_MS);
      http.expectOne(RUN).flush(run());
      await answered(harness);
      expect(reads(STEP)).toHaveLength(0);
      first.flush(step());
      await answered(harness);
      http.expectOne(STEP).flush(step());
      await answered(harness);
      // Nothing moved: the run is read, the step is not.
      await pass(harness, PROCESS_RUN_POLL_MS);
      http.expectOne(RUN).flush(run());
      await answered(harness);
      expect(reads(STEP)).toHaveLength(0);
    });
  });

  it('Run now asks first and sends a real run only on the second press', async () => {
    const { harness, element } = await render();
    await press(harness, 'Run now');
    // Asked, nothing sent.
    http.expectNone(RUNS);
    expect(text(element.querySelector('[data-confirm] [role="alert"]'))).toBe(
      'Run garbage collection now? This is the real run, not a dry run.',
    );
    await press(harness, 'Confirm: run now');
    const start = http.expectOne((request) => request.url === RUNS && request.method === 'POST');
    expect(start.request.body).toEqual({ dryRun: false });
    // Derived: the recorded start's 202 (made by a dry run; a real start answers the same shape).
    start.flush(orchestratorGoldenMaster(IDLE, 'startProcessRun'), {
      status: 202,
      statusText: 'Accepted',
    });
    await answered(harness);
    expect(TestBed.inject(Router).url).toBe(`/orchestrator/processes/gc?run=${RUN_ID}`);
    // The list is read again, so the new run is in it.
    http
      .expectOne((request) => request.url === RUNS && request.method === 'GET')
      .flush(orchestratorGoldenMaster(FINISHED, 'listProcessRuns'));
    await answered(harness);
    expect(element.querySelector('[data-confirm]')).toBeNull();
  });

  it('Not now takes the question back without sending anything', async () => {
    const { harness, element } = await render();
    await press(harness, 'Run now');
    await press(harness, 'Not now');
    http.expectNone(RUNS);
    expect(element.querySelector('[data-confirm]')).toBeNull();
  });

  it('Dry run sends a dry run at once', async () => {
    const { harness } = await render();
    await press(harness, 'Dry run');
    const start = http.expectOne((request) => request.url === RUNS && request.method === 'POST');
    expect(start.request.body).toEqual({ dryRun: true });
    start.flush(orchestratorGoldenMaster(IDLE, 'startProcessRun'), {
      status: 202,
      statusText: 'Accepted',
    });
    await answered(harness);
    http
      .expectOne((request) => request.url === RUNS && request.method === 'GET')
      .flush(orchestratorGoldenMaster(FINISHED, 'listProcessRuns'));
    await answered(harness);
  });

  it('says a failed start is not known to have run, and offers Refresh', async () => {
    const { harness, element } = await render();
    await press(harness, 'Dry run');
    http
      .expectOne((request) => request.url === RUNS && request.method === 'POST')
      .flush(null, { status: 502, statusText: 'Bad Gateway' });
    await answered(harness);
    expect(text(element.querySelector('[data-start-note]'))).toBe(
      'No answer came back (502), so whether a run started is not known. Refresh shows the runs as they are now.',
    );
    http
      .expectOne((request) => request.url === RUNS && request.method === 'GET')
      .flush(orchestratorGoldenMaster(FINISHED, 'listProcessRuns'));
    await answered(harness);
  });

  it('says a start needs an admin role on a 403', async () => {
    const { harness, element } = await render();
    await press(harness, 'Dry run');
    http
      .expectOne((request) => request.url === RUNS && request.method === 'POST')
      .flush(null, { status: 403, statusText: 'Forbidden' });
    await answered(harness);
    expect(text(element.querySelector('[data-start-note]'))).toBe(
      'Starting a run needs an admin role.',
    );
    http
      .expectOne((request) => request.url === RUNS && request.method === 'GET')
      .flush(orchestratorGoldenMaster(FINISHED, 'listProcessRuns'));
    await answered(harness);
  });

  /** The page's action buttons, by label. */
  const buttons = (element: HTMLElement) =>
    [...element.querySelectorAll('button')].map((button) => text(button));

  it('offers no Dry run before the process is read', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/orchestrator/processes/gc');
    await answered(harness);
    const element = harness.routeNativeElement as HTMLElement;
    expect(buttons(element)).toContain('Run now');
    expect(buttons(element)).not.toContain('Dry run');
    http.expectOne(PROCESSES).flush(orchestratorGoldenMaster(PROCESS, 'listProcesses'));
    await answered(harness);
    expect(buttons(element)).toContain('Dry run');
    http.expectOne(RUNS).flush(orchestratorGoldenMaster(FINISHED, 'listProcessRuns'));
    await answered(harness);
    http.expectOne(RUN).flush(orchestratorGoldenMaster(FINISHED, 'getProcessRun'));
    await answered(harness);
  });

  it('offers a process without a dry run none, and asks in its words before its real run', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/orchestrator/processes/scan');
    await answered(harness);
    http.expectOne(PROCESSES).flush(orchestratorGoldenMaster(SCAN, 'listProcesses'));
    http.expectOne(SCAN_RUNS).flush(orchestratorGoldenMaster(SCAN_FINISHED, 'listProcessRuns'));
    await answered(harness);
    http.expectOne(RUN).flush(orchestratorGoldenMaster(SCAN_FINISHED, 'getProcessRun'));
    await answered(harness);
    const element = harness.routeNativeElement as HTMLElement;
    expect(text(element.querySelector('h1'))).toBe('Manifest scan');
    expect(buttons(element)).toEqual(expect.arrayContaining(['Run now', 'Refresh']));
    expect(buttons(element)).not.toContain('Dry run');
    await press(harness, 'Run now');
    expect(text(element.querySelector('[data-confirm] [role="alert"]'))).toBe(
      'Run manifest scan now? It has no dry run: it does the real work at once.',
    );
    await press(harness, 'Confirm: run now');
    const start = http.expectOne(
      (request) => request.url === SCAN_RUNS && request.method === 'POST',
    );
    expect(start.request.body).toEqual({ dryRun: false });
    start.flush(orchestratorGoldenMaster(SCAN_IDLE, 'startProcessRun'), {
      status: 202,
      statusText: 'Accepted',
    });
    await answered(harness);
    expect(TestBed.inject(Router).url).toBe(`/orchestrator/processes/scan?run=${RUN_ID}`);
    http
      .expectOne((request) => request.url === SCAN_RUNS && request.method === 'GET')
      .flush(orchestratorGoldenMaster(SCAN_FINISHED, 'listProcessRuns'));
    await answered(harness);
  });
});
