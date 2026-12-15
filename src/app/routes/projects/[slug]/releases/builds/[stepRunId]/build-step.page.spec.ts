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
import { REFRESH_DEBOUNCE_MS } from '$core/events/refresh-on';
import type {
  ReleaseStep,
  ReleaseStepLogPage,
  RerunReleaseStepAnswer,
} from '$core/release/release-steps.consumes';
import { goldenMaster, releaseGoldenMasters } from '../../../../../../../testing/golden-masters';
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
const failed = { step: rerun.step! };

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
  const projects = goldenMaster('a project exists', 'listProjects');
  const project = projects.entries[0].project;

  beforeEach(() => {
    sources = [];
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

  const read = (id: number) => http.expectOne(`/release/api/projects/${project.id}/steps/${id}`);
  const logOf = (step: ReleaseStep) =>
    http.expectOne(
      (request) =>
        request.url.split('?')[0] ===
        `/release/api/repositories/${step.repoId}/release-requests/${step.requestId}/steps/${step.id}/log`,
    );
  const button = (element: HTMLElement, label: string) =>
    Array.from(element.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);

  it('shows a step next to run: its place, why it waits, its facts, and its log', async () => {
    const { element, answered } = await render(322);
    read(322).flush(next);
    await answered();
    expect(element.querySelector('h2')?.textContent?.trim()).toBe('build · npm test');
    expect(element.querySelector('[data-place]')?.textContent?.trim()).toBe('next #1');
    expect(element.querySelector('[data-reason]')?.textContent?.trim()).toBe(
      'Waiting: target workstation has 4000 of 10000 MB free',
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

  it('reads newer lines after an event of the step, from where the last page ended', async () => {
    const { element, answered } = await render(322);
    read(322).flush(next);
    await answered();
    logOf(next.step).flush({
      stepRunId: 322,
      text: '2026-01-01T10:00:00Z > npm test\n',
      truncated: false,
      next: 'cursor-1',
      source: 'LEASE',
    });
    await answered();
    await new Promise((resolve) => setTimeout(resolve, REOPEN_DEBOUNCE_MS + 50));
    const source = sources.filter((s) => s.readyState !== 2).at(-1)!;
    vi.useFakeTimers();
    source.push('ReleaseRequestStepChanged', {
      projectId: project.id,
      releaseRequestId: next.step.requestId,
      stepRunId: 322,
      state: 'RUNNING',
    });
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
    vi.useRealTimers();
    await settle();
    const newer = logOf(next.step);
    expect(new URL(newer.request.urlWithParams, 'http://app').searchParams.get('after')).toBe(
      'cursor-1',
    );
    newer.flush({
      stepRunId: 322,
      text: '2026-01-01T10:00:05Z PASS 12 tests\n',
      truncated: false,
      next: 'cursor-2',
      source: 'LEASE',
    });
    // The step is read again too: its state moved.
    read(322).flush(next);
    await answered();
    expect(element.querySelector('[data-log]')?.textContent).toBe(
      '10:00:00 > npm test\n10:00:05 PASS 12 tests\n',
    );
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
    const post = http.expectOne(
      `/release/api/repositories/${next.step.repoId}/release-requests/${next.step.requestId}/steps/322/cancel`,
    );
    expect(post.request.body).toEqual({ reason: 'It blocks a hotfix.' });
    post.flush(cancelled);
    await answered();
    read(322).flush(cancelled);
    await answered();
    // Ended: the log is read again from its start, and Rerun takes Cancel's place.
    logOf(next.step).flush({
      stepRunId: 322,
      text: '',
      truncated: false,
      next: '',
      source: 'LEASE',
    });
    await answered();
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
      .expectOne((request) => request.url.endsWith('/steps/322/cancel'))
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
    expect(element.querySelector('[data-log-stored]')).not.toBeNull();
    expect(element.querySelector('[data-log]')?.textContent).toContain('Killed');
    button(element, 'Rerun')!.click();
    await settle();
    http
      .expectOne(
        `/release/api/repositories/${failed.step.repoId}/release-requests/${failed.step.requestId}/steps/104/rerun`,
      )
      .flush(rerun);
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
      .expectOne((request) => request.url.endsWith('/steps/104/rerun'))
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
});
