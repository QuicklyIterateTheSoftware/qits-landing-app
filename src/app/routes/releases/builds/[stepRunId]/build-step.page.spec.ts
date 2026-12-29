import { releaseUrl } from '../../../../../../../testing/release-url';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { client as projectsClient } from '../../../../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../../../../api/projects/client/client.gen';
import { client as releaseClient } from '../../../../../../api/release/client.gen';
import {
  DomainEvents,
  EVENT_SOURCE,
  REOPEN_DEBOUNCE_MS,
  type EventSourceLike,
} from '$core/events/domain-events';
import { FOLLOW_BREATHER_MS, FOLLOW_WAIT_SECONDS } from '$core/events/follow';
import { REFRESH_DEBOUNCE_MS } from '$core/events/refresh-on';
import { STEP_TESTS_POLL_MS } from '$core/release/live-step-tests';
import type {
  ReleaseStep,
  ReleaseStepLogPage,
  RerunReleaseStepAnswer,
} from '$core/release/release-steps.consumes';
import { goldenMaster, releaseGoldenMasters } from '../../../../../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../../../../../testing/live-release';
import { BuildStepPage } from './build-step.page';

/** Runs the effects a read starts on, then the generated client's few awaits. */
const settle = () => {
  TestBed.tick();
  return new Promise((resolve) => setTimeout(resolve));
};

/** Step 322, next to run, waiting for memory; its cancel. */
const STEPS = 'a project with steps running, next and waiting';
/** Step 104, failed out of memory: its stored log, a refused cancel, its rerun. */
const FAILED = 'a mirrored release request whose build failed';
/** No step 1. */
const MISSING = 'no release request with the given id';

const next = releaseGoldenMasters.body<{ step: ReleaseStep }>(STEPS, 'getProjectReleaseStep');
const cancelled = releaseGoldenMasters.body<{ step: ReleaseStep }>(
  STEPS,
  'cancelReleaseRequestStep',
);
const rerun = releaseGoldenMasters.body<RerunReleaseStepAnswer>(FAILED, 'rerunReleaseRequestStep');
const storedLog = releaseGoldenMasters.body<ReleaseStepLogPage>(FAILED, 'getReleaseRequestStepLog');
const refusedCancel = releaseGoldenMasters.body<{ message: string }>(
  FAILED,
  'cancelReleaseRequestStep',
);
/** The step that failed, as its rerun answers it (no read of it alone is recorded). */
const failed = { step: rerun.step as ReleaseStep };

/** A stand-in for the browser's `EventSource`, so a spec can push frames. */
class FakeSource implements EventSourceLike {
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readyState = 1;
  constructor(readonly url: string) {}
  close(): void {
    this.readyState = 2;
  }
  push(name: string, payload: object): void {
    this.onmessage?.(
      new MessageEvent('message', {
        data: JSON.stringify({ name, payload: JSON.stringify(payload) }),
      }),
    );
  }
}

describe('BuildStepPage', () => {
  let http: HttpTestingController;
  let sources: FakeSource[];
  let streams: FakeLiveStreams;
  const projects = goldenMaster('a project exists', 'listProjects');
  const project = projects.entries[0].project;

  beforeEach(() => {
    sources = [];
    streams = new FakeLiveStreams();
    streams.exist = false;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'projects/:slug/releases/builds/:stepRunId', component: BuildStepPage },
          { path: 'projects/:slug/releases/builds', children: [] },
          { path: 'projects/:slug/releases/requests/:requestId', children: [] },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(releaseClient),
        streams.provider,
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
        {
          provide: EVENT_SOURCE,
          useValue: (url: string) => {
            const source = new FakeSource(url);
            sources.push(source);
            return source;
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.useRealTimers();
    // A live step's log is followed: the read it waits on is left unanswered.
    http.match((request) => request.url.split('?')[0].endsWith('/log'));
    http.verify();
  });

  /** The page of step `id`, its project answered; the step's read is left to the spec. */
  async function render(id: number) {
    const harness = await RouterTestingHarness.create();
    const navigated = harness.navigateByUrl(`/projects/${project.slug}/releases/builds/${id}`);
    await settle();
    http.expectOne('/projects/api/projects').flush(projects);
    await navigated;
    const answered = async () => {
      for (let round = 0; round < 3; round++) {
        await settle();
        harness.fixture.detectChanges();
      }
    };
    await answered();
    return { harness, element: harness.routeNativeElement as HTMLElement, answered };
  }

  const read = (id: number) => http.expectOne(`/release/api/projects/${project.slug}/steps/${id}`);
  /** The step's request, as its doors are addressed. */
  const requestOf = (step: ReleaseStep) => ({
    qualifiedId: step.requestQualifiedId,
    projectSlug: step.projectSlug,
  });
  const logOf = (step: ReleaseStep) =>
    http.expectOne(
      (request) =>
        request.url.split('?')[0] ===
        releaseUrl(requestOf(step), `/steps/${step.id}/log`).split('?')[0],
    );
  /** An event of step 322 in `state`, and the page's read of the step again, answered with `step`. */
  async function stepEvent(state: string, step: { step: ReleaseStep }) {
    await new Promise((resolve) => setTimeout(resolve, REOPEN_DEBOUNCE_MS + 50));
    const source = sources.filter((s) => s.readyState !== 2).at(-1)!;
    vi.useFakeTimers();
    source.push('ReleaseRequestStepChanged', {
      projectId: project.slug,
      releaseRequestQualifiedId: next.step.requestQualifiedId,
      stepRunId: 322,
      state,
    });
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
    vi.useRealTimers();
    await settle();
    read(322).flush(step);
  }
  /** The query of a log read: its after and its wait. */
  const query = (read: { request: { urlWithParams: string } }) => {
    const params = new URL(read.request.urlWithParams, 'http://app').searchParams;
    return { after: params.get('after'), wait: params.get('wait') };
  };
  /** A page of a step's log. */
  const lease = (text: string, next = '', truncated = false) => ({
    stepRunId: 322,
    text,
    truncated,
    next,
    source: 'LEASE',
    cut: false,
  });
  const button = (element: HTMLElement, label: string) =>
    Array.from(element.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);

  it('shows a step next to run: its place, why it waits, its facts, and its log', async () => {
    const { element, answered } = await render(322);
    read(322).flush(next);
    await answered();
    expect(element.querySelector('h2')?.textContent?.trim()).toBe('build · npm test');
    expect(element.querySelector('[data-place]')?.textContent?.trim()).toBe('next #1');
    expect(element.querySelector('[data-reason]')?.textContent?.trim()).toBe(
      `Waiting: target ${next.step.targetName} has 4000 of 10000 MB free`,
    );
    expect(element.querySelector('[data-memory]')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'asks 6000 MB · holds 0 MB',
    );
    // A live step's log is read from its container.
    logOf(next.step).flush({
      stepRunId: 322,
      text: '',
      truncated: false,
      next: '',
      source: 'LEASE',
    });
    await answered();
    expect(element.querySelector('[data-log-empty]')?.textContent?.trim()).toBe('No lines yet.');
    expect(button(element, 'Cancel')).toBeTruthy();
    expect(button(element, 'Rerun')).toBeUndefined();
  });

  it('says why a step was skipped', async () => {
    const { element, answered } = await render(322);
    // Derived from the recording: the step skipped, as qits-release answers a kept one.
    const detail = 'Kept: prepared at fold aaaaaaaaaaaa in job 1 of this pipeline.';
    const step = { ...next.step, state: 'SKIPPED', queue: null, detail } as unknown as ReleaseStep;
    read(322).flush({ step });
    await answered();
    expect(element.querySelector('[data-ended]')?.textContent?.trim()).toBe(detail);
    logOf(step).flush({ ...storedLog, stepRunId: 322, text: '', next: '' });
    await answered();
  });

  it('follows a live step: asks again from the last page’s next, held by wait, and adds the lines', async () => {
    const { element, answered } = await render(322);
    read(322).flush(next);
    await answered();
    const first = logOf(next.step);
    expect(query(first)).toEqual({ after: null, wait: null });
    first.flush(lease('2026-01-01T10:00:00Z > npm test\n', 'cursor-1'));
    await answered();
    expect(element.querySelector('[data-log-following]')?.textContent?.trim()).toBe(
      'Following the output…',
    );
    // Nothing more is there: it asks again from where the page ended, and the service holds it.
    const held = logOf(next.step);
    expect(query(held)).toEqual({ after: 'cursor-1', wait: String(FOLLOW_WAIT_SECONDS) });
    held.flush(lease('2026-01-01T10:00:05Z PASS 12 \u001b[32mtests\u001b[0m\n', 'cursor-2'));
    await answered();
    expect(element.querySelector('[data-log]')?.textContent).toBe(
      '10:00:00 > npm test\n10:00:05 PASS 12 tests\n',
    );
    expect(element.querySelector('[data-log] .text-success')?.textContent).toBe('tests');
    expect(query(logOf(next.step))).toEqual({
      after: 'cursor-2',
      wait: String(FOLLOW_WAIT_SECONDS),
    });
    // No Download while the step still writes.
    expect(element.querySelector('[data-log-download]')).toBeNull();
  });

  it('reads on at once while a page says more is there, without wait', async () => {
    const { element, answered } = await render(322);
    read(322).flush(next);
    await answered();
    logOf(next.step).flush(lease('one\n', '10', true));
    await answered();
    const more = logOf(next.step);
    expect(query(more)).toEqual({ after: '10', wait: null });
    more.flush(lease('two\n', '20'));
    await answered();
    expect(element.querySelector('[data-log]')?.textContent).toBe('one\ntwo\n');
    expect(query(logOf(next.step)).wait).toBe(String(FOLLOW_WAIT_SECONDS));
  });

  it('pauses after an empty answer that came back at once, then asks again', async () => {
    const { answered } = await render(322);
    read(322).flush(next);
    await answered();
    logOf(next.step).flush(lease('one\n', 'cursor-1'));
    await answered();
    logOf(next.step).flush(lease('', 'cursor-1'));
    await answered();
    http.expectNone((request) => request.url.split('?')[0].endsWith('/log'));
    await new Promise((resolve) => setTimeout(resolve, FOLLOW_BREATHER_MS + 100));
    await answered();
    expect(query(logOf(next.step))).toEqual({
      after: 'cursor-1',
      wait: String(FOLLOW_WAIT_SECONDS),
    });
  });

  it('follows only while the page is visible', async () => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    try {
      const { answered } = await render(322);
      read(322).flush(next);
      await answered();
      // The first read shows what is there; following waits for the page to be seen.
      logOf(next.step).flush(lease('one\n', 'cursor-1'));
      await answered();
      http.expectNone((request) => request.url.split('?')[0].endsWith('/log'));
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      await answered();
      expect(query(logOf(next.step)).wait).toBe(String(FOLLOW_WAIT_SECONDS));
    } finally {
      delete (document as { visibilityState?: string }).visibilityState;
    }
  });

  it('keeps to the newest line unless the reader scrolled up', async () => {
    const { element, answered } = await render(322);
    read(322).flush(next);
    await answered();
    logOf(next.step).flush(lease('one\n', 'cursor-1'));
    await answered();
    const box = element.querySelector<HTMLElement>('[data-log]')!;
    let height = 1000;
    Object.defineProperty(box, 'scrollHeight', { get: () => height, configurable: true });
    Object.defineProperty(box, 'clientHeight', { value: 200, configurable: true });
    height = 1200;
    logOf(next.step).flush(lease('two\n', 'cursor-2'));
    await answered();
    expect(box.scrollTop).toBe(1200);
    // The reader scrolls up: new lines leave the view where it is.
    box.scrollTop = 300;
    box.dispatchEvent(new Event('scroll'));
    height = 1400;
    logOf(next.step).flush(lease('three\n', 'cursor-3'));
    await answered();
    expect(box.scrollTop).toBe(300);
    // Back at the bottom, it follows again.
    box.scrollTop = 1200;
    box.dispatchEvent(new Event('scroll'));
    height = 1600;
    logOf(next.step).flush(lease('four\n', 'cursor-4'));
    await answered();
    expect(box.scrollTop).toBe(1600);
    // A read again of the step keeps the lines, the box and where it is.
    box.scrollTop = 500;
    box.dispatchEvent(new Event('scroll'));
    await stepEvent('RUNNING', next);
    await answered();
    expect(box.scrollTop).toBe(500);
    expect(element.querySelector('[data-log]')).toBe(box);
    expect(box.textContent).toBe('one\ntwo\nthree\nfour\n');
  });

  it('reads the step’s stored log to its end once it ended, and offers it as a download', async () => {
    const { element, answered } = await render(322);
    read(322).flush(next);
    await answered();
    logOf(next.step).flush(lease('live\n', 'cursor-1'));
    await answered();
    const held = logOf(next.step);
    // The step ends: the page reads it again; the held read then answers the stored log.
    await stepEvent('SUCCEEDED', { step: { ...next.step, state: 'SUCCEEDED' } });
    await answered();
    held.flush({
      stepRunId: 322,
      text: '\u001b[1mlive\u001b[0m\n',
      truncated: true,
      next: 'stored:5',
      source: 'STORED',
      cut: true,
    });
    await answered();
    const rest = logOf(next.step);
    expect(query(rest)).toEqual({ after: 'stored:5', wait: null });
    rest.flush({
      stepRunId: 322,
      text: 'done\n',
      truncated: false,
      next: '',
      source: 'STORED',
      cut: true,
    });
    await answered();
    http.expectNone((request) => request.url.split('?')[0].endsWith('/log'));
    expect(element.querySelector('[data-log]')?.textContent).toBe('live\ndone\n');
    expect(element.querySelector('[data-log-cut]')?.textContent?.trim()).toBe(
      'Lines were left out where marked.',
    );
    expect(element.querySelector('[data-log-following]')).toBeNull();
    const saved: Blob[] = [];
    const create = vi.fn((blob: Blob) => {
      saved.push(blob);
      return 'blob:step-322';
    });
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    button(element, 'Download log')!.click();
    expect(click).toHaveBeenCalledTimes(1);
    expect(await saved[0].text()).toBe('live\ndone\n');
    expect((click.mock.instances[0] as unknown as HTMLAnchorElement).download).toBe('step-322.log');
    click.mockRestore();
  });

  describe('the tests it ran (qits-5228)', () => {
    /** Step 104, running, 2 of its tests failed so far. */
    const counted = releaseGoldenMasters.body<{ step: ReleaseStep }>(
      'a release request whose running build step counted failed tests',
      'getProjectReleaseStep',
    );
    const count = (element: HTMLElement) =>
      element.querySelector('[data-tests] [data-count]')?.textContent?.trim();
    const failed = (element: HTMLElement) =>
      Array.from(element.querySelectorAll('[data-failed-tests] li')).map((li) =>
        li.textContent?.trim(),
      );

    beforeEach(() => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }));

    it('counts them against the expected total and names the failed ones', async () => {
      const { element, answered } = await render(104);
      read(104).flush(counted);
      await answered();
      expect(count(element)).toBe('1812 / ~4019, 2 failed');
      expect(failed(element)).toEqual(counted.step.tests!.failedTests);
      expect(element.querySelector('[data-more-failed]')).toBeNull();
    });

    it('says what an ended step counted, and how many failed tests it does not name', async () => {
      const { element, answered } = await render(104);
      const step = {
        ...counted.step,
        state: 'FAILED',
        tests: { ...counted.step.tests, failed: 23 },
      } as ReleaseStep;
      read(104).flush({ step });
      await answered();
      expect(count(element)).toBe('1812 tests, 23 failed');
      expect(element.querySelector('[data-more-failed]')?.textContent?.trim()).toBe('and 21 more');
      vi.advanceTimersByTime(3 * STEP_TESTS_POLL_MS);
      await settle();
      http.expectNone(`/release/api/projects/${project.slug}/steps/104`);
    });

    it('reads the step alone every ten seconds while it runs, never its log', async () => {
      const { element, answered } = await render(104);
      read(104).flush(counted);
      await answered();
      logOf(counted.step).flush(lease('one\n', 'cursor-1'));
      await answered();
      const held = logOf(counted.step);
      const box = element.querySelector<HTMLElement>('[data-log]')!;
      vi.advanceTimersByTime(STEP_TESTS_POLL_MS);
      await settle();
      const names = [...counted.step.tests!.failedTests!, 'src/app/app.spec.ts > opens'];
      read(104).flush({
        step: { ...counted.step, tests: { ...counted.step.tests, failed: 3, failedTests: names } },
      });
      await answered();
      expect(count(element)).toBe('1812 / ~4019, 3 failed');
      expect(failed(element)).toEqual(names);
      expect(element.querySelector('[data-log]')).toBe(box);
      http.expectNone((request) => request.url.split('?')[0].endsWith('/log'));
      expect(held.cancelled).toBe(false);
    });

    it('is not on the page without a count', async () => {
      const { element, answered } = await render(104);
      read(104).flush({ step: { ...counted.step, tests: null } });
      await answered();
      expect(element.querySelector('[data-tests], [data-failed-tests]')).toBeNull();
    });
  });

  it('cancels a live step with the reason given, on the second press', async () => {
    const { element, answered } = await render(322);
    read(322).flush(next);
    await answered();
    logOf(next.step).flush({
      stepRunId: 322,
      text: '',
      truncated: false,
      next: '',
      source: 'LEASE',
    });
    await answered();
    button(element, 'Cancel')!.click();
    await answered();
    http.expectNone((request) => request.method === 'POST');
    const reason = element.querySelector<HTMLInputElement>('input[aria-label^="Reason"]')!;
    const recorded = releaseGoldenMasters.operation(STEPS, 'cancelReleaseRequestStep');
    reason.value = (recorded.body as { reason: string }).reason;
    reason.dispatchEvent(new Event('input'));
    button(element, 'Confirm cancel?')!.click();
    await settle();
    const post = http.expectOne(releaseUrl(requestOf(next.step), '/steps/322/cancel'));
    expect(post.request.body).toEqual({ reason: 'It blocks a hotfix.' });
    post.flush(cancelled);
    await answered();
    read(322).flush(cancelled);
    await answered();
    // Ended: the read held for new lines answers, one more read takes what was written last,
    // and Rerun takes Cancel's place.
    logOf(next.step).flush(lease(''));
    await answered();
    const last = logOf(next.step);
    expect(query(last).wait).toBeNull();
    last.flush(lease(''));
    await answered();
    http.expectNone((request) => request.url.split('?')[0].endsWith('/log'));
    expect(element.querySelector('[data-ended]')?.textContent).toContain('cancelled');
    expect(button(element, 'Rerun')).toBeTruthy();
    expect(element.querySelector('[data-refusal]')).toBeNull();
  });

  it('shows the service’s 409 when Cancel is refused', async () => {
    const { element, answered } = await render(322);
    read(322).flush(next);
    await answered();
    logOf(next.step).flush({
      stepRunId: 322,
      text: '',
      truncated: false,
      next: '',
      source: 'LEASE',
    });
    await answered();
    button(element, 'Cancel')!.click();
    await answered();
    button(element, 'Confirm cancel?')!.click();
    await settle();
    http
      .expectOne((request) => request.url.split('?')[0].endsWith('/steps/322/cancel'))
      .flush(refusedCancel, { status: 409, statusText: 'Conflict' });
    await answered();
    read(322).flush(next);
    await answered();
    expect(element.querySelector('[data-refusal]')?.textContent?.trim()).toBe(
      refusedCancel.message,
    );
  });

  it('shows a failed step’s stored log and how it ended, and runs it again on Rerun', async () => {
    const { harness, element, answered } = await render(104);
    read(104).flush(failed);
    await answered();
    logOf(failed.step).flush(storedLog);
    await answered();
    expect(element.querySelector('[data-ended]')?.textContent).toContain(
      'exit 137 · killed: out of memory',
    );
    // The stored log is the whole log: no note, and it can be saved.
    expect(element.querySelector('[data-log-cut]')).toBeNull();
    expect(element.querySelector('[data-log]')?.textContent).toContain('Killed');
    expect(button(element, 'Download log')).toBeTruthy();
    button(element, 'Rerun')!.click();
    await settle();
    http.expectOne(releaseUrl(requestOf(failed.step), '/steps/104/rerun')).flush(rerun);
    await answered();
    expect(element.querySelector('[data-note]')?.textContent?.trim()).toBe(
      `Running again: the fold’s pipeline. ${rerun.detail}`,
    );
    expect(TestBed.inject(Router).url).toBe(`/projects/${project.slug}/releases/builds/104`);
    read(104).flush(failed);
    await answered();
    harness.fixture.detectChanges();
  });

  it('shows a refused rerun in words', async () => {
    const { element, answered } = await render(104);
    read(104).flush(failed);
    await answered();
    logOf(failed.step).flush(storedLog);
    await answered();
    button(element, 'Rerun')!.click();
    await settle();
    http
      .expectOne((request) => request.url.split('?')[0].endsWith('/steps/104/rerun'))
      .flush({ message: 'The pipeline still runs.' }, { status: 409, statusText: 'Conflict' });
    await answered();
    expect(element.querySelector('[data-refusal]')?.textContent?.trim()).toBe(
      'The pipeline still runs.',
    );
  });

  it('says so when the project has no such step', async () => {
    const { element, answered } = await render(1);
    const missing = releaseGoldenMasters.body(MISSING, 'getProjectReleaseStep');
    read(1).flush(missing, { status: 404, statusText: 'Not Found' });
    await answered();
    expect(element.querySelector('[data-missing]')?.textContent).toContain(
      'No step 1 in this project.',
    );
    expect(element.querySelector('[data-step]')).toBeNull();
  });

  it('says the step could not be read, and reads it again on Retry', async () => {
    const { element, answered } = await render(322);
    read(322).flush(null, { status: 500, statusText: 'Server Error' });
    await answered();
    const failure = element.querySelector('ui-load-failure')!;
    expect(failure.classList.contains('hidden')).toBe(false);
    failure.querySelector('button')!.click();
    await settle();
    read(322).flush(next);
    await answered();
    logOf(next.step).flush({
      stepRunId: 322,
      text: '',
      truncated: false,
      next: '',
      source: 'LEASE',
    });
    await answered();
    expect(failure.classList.contains('hidden')).toBe(true);
  });

  describe('the live stream of its request (qits-5566)', () => {
    beforeEach(() => (streams.exist = true));

    it('reads the step again when its row changed, and when its request’s did while it waits', async () => {
      const { answered } = await render(322);
      read(322).flush(next);
      await answered();
      http.match((request) => request.url.includes('/log'));
      const { requestQualifiedId, state, attempt } = next.step;
      const [source] = streams.open(`request=${requestQualifiedId}`);
      const row = { id: 322, state, attempt, startedAt: null };
      const request = { kind: 'request', id: requestQualifiedId ?? '' };
      source.tell({ ...request, row: { qualifiedId: requestQualifiedId } });
      source.tell({ kind: 'step', id: '322', row }, { kind: 'ready' });
      await answered();
      // The row says what the page shows.
      http.expectNone((r) => r.url.endsWith('/steps/322'));

      source.tell({ ...request, row: { qualifiedId: requestQualifiedId } });
      await answered();
      read(322).flush(next);
      await answered();

      source.tell({
        kind: 'step',
        id: '322',
        row: { ...row, state: 'RUNNING', startedAt: '2026-01-01T00:00:00Z' },
      });
      await answered();
      read(322).flush(next);
      await answered();

      // It runs: its place in the queue is no more, so its request's row says nothing of it.
      source.tell({ ...request, row: { qualifiedId: requestQualifiedId } });
      source.tell({ kind: 'step', id: '323', row: { id: 323, state: 'RUNNING' } });
      await answered();
      http.expectNone((r) => r.url.endsWith('/steps/322'));
    });
  });
});
