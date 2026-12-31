import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { client as releaseClient } from '../../../api/release/client.gen';
import { goldenMaster, releaseGoldenMasters } from '../../../../testing/golden-masters';
import {
  branchSource,
  frozenRequest,
  listedRequest,
  mainSource,
  queuedRequest,
  requestsInEveryState,
} from '../../../../testing/release-request';
import { STEP_TESTS_POLL_MS } from '$core/release/live-step-tests';
import type { ProjectReleaseSteps } from '$core/release/release-steps.consumes';
import type { ReleaseRequestEntry } from '$core/projects/projects.consumes';
import { participantsOf, requestItems } from '$core/projects/release-requests';
import { ReleaseRequestsPage } from './release-requests.page';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** The empty note: always rendered, hidden by class while there are requests. */
const empty = (element: HTMLElement) =>
  Array.from(element.querySelectorAll('p')).find((p) => p.textContent?.includes('Nothing is open'));

/** A request's row; the project filter's menu above the list has items of its own. */
const ROW = 'li:not(app-project-filter li)';

describe('ReleaseRequestsPage', () => {
  let http: HttpTestingController;
  const list = goldenMaster('a project exists', 'listProjects');
  const project = list.entries[0].project;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'releases/requests', component: ReleaseRequestsPage }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(releaseClient),
        // The shell's requests (`ProjectReleaseRequests`) follow the domain events; none here.
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  /** The page of the recorded project; its request list asked for and returned unanswered. */
  async function render() {
    const harness = await RouterTestingHarness.create();
    const navigated = harness.navigateByUrl(`/releases/requests?project=${project.slug}`);
    await settle();
    http.expectOne('/projects/api/projects').flush(list);
    await navigated;
    harness.fixture.detectChanges();
    await settle();
    TestBed.tick();
    await settle();
    const request = http.expectOne(`/release/api/release-requests?project=${project.slug}`);
    const answered = async () => {
      await settle();
      harness.fixture.detectChanges();
    };
    return { element: harness.routeNativeElement as HTMLElement, request, answered };
  }

  it('lists every request, finalized ones too, each linking to its own page', async () => {
    const { element, request, answered } = await render();
    const requests = requestsInEveryState();
    request.flush({ requests });
    await answered();
    const rows = element.querySelectorAll(ROW);
    expect(rows).toHaveLength(6);
    const first = rows[0];
    const [recordedFirst] = requests;
    const { qualifiedId } = recordedFirst;
    expect(qualifiedId).toMatch(/^csa-rr-\d+$/);
    expect(first.querySelector('a')?.textContent?.trim()).toBe(qualifiedId);
    // What the row carries and who asked, exactly as the recording implies.
    expect(first.textContent).not.toContain('Waiting on its gates');
    expect(first.querySelectorAll('[data-item]')).toHaveLength(requestItems(recordedFirst).length);
    expect(first.querySelector('[data-participants]')?.textContent?.trim()).toBe(
      participantsOf(recordedFirst)
        .map(({ name }) => name)
        .join(', '),
    );
    expect(first.textContent).toContain('2026-01-01 00:00 UTC');
    expect(first.querySelector('ui-lifecycle-line [title="Test: pending"]')).not.toBeNull();
    // Every link of the row but its work item's opens the request by its logical id.
    const links = Array.from(first.querySelectorAll('a:not([data-work-item])'));
    expect(links).toHaveLength(1);
    for (const link of links) {
      expect(link.getAttribute('href')).toBe(`/releases/requests/${qualifiedId}`);
    }
    expect(rows[5].textContent).toContain('finalized');
    expect(rows[5].textContent).toContain('2026.1209.104500');
    // The CONFLICTED request carries the service's detail; the others hide the line.
    const detail = (row: Element) => Array.from(row.querySelectorAll('p')).at(-1)!;
    expect(detail(rows[4]).textContent?.trim()).toBe(requests[4].detail);
    expect(detail(rows[4]).classList.contains('hidden')).toBe(false);
    expect(detail(rows[0]).classList.contains('hidden')).toBe(true);
    expect(empty(element)?.classList.contains('hidden')).toBe(true);
  });

  it('lists all projects’ requests in one read, each row with its own project (qits-5892)', async () => {
    const harness = await RouterTestingHarness.create('/releases/requests');
    await settle();
    http.expectOne('/projects/api/projects').flush(list);
    const [own, other] = [listedRequest(), { ...listedRequest(), qualifiedId: 'nctrl-rr-7' }];
    http
      .expectOne('/release/api/release-requests')
      .flush({ requests: [own, { ...other, projectSlug: 'nodes' }] });
    await settle();
    harness.fixture.detectChanges();
    const rows = [...harness.routeNativeElement!.querySelectorAll(ROW)];
    expect(rows.map((row) => row.querySelector('app-project-tag')?.textContent?.trim())).toEqual([
      `Project ${own.projectSlug}`,
      'Project nodes',
    ]);
    expect(rows[1].querySelector('a')?.getAttribute('href')).toBe('/releases/requests/nctrl-rr-7');
  });

  it('marks a frozen request and links a queued one to the request it waits behind', async () => {
    const { element, request, answered } = await render();
    // rr-2, queued behind rr-1, then rr-1, frozen at 3 of 3 counted branches.
    const [queued, frozen] = [queuedRequest(), frozenRequest()];
    request.flush({ requests: [queued, frozen] });
    await answered();
    const rows = Array.from(element.querySelectorAll(ROW));
    const rowOf = (qualifiedId: string) =>
      rows.find((row) =>
        Array.from(row.querySelectorAll('a')).some(
          (link) => link.textContent?.trim() === qualifiedId,
        ),
      )!;
    const frozenRow = rowOf(frozen.qualifiedId);
    const queuedRow = rowOf(queued.qualifiedId);
    const chips = (row: Element) =>
      Array.from(row.querySelectorAll('ui-chip')).map((chip) => chip.textContent?.trim());
    expect(chips(frozenRow)).toContain('frozen 3/3');
    expect(chips(queuedRow)).not.toContain('frozen 3/3');
    const behind = Array.from(queuedRow.querySelectorAll('span')).find((span) =>
      span.textContent?.includes('queued behind'),
    )!;
    expect(behind.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      `queued behind ${frozen.qualifiedId}`,
    );
    const trigger = behind.querySelector<HTMLButtonElement>('qits-rr-ref button.qits-rr-ref')!;
    expect(trigger.textContent).toBe(frozen.qualifiedId);
    trigger.click();
    await answered();
    const behindLink = behind.querySelector<HTMLAnchorElement>('qits-rr-ref a.qits-rr-ref-link')!;
    expect(behindLink.getAttribute('href')).toBe(`/releases/requests/${frozen.qualifiedId}`);
    expect(frozenRow.textContent).not.toContain('queued behind');
    // Neither shows the quiet count: one is frozen (its chip says it), the other queued.
    expect(frozenRow.textContent).not.toContain('1/3');
    expect(queuedRow.textContent).not.toContain('1/3');
  });

  it('counts an open request’s counted branches quietly until it freezes', async () => {
    const { element, request, answered } = await render();
    // Derived from the recorded queued request (1 of 3 counted): the same request, no longer
    // queued, as it reads once the request ahead of it has released.
    const active = queuedRequest({ state: 'PENDING', queuedBehindQualifiedId: null });
    request.flush({ requests: [active] });
    await answered();
    const row = element.querySelector(ROW)!;
    expect(row.textContent).toContain('1/3');
    expect(row.textContent).not.toContain('queued behind');
  });

  it('shows what a request carries, each work item linked in its own project, and who asked (qits-1673)', async () => {
    const { element, request, answered } = await render();
    // Derived from the recorded request: a ticket's branch and a plain one beside main.
    const carrying = listedRequest({
      participantDetails: [
        { name: 'agent@qits', agentId: null },
        { name: 'dev', agentId: null },
      ],
      sources: [mainSource(), branchSource('ticket/qits-1673'), branchSource('fix/rounding')],
    });
    request.flush({ requests: [carrying] });
    await answered();
    const row = element.querySelector(ROW)!;
    const items = Array.from(row.querySelectorAll('[data-item]'));
    expect(items).toHaveLength(2);
    const linked = items[0].querySelector('qits-work-ref[data-work-item]')!;
    expect(linked.textContent?.trim()).toBe('qits-1673');
    linked.querySelector<HTMLButtonElement>('button.qits-work-ref')!.click();
    TestBed.tick();
    expect(linked.querySelector('a.qits-work-ref-link')?.getAttribute('href')).toBe(
      '/work/detail/qits-1673',
    );
    // A branch of no work item shows its name, linking to the request like the rest.
    expect(items[1].querySelector('[data-work-item]')).toBeNull();
    expect(items[1].textContent?.trim()).toBe('fix/rounding');
    expect(items[1].querySelector('a')?.getAttribute('href')).toBe(
      `/releases/requests/${carrying.qualifiedId}`,
    );
    expect(row.querySelector('[data-participants]')?.textContent?.trim()).toBe('agent@qits, dev');
  });

  it('names the source branches and nobody on an answer without participants', async () => {
    const { element, request, answered } = await render();
    // Derived from the recorded request: two plain branches, no participants.
    const older = listedRequest({
      participantDetails: [],
      sources: [branchSource('feature/export'), branchSource('fix/rounding')],
    });
    request.flush({ requests: [older] });
    await answered();
    const row = element.querySelector(ROW)!;
    const items = Array.from(row.querySelectorAll('[data-item]'));
    expect(items.map((item) => item.textContent?.trim())).toEqual([
      'feature/export',
      'fix/rounding',
    ]);
    expect(row.querySelector('[data-work-item]')).toBeNull();
    expect(row.querySelector('[data-participants]')?.textContent?.trim()).toBe('–');
  });

  it('says so when the project has no release requests', async () => {
    const { element, request, answered } = await render();
    request.flush({ requests: [] });
    await answered();
    expect(element.querySelectorAll(ROW)).toHaveLength(0);
    expect(empty(element)?.classList.contains('hidden')).toBe(false);
  });

  it('says the list could not be read, and reads it again on Retry', async () => {
    const { element, request, answered } = await render();
    request.flush(null, { status: 500, statusText: 'Server Error' });
    await answered();
    const failure = element.querySelector('ui-load-failure')!;
    expect(failure.classList.contains('hidden')).toBe(false);
    expect(failure.textContent).toContain('could not be read');
    expect(element.querySelector('ui-spinner')?.classList.contains('hidden')).toBe(true);
    failure.querySelector('button')!.click();
    await settle();
    const again = http.expectOne(`/release/api/release-requests?project=${project.slug}`);
    again.flush({ requests: requestsInEveryState() });
    await answered();
    expect(failure.classList.contains('hidden')).toBe(true);
    expect(element.querySelectorAll(ROW)).toHaveLength(6);
  });

  it('keeps the order work runs in, and shows each request’s place in the queue', async () => {
    const { element, request, answered } = await render();
    // Recorded in execution order: running, next #1 (waiting for memory), waiting, finished.
    const listed = releaseGoldenMasters.body<{ requests: ReleaseRequestEntry[] }>(
      'a project with steps running, next and waiting',
      'listProjectReleaseRequests',
    );
    request.flush(listed);
    await answered();
    const rows = Array.from(element.querySelectorAll(ROW));
    // Row by row, the request the answer has there (a queued row also links the one it waits on).
    const named = (row: Element) =>
      Array.from(row.querySelectorAll('a')).map((link) => link.textContent?.trim());
    expect(rows.map((row, i) => named(row).includes(listed.requests[i].qualifiedId ?? ''))).toEqual(
      listed.requests.map(() => true),
    );
    expect(rows).toHaveLength(listed.requests.length);
    expect(rows.map((row) => row.querySelector('[data-queue]')?.textContent?.trim() ?? '')).toEqual(
      ['running', 'next #1', 'waiting', ''],
    );
    const [, next, waiting] = listed.requests;
    expect(rows[1].querySelector('[data-queue-note]')?.textContent).toContain(next.queue!.reason!);
    expect(rows[1].querySelector('[data-queue-note]')?.textContent).toMatch(
      /starts \d\d:\d\d UTC · done \d\d:\d\d UTC/,
    );
    expect(rows[2].querySelector('[data-queue-note]')?.textContent).toContain(
      waiting.queue!.reason!,
    );
    expect(rows[3].querySelector('[data-queue-note]')).toBeNull();
  });

  describe('the tests a running step ran (qits-5228)', () => {
    const counted = releaseGoldenMasters.body<{ requests: ReleaseRequestEntry[] }>(
      'a release request whose running build step counted failed tests',
      'listProjectReleaseRequests',
    );
    const steps = releaseGoldenMasters.body<ProjectReleaseSteps>(
      'a release request whose running build step counted a part of its tests',
      'listProjectReleaseSteps',
    );
    const STEPS_URL = '/release/api/steps';
    const count = (element: HTMLElement) =>
      element.querySelector('[data-placement] [data-count]')?.textContent?.trim();

    beforeEach(() => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }));
    afterEach(() => vi.useRealTimers());

    it('shows the count beside the step, and reads the running steps alone for a newer one', async () => {
      const { element, request, answered } = await render();
      request.flush(counted);
      await answered();
      expect(count(element)).toBe('1812 / ~4019, 2 failed');
      const row = element.querySelector(ROW);
      vi.advanceTimersByTime(STEP_TESTS_POLL_MS);
      await settle();
      const poll = http.expectOne((call) => call.url.split('?')[0] === STEPS_URL);
      expect(poll.request.urlWithParams).toBe(`${STEPS_URL}?project=${project.slug}&state=RUNNING`);
      const [running] = steps.steps!;
      poll.flush({ ...steps, steps: [{ ...running, tests: { ...running.tests, run: 2000 } }] });
      await answered();
      expect(count(element)).toBe('2000 / ~4019');
      expect(element.querySelector(ROW)).toBe(row);
      http.expectNone(`/release/api/release-requests?project=${project.slug}`);
    });

    it('reads nothing while no request runs a step', async () => {
      const { element, request, answered } = await render();
      request.flush({ requests: requestsInEveryState() });
      await answered();
      expect(element.querySelector('ui-test-count')).toBeNull();
      vi.advanceTimersByTime(3 * STEP_TESTS_POLL_MS);
      await settle();
      http.expectNone((call) => call.url.split('?')[0] === STEPS_URL);
    });
  });
});
