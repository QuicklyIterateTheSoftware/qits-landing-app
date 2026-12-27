import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { client as projectsClient } from '../../../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../../../api/projects/client/client.gen';
import { client as releaseClient } from '../../../../../api/release/client.gen';
import {
  DomainEvents,
  EVENT_SOURCE,
  REOPEN_DEBOUNCE_MS,
  type EventSourceLike,
} from '$core/events/domain-events';
import { REFRESH_DEBOUNCE_MS } from '$core/events/refresh-on';
import { STEP_TESTS_POLL_MS } from '$core/release/live-step-tests';
import type { ProjectReleaseSteps } from '$core/release/release-steps.consumes';
import { goldenMaster, releaseGoldenMasters } from '../../../../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../../../../testing/live-release';
import { ProjectBuildsPage } from './project-builds.page';

/** Runs the effects a read starts on, then the generated client's few awaits. */
const settle = () => {
  TestBed.tick();
  return new Promise((resolve) => setTimeout(resolve));
};

/** Steps running, next (waiting for memory), waiting, and finished, one of them failed. */
const STEPS = 'a project with steps running, next and waiting';
const recorded = releaseGoldenMasters.body<ProjectReleaseSteps>(STEPS, 'listProjectReleaseSteps');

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

describe('ProjectBuildsPage', () => {
  let http: HttpTestingController;
  let sources: FakeSource[];
  let streams: FakeLiveStreams;
  const projects = goldenMaster('a project exists', 'listProjects');
  const project = projects.entries[0].project;
  const STEPS_URL = `/release/api/projects/${project.slug}/steps`;

  beforeEach(() => {
    sources = [];
    streams = new FakeLiveStreams();
    streams.exist = false;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'projects/:slug/releases/builds', component: ProjectBuildsPage },
          { path: 'projects/:slug/releases/builds/:stepRunId', children: [] },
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
    http.verify();
  });

  /** The page at `query`, its project answered; the steps' read is left to the spec. */
  async function render(query = '') {
    const harness = await RouterTestingHarness.create();
    const navigated = harness.navigateByUrl(`/projects/${project.slug}/releases/builds${query}`);
    await settle();
    http.expectOne('/projects/api/projects').flush(projects);
    await navigated;
    const answered = async () => {
      await settle();
      harness.fixture.detectChanges();
      await settle();
      harness.fixture.detectChanges();
    };
    await answered();
    return { harness, element: harness.routeNativeElement as HTMLElement, answered };
  }

  /** The read of the project's steps. */
  const read = () => http.expectOne((request) => request.url.split('?')[0] === STEPS_URL);

  const rows = (element: HTMLElement) => Array.from(element.querySelectorAll('[data-step]'));
  const groups = (element: HTMLElement) =>
    Array.from(element.querySelectorAll('section[data-group]')).map((section) => ({
      group: section.getAttribute('data-group'),
      heading: section.querySelector('h2')?.textContent?.trim(),
      ids: Array.from(section.querySelectorAll('[data-step] a'))
        .filter((link) => link.getAttribute('href')?.includes('/releases/builds/'))
        .map((link) => link.getAttribute('href')?.split('/').pop()),
    }));

  it('shows running, next, waiting and finished steps, in the order answered', async () => {
    const { element, answered } = await render();
    read().flush(recorded);
    await answered();
    const steps = recorded.steps ?? [];
    expect(groups(element)).toEqual([
      { group: 'RUNNING', heading: 'Running now', ids: ['312'] },
      { group: 'NEXT', heading: 'Next', ids: ['322'] },
      { group: 'WAITING', heading: 'Waiting', ids: ['313'] },
      {
        group: 'FINISHED',
        heading: 'Finished',
        ids: steps.filter((s) => s.queue?.group === 'FINISHED').map((s) => String(s.id)),
      },
    ]);
    expect(element.querySelector('[data-counts]')?.textContent?.trim()).toBe(
      '1 running · 1 next · 1 waiting · 5 finished',
    );
  });

  it('shows the steps of a REJECTED request as Stopped, with its reason, and counts them apart', async () => {
    const { element, answered } = await render();
    // qits-3973: the waiting step's request was rejected; the service answers it STOPPED.
    const reason = 'The request is REJECTED: An automation failed on a1b2c3d: Golden recordings';
    read().flush({
      ...recorded,
      steps: (recorded.steps ?? []).map((step) =>
        step.id === 313
          ? {
              ...step,
              requestState: 'REJECTED',
              queue: { ...step.queue, group: 'STOPPED', reason },
            }
          : step,
      ),
      counts: { ...recorded.counts, waiting: 0 },
    });
    await answered();
    expect(groups(element).map((group) => [group.group, group.heading, group.ids])).toContainEqual([
      'STOPPED',
      'Stopped',
      ['313'],
    ]);
    expect(groups(element).map((group) => group.group)).toEqual([
      'RUNNING',
      'NEXT',
      'STOPPED',
      'FINISHED',
    ]);
    expect(element.querySelector('section[data-group="STOPPED"]')?.textContent).toContain(reason);
    expect(element.querySelector('[data-counts]')?.textContent?.trim()).toBe(
      '1 running · 1 next · 0 waiting · 1 stopped · 5 finished',
    );
  });

  it('keeps the answer’s order inside a group, even one the page would not choose', async () => {
    const { element, answered } = await render();
    const reversed = [...(recorded.steps ?? [])].reverse();
    read().flush({ ...recorded, steps: reversed });
    await answered();
    const finished = groups(element).find((group) => group.group === 'FINISHED');
    expect(finished?.ids).toEqual(
      reversed.filter((s) => s.queue?.group === 'FINISHED').map((s) => String(s.id)),
    );
  });

  it('shows each row’s place, target, memory, wait reason and how it ended', async () => {
    const { element, answered } = await render();
    read().flush(recorded);
    await answered();
    const [running, next, waiting] = rows(element);
    const target = recorded.steps?.[1].targetName;
    expect(target).toBeTruthy();
    expect(next.querySelector('[data-position]')?.textContent?.trim()).toBe('#1');
    expect(next.querySelector('[data-reason]')?.textContent?.trim()).toBe(
      `Waiting: target ${target} has 4000 of 10000 MB free`,
    );
    expect(next.querySelector('[data-target]')?.textContent?.trim()).toBe(`on ${target}`);
    expect(next.querySelector('[data-memory]')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'asks 6000 MB',
    );
    expect(next.querySelector('[data-forecast]')?.textContent).toContain('starts');
    expect(running.querySelector('[data-memory]')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'asks 6000 MB · holds 6000 MB',
    );
    expect(running.querySelector('[data-duration]')?.textContent).toContain('of ~5m 0s');
    expect(waiting.querySelector('[data-reason]')?.textContent).toContain('the step before it');
    const failed = rows(element).find((row) => row.querySelector('[data-ended].text-danger'));
    expect(failed?.querySelector('[data-ended]')?.textContent?.trim()).toBe(
      'exit 1 · the step failed',
    );
    expect(failed?.querySelector('[data-duration]')?.textContent?.trim()).toBe('1m 40s of ~5m 0s');
    // Each names its kind of worktree and where its job runs (qits-4253).
    const worktrees = rows(element).map((row) =>
      row.querySelector('[data-worktree]')?.textContent?.trim(),
    );
    expect(worktrees[0]).toBe('fold build · in the request’s container');
    expect(worktrees).toContain('fold build · on the preparer');
    // Each row opens its step and its request.
    const links = Array.from(next.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(links).toContain(`/projects/${project.slug}/releases/builds/322`);
    expect(links).toContain(`/projects/${project.slug}/releases/requests/csa-rr-3`);
  });

  it('sends the filters the query names, and says when no step matches', async () => {
    const { element, answered } = await render(
      '?state=next&repository=contract-suite-app&request=csa-rr-9',
    );
    const call = read();
    const query = new URL(call.request.urlWithParams, 'http://app').searchParams;
    expect(query.get('state')).toBe('NEXT');
    expect(query.get('repository')).toBe('contract-suite-app');
    expect(query.get('request')).toBe('csa-rr-9');
    call.flush({ steps: [], counts: { running: 0, next: 0, waiting: 0, finished: 0 } });
    await answered();
    expect(element.querySelector('[data-request-filter]')?.textContent).toContain('csa-rr-9');
    expect(element.querySelector('[data-no-match]')?.classList.contains('hidden')).toBe(false);
    expect(element.querySelector('[data-empty]')?.classList.contains('hidden')).toBe(true);
    expect(element.querySelector('nav [aria-current="true"]')?.textContent?.trim()).toBe('Next');
  });

  it('says so when nothing has run in the project', async () => {
    const { element, answered } = await render();
    read().flush({ steps: [], counts: { running: 0, next: 0, waiting: 0, finished: 0 } });
    await answered();
    expect(element.querySelector('[data-empty]')?.classList.contains('hidden')).toBe(false);
    expect(element.querySelector('[data-no-match]')?.classList.contains('hidden')).toBe(true);
    expect(rows(element)).toHaveLength(0);
  });

  it('says the steps could not be read, and reads them again on Retry', async () => {
    const { element, answered } = await render();
    read().flush(null, { status: 500, statusText: 'Server Error' });
    await answered();
    const failure = element.querySelector('ui-load-failure')!;
    expect(failure.classList.contains('hidden')).toBe(false);
    failure.querySelector('button')!.click();
    await settle();
    read().flush(recorded);
    await answered();
    expect(failure.classList.contains('hidden')).toBe(true);
    expect(rows(element)).toHaveLength(recorded.steps!.length);
  });

  describe('the tests a step ran (qits-5228)', () => {
    const counted = releaseGoldenMasters.body<ProjectReleaseSteps>(
      'a release request whose running build step counted a part of its tests',
      'listProjectReleaseSteps',
    );
    const tests = (element: HTMLElement) =>
      Array.from(element.querySelectorAll('[data-step]')).map(
        (row) => row.querySelector('[data-tests] [data-count]')?.textContent?.trim() ?? '',
      );

    beforeEach(() => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }));

    it('shows a running step’s count, and what an ended one counted', async () => {
      const { element, answered } = await render();
      const [running, ...others] = counted.steps!;
      // Derived from the recording: a step that ended with the same count.
      const ended = { ...running, id: 90, state: 'FAILED', queue: { group: 'FINISHED' } };
      ended.tests = { ...running.tests!, failed: 2 };
      read().flush({ ...counted, steps: [running, ...others, ended] });
      await answered();
      expect(tests(element)).toEqual([
        '1812 / ~4019',
        ...others.map(() => ''),
        '1812 tests, 2 failed',
      ]);
    });

    it('reads the running steps alone every ten seconds, narrowed as the page is', async () => {
      const { element, answered } = await render('?request=csa-rr-1');
      read().flush(counted);
      await answered();
      const row = element.querySelector('[data-step]');
      vi.advanceTimersByTime(STEP_TESTS_POLL_MS);
      await settle();
      const poll = read();
      const query = new URL(poll.request.urlWithParams, 'http://app').searchParams;
      expect(Object.fromEntries(query)).toEqual({ state: 'RUNNING', request: 'csa-rr-1' });
      const [running] = counted.steps!;
      poll.flush({
        ...counted,
        steps: [{ ...running, tests: { ...running.tests, run: 2000, failed: 1 } }],
      });
      await answered();
      // The count alone moved: every row is there, the same element.
      expect(tests(element)[0]).toBe('2000 / ~4019, 1 failed');
      expect(rows(element)).toHaveLength(counted.steps!.length);
      expect(element.querySelector('[data-step]')).toBe(row);
    });

    it('reads nothing while no step runs that may have tests', async () => {
      const { answered } = await render();
      // Derived from the recording: the running step is a checkout, which has none.
      read().flush({
        ...counted,
        steps: counted.steps!.map((step) =>
          step.state === 'RUNNING' ? { ...step, phase: 'checkout', tests: null } : step,
        ),
      });
      await answered();
      vi.advanceTimersByTime(3 * STEP_TESTS_POLL_MS);
      await settle();
      http.expectNone((request) => request.url.split('?')[0] === STEPS_URL);
    });

    it('shows a page without counts as before, from an older service too', async () => {
      const { element, answered } = await render();
      read().flush({
        ...counted,
        steps: counted.steps!.map((step, i) => ({ ...step, tests: i ? undefined : null })),
      });
      await answered();
      expect(element.querySelector('ui-test-count')).toBeNull();
    });
  });

  describe('staleness (qits-1270)', () => {
    async function shown() {
      const page = await render();
      read().flush(recorded);
      await page.answered();
      await new Promise((resolve) => setTimeout(resolve, REOPEN_DEBOUNCE_MS + 50));
      const source = sources.filter((s) => s.readyState !== 2).at(-1)!;
      return { ...page, source };
    }

    async function after(push: () => void) {
      vi.useFakeTimers();
      push();
      vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
      vi.useRealTimers();
      await settle();
    }

    it('subscribes to the step events in both spellings', async () => {
      const { source } = await shown();
      const url = decodeURIComponent(source.url);
      expect(url).toContain('ReleaseRequestStepChanged');
      expect(url).toContain('shadow.ReleaseRequestStepChanged');
    });

    it('reads the steps again after a step of the project changed, and shows the new order', async () => {
      const { element, source, answered } = await shown();
      await after(() =>
        source.push('shadow.ReleaseRequestStepChanged', {
          projectId: project.slug,
          releaseRequestId: '00000000-0000-4000-8000-000000000024',
          stepRunId: 312,
          state: 'SUCCEEDED',
        }),
      );
      // The service now answers 322 running: the page shows what it answers.
      const moved = (recorded.steps ?? []).filter((step) => step.id !== 312);
      read().flush({
        steps: moved.map((step) =>
          step.id === 322 ? { ...step, state: 'RUNNING', queue: { group: 'RUNNING' } } : step,
        ),
        counts: { running: 1, next: 0, waiting: 1, finished: 5 },
      });
      await answered();
      expect(groups(element)[0]).toEqual({
        group: 'RUNNING',
        heading: 'Running now',
        ids: ['322'],
      });
    });

    it('reads nothing after an event of another project', async () => {
      const { source } = await shown();
      await after(() =>
        source.push('ReleaseRequestStepChanged', { projectId: 'another-project', stepRunId: 1 }),
      );
      http.expectNone((request) => request.url.split('?')[0] === STEPS_URL);
    });
  });

  describe('the project’s live stream (qits-5566)', () => {
    beforeEach(() => (streams.exist = true));

    /** The page at `query`, its stream ready and its steps read. */
    async function live(query = '') {
      const page = await render(query);
      http.expectNone((request) => request.url.split('?')[0] === STEPS_URL);
      const [source] = streams.open(`project=${project.slug}`);
      source.tell({ kind: 'ready' });
      await page.answered();
      read().flush(recorded);
      await page.answered();
      return { ...page, source };
    }

    it('reads the steps after the stream is ready, and again when it names a request', async () => {
      const { source, answered } = await live();
      source.tell({ kind: 'requests', ids: ['any-rr-1'] });
      await answered();
      read().flush(recorded);
      await answered();
      // Soon after, it waits: at most one read every two seconds.
      source.tell({ kind: 'requests', ids: ['any-rr-1'] });
      await answered();
    });

    it('counts only the request it is narrowed to', async () => {
      const { source, answered } = await live('?request=csa-rr-2');
      source.tell({ kind: 'requests', ids: ['csa-rr-20'] });
      await answered();
      http.expectNone(() => true);
      source.tell({ kind: 'requests', ids: ['csa-rr-1', 'csa-rr-2'] });
      await answered();
      read().flush(recorded);
      await answered();
    });
  });
});
