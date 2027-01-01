import { releaseUrl } from '../../../../../testing/release-url';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { client as projectsClient } from '../../../../api/projects/client.gen';
import { client as githostClient } from '../../../../api/githost/client.gen';
import { provideHeyApiClient } from '../../../../api/projects/client/client.gen';
import { client as releaseClient } from '../../../../api/release/client.gen';
import { client as workspacesClient } from '../../../../api/workspaces/client.gen';
import type {
  OverrideReleaseRequestUpstreamResponse,
  ReleaseRequestDto,
} from '../../../../api/release/types.gen';
import {
  DomainEvents,
  EVENT_SOURCE,
  REOPEN_DEBOUNCE_MS,
  type EventSourceLike,
} from '$core/events/domain-events';
import { REFRESH_DEBOUNCE_MS } from '$core/events/refresh-on';
import { STEP_TESTS_POLL_MS } from '$core/release/live-step-tests';
import type { ProjectReleaseSteps } from '$core/release/release-steps.consumes';
import type { ReleaseBuilds } from '$core/release-requests/release-builds.consumes';
import {
  githostGoldenMaster,
  goldenMaster,
  releaseGoldenMasters,
  workspacesGoldenMaster,
} from '../../../../../testing/golden-masters';
import {
  branchSource,
  frozenRequest,
  mainSource,
  manualReview,
  queuedRequest,
  recordedMove,
  requestAwaitingApproval,
} from '../../../../../testing/release-request';
import type {
  ApprovalRequirement,
  ReleaseRequest,
} from '$core/release-requests/release-request.consumes';
import { type AttributionFields, requestItems } from '$core/projects/release-requests';
import { ReleaseRequestPage } from './release-request.page';

/** Runs the effects a read starts on, then the generated client's few awaits. */
const settle = () => {
  TestBed.tick();
  return new Promise((resolve) => setTimeout(resolve));
};

/** The "not found" note: always rendered, hidden by class unless the project has no such one. */
const notFound = (element: HTMLElement) =>
  Array.from(element.querySelectorAll('p')).find((p) =>
    p.textContent?.includes('There is no release request'),
  );

/** The failure note with its Retry: always rendered, hidden by class unless the read failed. */
const failure = (element: HTMLElement) => element.querySelector('ui-load-failure') as HTMLElement;

/** The texts of what the head names the request by: one per item (or source branch). */
const heading = (element: HTMLElement) =>
  Array.from(element.querySelectorAll('h1 [data-item]')).map((item) =>
    item.textContent?.replace(/\s+/g, ' ').trim(),
  );

/**
 * What the head is expected to show for `request`, by the same rule the page draws it with: the
 * text of each {@link requestItems} entry.
 */
const expectedHeading = (request: AttributionFields) =>
  requestItems(request).map((item) => item.text);

/** The state whose recorded project answers the read of one of its requests. */
const STATE = 'a folded release request with two branches';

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

describe('ReleaseRequestPage', () => {
  let http: HttpTestingController;
  let sources: FakeSource[];
  const projects = goldenMaster('a project exists', 'listProjects');
  const project = projects.entries[0].project;
  const recorded = releaseGoldenMasters.body<{ request: ReleaseRequestDto }>(
    STATE,
    'getProjectReleaseRequest',
  );
  const request = recorded.request;

  beforeEach(() => {
    sources = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'releases/requests/:requestId', component: ReleaseRequestPage }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(githostClient),
        provideHeyApiClient(releaseClient),
        provideHeyApiClient(workspacesClient),
        // The page's resources (qits-2146) follow the one stream through their `refreshOn`.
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

  afterEach(async () => {
    // The reads after the request (commits, builds, artifacts, runs, reports): answer each with
    // an error until none is left.
    for (let round = 0; round < 5; round++) {
      for (const call of http.match(() => true)) {
        call.flush(null, { status: 500, statusText: 'Server Error' });
      }
      await settle();
    }
    http.verify();
  });

  /**
   * The page at `/releases/requests/<ref>` (with `?tab=<tab>` when given), its
   * project's repositories answered.
   */
  async function render(ref: string, tab?: string) {
    const harness = await RouterTestingHarness.create();
    const navigated = harness.navigateByUrl(
      `/releases/requests/${encodeURIComponent(ref)}${tab ? `?tab=${tab}` : ''}`,
    );
    await settle();
    http.expectOne('/projects/api/projects').flush(projects);
    await navigated;
    // Not `whenStable()`: a resource's read in flight keeps the app unstable until it is answered.
    const answered = async () => {
      await settle();
      harness.fixture.detectChanges();
      await settle();
      harness.fixture.detectChanges();
      await settle();
      // The request names its project, so its repositories are read once it is answered.
      for (const call of http.match(`/githost/api/projects/${project.slug}/repositories`)) {
        call.flush(
          githostGoldenMaster(
            'a project with repository rows, asked for by its slug',
            'listProjectRepositoryRecords',
          ),
        );
        await settle();
        harness.fixture.detectChanges();
      }
    };
    await answered();
    return { element: harness.routeNativeElement as HTMLElement, answered };
  }

  /** The read of the one request, through its project, by the reference the URL names. */
  const read = (ref: string) => http.expectOne(`/release/api/release-requests/${ref}`);

  it('reads a request by its logical id, alone, and names it so', async () => {
    expect(request.qualifiedId).toMatch(/-rr-\d+$/);
    const { element, answered } = await render(request.qualifiedId);
    read(request.qualifiedId).flush(recorded);
    await answered();
    expect(element.textContent).toContain(request.qualifiedId);
    // The head names what the request carries by its source branches, main left out.
    expect(heading(element)).toEqual(expectedHeading(request));
    expect(notFound(element)?.classList.contains('hidden')).toBe(true);
    expect(failure(element).classList.contains('hidden')).toBe(true);
    // The project's whole list is never read: the request's own answer names its repository.
    expect(http.match(`/release/api/release-requests?project=${project.slug}`)).toHaveLength(0);
    // ...and the reads after it are addressed by the request's logical id and its project.
    http.expectOne(releaseUrl(request, '/commits'));
  });

  it('opens an old link with the uuid, names it by its logical id and reads on by that', async () => {
    // No answer names a request by its uuid any more; an old link still does.
    const uuid = '00000000-0000-4000-8000-000000000011';
    const { element, answered } = await render(uuid);
    read(uuid).flush(recorded);
    await answered();
    expect(element.textContent).toContain(request.qualifiedId);
    http.expectOne(releaseUrl(request, '/commits'));
  });

  it('says so when the project has no such request, without claiming it is not open', async () => {
    const { element, answered } = await render('no-such-request');
    read('no-such-request').flush(null, { status: 404, statusText: 'Not Found' });
    await answered();
    const note = notFound(element)!;
    expect(note.classList.contains('hidden')).toBe(false);
    expect(note.textContent).toContain('no-such-request');
    expect(element.textContent).not.toContain('open or recently finalized');
    expect(failure(element).classList.contains('hidden')).toBe(true);
    expect(element.querySelector('ui-spinner')?.classList.contains('hidden')).toBe(true);
  });

  it('says the request could not be read, and reads it again on Retry', async () => {
    const { element, answered } = await render(request.qualifiedId);
    read(request.qualifiedId).flush(null, { status: 500, statusText: 'Server Error' });
    await answered();
    expect(failure(element).classList.contains('hidden')).toBe(false);
    expect(failure(element).textContent).toContain('This release request could not be read.');
    expect(notFound(element)?.classList.contains('hidden')).toBe(true);
    failure(element).querySelector('button')!.click();
    await answered();
    read(request.qualifiedId).flush(recorded);
    await answered();
    expect(failure(element).classList.contains('hidden')).toBe(true);
    expect(heading(element)).toEqual(expectedHeading(request));
  });

  describe('folded again after its release failed (qits-3929)', () => {
    const REFOLDED = 'a release request folded again after its release failed';
    /** qits-release's recording of the request's folds: the current one, then the one that failed. */
    const builds = releaseGoldenMasters.body<{
      currentFoldSha: string;
      folds: { foldSha: string; current: boolean; phases: object[] }[];
    }>(REFOLDED, 'getReleaseRequestBuilds');
    const current = builds.folds.find((fold) => fold.current)!;
    /**
     * Derived from the recorded request: folded onto the builds recording's current fold, its
     * pipeline that fold's phases (QA passed, PUBLISH pending), as qits-release now scopes them.
     */
    const refolded = {
      request: {
        ...request,
        state: 'FOLDED',
        mergedSha: builds.currentFoldSha,
        pipeline: { ...request.pipeline, phases: current.phases },
      },
    };
    const BUILDS = releaseUrl(request, '/builds');

    it('the Overview shows the current fold only: no earlier fold’s FAILED, no builds read', async () => {
      expect(builds.folds.some((fold) => !fold.current)).toBe(true);
      const { element, answered } = await render(request.qualifiedId);
      read(request.qualifiedId).flush(refolded);
      await answered();
      const lifecycle = element.querySelector('app-release-lifecycle') as HTMLElement;
      expect(lifecycle).toBeTruthy();
      const publish = lifecycle.querySelector('#check-phase-PUBLISH') as HTMLElement;
      expect(publish.querySelector('ui-chip')?.textContent?.trim()).toBe('pending');
      const chips = Array.from(lifecycle.querySelectorAll('ui-chip')).map((chip) =>
        chip.textContent?.trim(),
      );
      expect(chips).not.toContain('failed');
      expect(element.textContent).not.toContain('Main moved since the fold');
      // The overview never reads the folds' history, so nothing of an earlier fold can leak in.
      expect(http.match(BUILDS)).toHaveLength(0);
      expect(element.querySelector('app-release-builds')).toBeNull();
    });

    it('the Builds tab reads the folds and lists them, the current one first', async () => {
      const { element, answered } = await render(request.qualifiedId, 'builds');
      read(request.qualifiedId).flush(refolded);
      await answered();
      expect(element.querySelector('app-release-lifecycle')).toBeNull();
      http.expectOne(BUILDS).flush(builds);
      await answered();
      const folds = Array.from(element.querySelectorAll('[data-fold]'));
      expect(folds).toHaveLength(builds.folds.length);
      expect(folds[0].querySelector('[data-current]')).not.toBeNull();
      expect(folds[1].querySelector('[data-current]')).toBeNull();
      expect(folds[1].textContent).toContain('failed');
      expect(folds[1].textContent).toContain('Main moved since the fold');
      const tab = element.querySelector('nav[aria-label="Release request views"] a[aria-current]');
      expect(tab?.textContent?.trim()).toBe('Builds');
    });
  });

  describe('the tests its running step ran (qits-5228)', () => {
    const counted = releaseGoldenMasters.body<{ request: ReleaseRequestDto }>(
      'a release request whose running build step counted failed tests',
      'getProjectReleaseRequest',
    );
    const steps = releaseGoldenMasters.body<ProjectReleaseSteps>(
      'a release request whose running build step counted a part of its tests',
      'listProjectReleaseSteps',
    );
    const ref = counted.request.qualifiedId;
    const STEPS_URL = '/release/api/steps';
    const count = (element: HTMLElement, within = '[data-placement]') =>
      element.querySelector(`${within} [data-count]`)?.textContent?.trim();
    /** The poll's read, answered with step 104 running at `run` tests. */
    const answerPoll = (run: number) => {
      const poll = http.expectOne((call) => call.url.split('?')[0] === STEPS_URL);
      const [running] = steps.steps!;
      poll.flush({ ...steps, steps: [{ ...running, tests: { ...running.tests, run } }] });
      return poll.request.urlWithParams;
    };
    /** Answers what the page reads after the request with an error. */
    const refuseRest = () => {
      for (const call of http.match(() => true)) {
        call.flush(null, { status: 500, statusText: 'Server Error' });
      }
    };

    beforeEach(() => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }));
    afterEach(() => vi.useRealTimers());

    it('shows the count beside the step, and reads its running steps alone for a newer one', async () => {
      const { element, answered } = await render(ref);
      read(ref).flush(counted);
      await answered();
      refuseRest();
      await answered();
      expect(count(element)).toBe('1812 / ~4019, 2 failed');
      vi.advanceTimersByTime(STEP_TESTS_POLL_MS);
      await settle();
      expect(answerPoll(2000)).toBe(
        `${STEPS_URL}?project=${counted.request.projectSlug}&request=${ref}&state=RUNNING`,
      );
      await answered();
      expect(count(element)).toBe('2000 / ~4019');
      // Neither the request nor anything that follows it was read again.
      expect(http.match(() => true)).toHaveLength(0);
    });

    it('stops while the page is hidden', async () => {
      const { answered } = await render(ref);
      read(ref).flush(counted);
      await answered();
      refuseRest();
      await answered();
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      try {
        document.dispatchEvent(new Event('visibilitychange'));
        await answered();
        vi.advanceTimersByTime(3 * STEP_TESTS_POLL_MS);
        await settle();
        expect(http.match(() => true)).toHaveLength(0);
      } finally {
        delete (document as { visibilityState?: string }).visibilityState;
      }
    });

    it('reads nothing without a running step', async () => {
      const { element, answered } = await render(request.qualifiedId);
      read(request.qualifiedId).flush(recorded);
      await answered();
      refuseRest();
      await answered();
      expect(element.querySelector('ui-test-count')).toBeNull();
      vi.advanceTimersByTime(3 * STEP_TESTS_POLL_MS);
      await settle();
      expect(http.match(() => true)).toHaveLength(0);
    });

    it('shows the newer count on the Builds tab too, without reading the builds again', async () => {
      const { element, answered } = await render(ref, 'builds');
      read(ref).flush(counted);
      await answered();
      const builds = releaseGoldenMasters.body<ReleaseBuilds>(
        'a release request folded again after its release failed',
        'getReleaseRequestBuilds',
      );
      // Derived from the recording: its step 104 (build/npm test) still runs.
      const step = builds.folds![0].pipelines![0].jobs![1].steps![0];
      expect(step.id).toBe(104);
      step.state = 'RUNNING';
      http.expectOne(releaseUrl(counted.request, '/builds')).flush(builds);
      refuseRest();
      await answered();
      vi.advanceTimersByTime(STEP_TESTS_POLL_MS);
      await settle();
      answerPoll(2000);
      await answered();
      expect(count(element, 'app-worktree-run')).toBe('2000 / ~4019');
      expect(http.match(() => true)).toHaveLength(0);
    });
  });

  describe('a step’s terminal output (qits-4008)', () => {
    const building = releaseGoldenMasters.body<{ request: ReleaseRequestDto }>(
      'a mirrored release request building on release memory',
      'getReleaseRequest',
    ).request;
    const failedState = 'a mirrored release request whose build failed';
    const failed = releaseGoldenMasters.body<{ request: ReleaseRequestDto }>(
      failedState,
      'getReleaseRequest',
    ).request;

    it('links the step the request runs now to its page', async () => {
      const { element, answered } = await render(request.qualifiedId);
      read(request.qualifiedId).flush({
        request: { ...request, state: 'FOLDED', placement: building.placement },
      });
      await answered();
      const now = element.querySelector<HTMLAnchorElement>('a[data-now]');
      expect(now?.getAttribute('href')).toBe(`/releases/builds/${building.placement!.stepRunId}`);
      expect(now?.textContent).toContain(`runs ${building.placement!.phase}/`);
    });

    it('opens the failing step’s output on a red build, with a link to the step', async () => {
      const { element, answered } = await render(request.qualifiedId);
      read(request.qualifiedId).flush({
        request: { ...request, state: 'REJECTED', buildVerdict: failed.buildVerdict },
      });
      await answered();
      const panel = element.querySelector<HTMLDetailsElement>('details[data-failed-step]')!;
      expect(panel.open).toBe(true);
      const id = failed.buildVerdict!.stepRunId;
      expect(panel.querySelector('[data-failed-step-link]')?.getAttribute('href')).toBe(
        `/releases/builds/${id}`,
      );
      http
        .expectOne(releaseUrl(request, `/steps/${id}/log`))
        .flush(releaseGoldenMasters.body(failedState, 'getReleaseRequestStepLog'));
      await answered();
      expect(panel.querySelector('[data-log]')?.textContent).toContain('Killed');
      // Closed, it stays closed while the request is read again.
      panel.open = false;
      panel.dispatchEvent(new Event('toggle'));
      await answered();
      expect(panel.open).toBe(false);
    });

    it('shows no step output while the build is not red', async () => {
      const { element, answered } = await render(request.qualifiedId);
      read(request.qualifiedId).flush({
        request: { ...request, buildVerdict: { ...failed.buildVerdict!, state: 'GREEN' } },
      });
      await answered();
      expect(element.querySelector('[data-failed-step]')).toBeNull();
    });

    it('names what failed in a red build, under the step and on its build gate (qits-4026)', async () => {
      // The answer qits-release gives from qits-4026 on: what the failed step's log names.
      const failures = [
        {
          kind: 'TEST' as const,
          name: 'internal/httpkit TestSendFileStallTimeout',
          lines: ['httpkit_test.go:227: the stalled download was not ended'],
        },
      ];
      const detail = `build/build and test failed: it exited with 1; 1 test failed:\n- ${failures[0].name}\n    ${failures[0].lines[0]}`;
      const { element, answered } = await render(request.qualifiedId);
      read(request.qualifiedId).flush({
        request: {
          ...request,
          state: 'REJECTED',
          buildVerdict: { ...failed.buildVerdict!, reason: 'TEST', detail, failures },
          qualityGates: failed.qualityGates!.map((gate) =>
            gate.kind === 'ci'
              ? { ...gate, detail: `The build of a1b2c3d4e5 failed (TEST): ${detail}`, failures }
              : gate,
          ),
        },
      });
      await answered();
      const panel = element.querySelector<HTMLDetailsElement>('details[data-failed-step]')!;
      const listed = panel.querySelector('[data-failed-step-failures]');
      expect(listed?.textContent).toContain('internal/httpkit TestSendFileStallTimeout');
      expect(listed?.textContent).toContain('the stalled download was not ended');
      const gate = [...element.querySelectorAll<HTMLElement>('ui-failure-list')].filter(
        (list) => !panel.contains(list),
      );
      expect(gate).toHaveLength(1);
      expect(gate[0].textContent).toContain('internal/httpkit TestSendFileStallTimeout');
      // The gate's detail keeps its first line: the list below it is the rest.
      const row = gate[0].parentElement!;
      expect(row.textContent).toContain('The build of a1b2c3d4e5 failed (TEST)');
      expect(row.textContent?.match(/TestSendFileStallTimeout/g)).toHaveLength(1);
    });

    it('lists nothing under the step from an answer that names no failure', async () => {
      const { element, answered } = await render(request.qualifiedId);
      read(request.qualifiedId).flush({
        request: { ...request, state: 'REJECTED', buildVerdict: failed.buildVerdict },
      });
      await answered();
      expect(element.querySelector('[data-failed-step]')).not.toBeNull();
      expect(element.querySelector('ui-failure-list')).toBeNull();
    });
  });

  describe('what a request carries and who asked (qits-1673)', () => {
    /** The facts' "asked by" line. */
    const askedBy = (element: HTMLElement) =>
      element.querySelector('[data-participants]')?.textContent?.replace(/\s+/g, ' ').trim();

    it('names each item, its work item linked, and everyone who asked', async () => {
      // Derived from the recording: a ticket's branch and a plain one beside main, two participants.
      const carrying = {
        request: {
          ...request,
          participantDetails: [
            { name: 'agent@qits', agentId: null },
            { name: 'dev', agentId: null },
          ],
          sources: [
            mainSource(),
            branchSource('ticket/qits-1673'),
            branchSource('bump/contract-service'),
          ],
        },
      };
      const { element, answered } = await render(request.qualifiedId);
      read(request.qualifiedId).flush(carrying);
      await answered();
      const items = Array.from(element.querySelectorAll('h1 [data-item]'));
      expect(items).toHaveLength(2);
      const linked = items[0].querySelector('qits-work-ref[data-work-item]')!;
      expect(linked.textContent?.trim()).toBe('qits-1673');
      linked.querySelector<HTMLButtonElement>('button.qits-work-ref')!.click();
      TestBed.tick();
      expect(linked.querySelector('a.qits-work-ref-link')?.getAttribute('href')).toBe(
        '/work/detail/qits-1673',
      );
      expect(items[1].querySelector('[data-work-item]')).toBeNull();
      expect(items[1].textContent?.trim()).toBe('bump/contract-service');
      expect(askedBy(element)).toBe('asked by agent@qits, dev');
    });

    it('says nobody where the answer names no participants', async () => {
      // An explicit fixture: the recording itself carries a participant from 2026.1028.230057 on,
      // so relying on it bare would make this test track the pin rather than the "nobody asked"
      // case it means to cover.
      const nobody = { request: { ...request, participantDetails: [] } };
      const { element, answered } = await render(request.qualifiedId);
      read(request.qualifiedId).flush(nobody);
      await answered();
      expect(askedBy(element)).toBe('asked by —');
    });

    it('is a plain "Release request" when it names no sources', async () => {
      // Derived from the recording: participants empty, no sources.
      const bare = { request: { ...request, participantDetails: [], sources: [] } };
      const { element, answered } = await render(request.qualifiedId);
      read(request.qualifiedId).flush(bare);
      await answered();
      expect(element.querySelector('h1')?.textContent?.trim()).toBe('Release request');
      expect(askedBy(element)).toBe('asked by —');
    });
  });

  it('links the agent that asked, moved, approved and held, after one read (qits-5274)', async () => {
    const agent = workspacesGoldenMaster('a running standing agent', 'getAgent');
    const { agentId } = agent;
    const token = (n: number) => `tok-project-agent-contract-developer-${n}`;
    const at = '2026-01-01T00:00:00Z';
    // Derived from the recordings: qits-release records no request on which an agent did all this.
    const acted: ReleaseRequest = {
      ...request,
      participantDetails: [
        { name: 'a-person', agentId: null },
        { name: token(1), agentId },
      ],
      sourceMoves: [
        { ...recordedMove().from.sourceMoves[0], movedBy: token(2), movedByAgentId: agentId },
      ],
      deployHold: true,
      deployHoldBy: token(3),
      deployHoldByAgentId: agentId,
      deployHoldAt: at,
      approvalRequired: true,
      approvalState: 'APPROVED',
      approvedBy: token(4),
      approvedByAgentId: agentId,
      approvedAt: at,
      approvalNote: 'Fine.',
      approvalRequirements: [
        manualReview({
          satisfied: true,
          satisfiedBy: {
            approver: token(4),
            approverAgentId: agentId,
            roles: ['agent'],
            at,
            kind: 'SHA',
            mergedSha: request.mergedSha!,
          },
        }),
      ],
    };
    const { element, answered } = await render(request.qualifiedId);
    read(request.qualifiedId).flush({ request: acted });
    await answered();
    for (const call of http.match((r) => r.url.endsWith('/approval-eligibility'))) {
      call.flush({ eligibility: { eligibleRequirementIds: [] } });
    }
    const text = (selector: string) =>
      element.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
    expect(text('[data-participants]')).toBe(`asked by a-person, ${token(1)}`);
    http.expectOne(`/workspaces/api/agents/${agentId}`).flush(agent);
    await answered();
    expect(text('[data-participants]')).toBe('asked by a-person, developer');
    expect(text('[data-source-move]')).toContain('by developer');
    expect(text('[data-deploy-hold-byline]')).toMatch(/^switched on by developer \S/);
    expect(text('[data-decision]')).toMatch(/^Approved by developer, .+ — “Fine\.”$/);
    expect(text('[data-requirement]')).toContain('Satisfied by developer (agent)');
    const triggers = [...element.querySelectorAll<HTMLButtonElement>('app-agent-name button')];
    expect(triggers).toHaveLength(5);
    expect(new Set(triggers.map((trigger) => trigger.textContent?.trim()))).toEqual(
      new Set(['developer']),
    );
    expect(element.querySelectorAll('app-agent-name a')).toHaveLength(0);
    // Opening one trigger mounts its popover with the link to `/agents/:agentId`.
    triggers[0].click();
    await answered();
    for (const active of http.match('/workspaces/api/agents?state=ACTIVE')) {
      active.flush({ agents: [] });
    }
    await answered();
    for (const detail of http.match(`/workspaces/api/agents/${agentId}`)) {
      detail.flush(agent);
    }
    await answered();
    const popoverLink = element.querySelector<HTMLAnchorElement>('app-agent-name a');
    expect(popoverLink?.getAttribute('href')).toBe(`/agents/${agentId}`);
  });

  describe('the soft feature freeze (epic qits-1580)', () => {
    /** rr-2, queued behind rr-1, as its project answers it by rr-2's logical id. */
    const queued = { request: queuedRequest() };
    /** rr-1, frozen at 3 of 3 counted branches with rr-2 queued behind it: the same `{ request }`. */
    const frozen = { request: frozenRequest() };

    const related = (element: HTMLElement, text: string) =>
      Array.from(element.querySelectorAll('span')).find((span) => span.textContent?.includes(text));

    it('says a queued request’s freeze and links the request it waits behind', async () => {
      const ref = queued.request.qualifiedId;
      const { element, answered } = await render(ref);
      read(ref).flush(queued);
      await answered();
      expect(element.textContent).toContain(
        'feature freeze: 1 of 3 counted branches · threshold from platform',
      );
      const behind = related(element, 'queued behind')!;
      expect(behind.textContent?.replace(/\s+/g, ' ').trim()).toBe(
        `queued behind ${frozen.request.qualifiedId}`,
      );
      const trigger = behind.querySelector<HTMLButtonElement>('qits-rr-ref button.qits-rr-ref')!;
      expect(trigger.textContent).toBe(frozen.request.qualifiedId);
      trigger.click();
      await answered();
      expect(
        behind
          .querySelector<HTMLAnchorElement>('qits-rr-ref a.qits-rr-ref-link')
          ?.getAttribute('href'),
      ).toBe(`/releases/requests/${frozen.request.qualifiedId}`);
      expect(related(element, 'next:')).toBeUndefined();
    });

    it('says a frozen request is frozen and links the request queued behind it', async () => {
      const ref = frozen.request.qualifiedId;
      const { element, answered } = await render(ref);
      read(ref).flush(frozen);
      await answered();
      expect(element.textContent).toContain(
        'feature freeze: 3 of 3 counted branches · frozen · threshold from platform',
      );
      const next = related(element, 'next:')!;
      expect(next.textContent?.replace(/\s+/g, ' ').trim()).toBe(
        `next: ${queued.request.qualifiedId}`,
      );
      const trigger = next.querySelector<HTMLButtonElement>('qits-rr-ref button.qits-rr-ref')!;
      expect(trigger.textContent).toBe(queued.request.qualifiedId);
      trigger.click();
      await answered();
      expect(
        next
          .querySelector<HTMLAnchorElement>('qits-rr-ref a.qits-rr-ref-link')
          ?.getAttribute('href'),
      ).toBe(`/releases/requests/${queued.request.qualifiedId}`);
      expect(related(element, 'queued behind')).toBeUndefined();
    });

    it('says the freeze is off, and which level switched it off', async () => {
      const ref = frozen.request.qualifiedId;
      const { element, answered } = await render(ref);
      // A repository whose own threshold is 0.
      read(ref).flush({
        request: frozenRequest({
          featureFreeze: { features: 3, threshold: 0, frozen: false, source: 'REPOSITORY' },
        }),
      });
      await answered();
      expect(element.textContent).toContain('feature freeze: off (repository)');
    });
  });

  describe('moved sources (qits-1665)', () => {
    /** The recorded move of `ticket/qits-13` out of rr-1 into rr-2, queued behind it. */
    const { from, to } = recordedMove();

    it('lists each move: the branch, from and to linked, who moved it, why and when', async () => {
      const { element, answered } = await render(to.qualifiedId);
      read(to.qualifiedId).flush({ request: to });
      await answered();
      const section = element.querySelector('[aria-labelledby="source-moves"]')!;
      const line = section.querySelector('[data-source-move]')!;
      // One span per part, laid out with a gap: read them one by one.
      expect(
        [...line.children].map((part) => part.textContent?.replace(/\s+/g, ' ').trim()),
      ).toEqual([
        'ticket/qits-13',
        `${from.qualifiedId} → ${to.qualifiedId}`,
        'by a-person',
        expect.any(String),
        'It waits for its migration to be reviewed.',
      ]);
      const refs = [...line.querySelectorAll('qits-rr-ref')];
      expect(refs.map((ref) => ref.querySelector('button.qits-rr-ref')?.textContent)).toEqual([
        from.qualifiedId,
        to.qualifiedId,
      ]);
      const hrefs: (string | null | undefined)[] = [];
      for (const ref of refs) {
        ref.querySelector<HTMLButtonElement>('button.qits-rr-ref')!.click();
        await answered();
        hrefs.push(
          ref.querySelector<HTMLAnchorElement>('a.qits-rr-ref-link')?.getAttribute('href'),
        );
      }
      expect(hrefs).toEqual([
        `/releases/requests/${from.qualifiedId}`,
        `/releases/requests/${to.qualifiedId}`,
      ]);
    });

    it('lists nothing on an answer without moves', async () => {
      const { element, answered } = await render(to.qualifiedId);
      read(to.qualifiedId).flush({ request: queuedRequest() });
      await answered();
      expect(element.querySelector('[aria-labelledby="source-moves"]')).toBeNull();
    });
  });

  describe('approval requirements (epic qits-1038)', () => {
    /** The request awaiting a person's approval, with `approvalRequirements` as given. */
    const awaiting = (approvalRequirements: ApprovalRequirement[] = [manualReview()]) => ({
      request: requestAwaitingApproval({ approvalRequirements }),
    });

    const MANUAL_REVIEW = manualReview({
      reason: 'The repository asks a person to review every release',
    });

    const APPROVED = {
      approver: 'agent-7',
      approverAgentId: null,
      roles: ['agent'],
      at: '2026-01-01T00:00:00Z',
      kind: 'SHA' as const,
      mergedSha: requestAwaitingApproval().mergedSha!,
    };

    const SCREENSHOTS = manualReview({
      id: 'automation:screenshot-baselines',
      reason: 'Screenshot baselines changed',
      admits: ['agent', 'person'],
      detail: ['src/app/__screenshots__/home.png'],
      satisfied: true,
      satisfiedBy: APPROVED,
    });

    const CONTRACT = manualReview({
      id: 'contract:shop',
      reason: 'The published contract changed',
      admits: ['person', 'agent@shop'],
      excludesAuthors: true,
    });

    const buttons = (element: HTMLElement) =>
      Array.from(element.querySelectorAll('app-release-approval button')).map((b) =>
        b.textContent?.trim(),
      );

    const headerApprovalButtons = (element: HTMLElement) =>
      Array.from(element.querySelectorAll('app-release-approval-actions button')).map((b) =>
        b.textContent?.trim(),
      );

    /** The page with `body` read, and the eligibility read it made (if any). */
    async function shownWith(body: { request: ReleaseRequest }) {
      const page = await render(request.qualifiedId);
      read(request.qualifiedId).flush(body);
      await page.answered();
      const eligibility = () => http.match(releaseUrl(body.request, '/approval-eligibility'));
      return { ...page, eligibility };
    }

    it('draws one line per requirement: reason, roles, detail, satisfied by or open', async () => {
      const { element, eligibility, answered } = await shownWith(
        awaiting([MANUAL_REVIEW, SCREENSHOTS, CONTRACT]),
      );
      eligibility()[0].flush({
        eligibility: { viewer: 'dana', heldRoles: ['person'], eligibleRequirementIds: [] },
      });
      await answered();
      const lines = Array.from(element.querySelectorAll('[data-requirement]'));
      expect(lines.map((line) => line.getAttribute('data-requirement'))).toEqual([
        'manual-review',
        'automation:screenshot-baselines',
        'contract:shop',
      ]);
      const [manual, screenshots, contract] = lines.map((line) => line.textContent ?? '');
      expect(manual).toContain('The repository asks a person to review every release');
      expect(manual).toContain('May be approved by a person or an admin agent');
      expect(manual).toContain('Open');
      expect(manual).not.toContain('authors');
      expect(screenshots).toContain('an agent of this project, a person or an admin agent');
      // The changed pictures are a link to them, not a list of paths (qits-5227).
      expect(screenshots).not.toContain('src/app/__screenshots__/home.png');
      expect(lines[1].querySelector('a')?.textContent).toContain('Look at the changed screenshots');
      expect(screenshots).toContain('Satisfied by agent-7');
      expect(screenshots).toContain('(agent)');
      expect(contract).toContain('a person, an admin agent or an agent of shop');
      expect(contract).toContain('not the request’s authors, except a person or an admin agent');
    });

    it("draws qits-release's list detail as one line per path, and an empty list as none (qits-3755)", async () => {
      const CONFIG = manualReview({
        id: 'config-directory',
        reason: 'changes .config/qits/, which decides how the repository releases',
        detail: ['.config/qits/release-steps.yml', '.config/qits/release.yml'],
      });
      const { element, eligibility, answered } = await shownWith(
        awaiting([CONFIG, { ...MANUAL_REVIEW, detail: [] }]),
      );
      eligibility()[0].flush({ eligibility: { eligibleRequirementIds: [] } });
      await answered();
      const config = element.querySelector('[data-requirement="config-directory"]')!;
      expect(
        Array.from(config.querySelectorAll('[aria-label="Detail"] li')).map((li) =>
          li.textContent?.trim(),
        ),
      ).toEqual(['.config/qits/release-steps.yml', '.config/qits/release.yml']);
      const manual = element.querySelector('[data-requirement="manual-review"]')!;
      expect(manual.querySelector('[aria-label="Detail"]')).toBeNull();
    });

    it('offers header Approve group (Commit / Request) and lifecycle Decline when eligible', async () => {
      const { element, eligibility, answered } = await shownWith(awaiting([MANUAL_REVIEW]));
      eligibility()[0].flush({
        eligibility: { heldRoles: ['person'], eligibleRequirementIds: ['manual-review'] },
      });
      await answered();
      expect(
        element.querySelector('app-release-approval-actions [role="group"][aria-label="Approve"]'),
      ).not.toBeNull();
      expect(headerApprovalButtons(element)).toEqual(['Commit', 'Request']);
      expect(buttons(element)).toEqual(['Decline release']);
      expect(element.querySelectorAll('app-release-approval input[type="radio"]')).toHaveLength(0);
    });

    it('offers Decline in lifecycle and header approval toggles when viewer satisfies an already-satisfied requirement', async () => {
      const { element, eligibility, answered } = await shownWith(
        awaiting([MANUAL_REVIEW, SCREENSHOTS]),
      );
      eligibility()[0].flush({
        eligibility: {
          heldRoles: ['agent'],
          eligibleRequirementIds: ['automation:screenshot-baselines'],
        },
      });
      await answered();
      expect(buttons(element)).toEqual(['Decline release']);
      expect(headerApprovalButtons(element)).toEqual(['Commit', 'Request']);
    });

    it('offers neither, and says why, when the viewer may satisfy none', async () => {
      const { element, eligibility, answered } = await shownWith(awaiting([CONTRACT]));
      eligibility()[0].flush({
        eligibility: { viewer: 'agent-1', heldRoles: ['agent'], eligibleRequirementIds: [] },
      });
      await answered();
      expect(buttons(element)).toEqual([]);
      expect(headerApprovalButtons(element)).toEqual([]);
      expect(element.querySelector('app-release-approval')?.textContent).toContain(
        'You hold none of the roles',
      );
    });

    it('offers Decline and header approvals, as before, when the eligibility read fails (an older service)', async () => {
      const { element, eligibility, answered } = await shownWith(awaiting([MANUAL_REVIEW]));
      eligibility()[0].flush(null, { status: 404, statusText: 'Not Found' });
      await answered();
      expect(buttons(element)).toEqual(['Decline release']);
      expect(headerApprovalButtons(element)).toEqual(['Commit', 'Request']);
    });

    it('reads the ids under `eligibility`, never at the top of the answer', async () => {
      // The door wraps its answer: a flat body names no eligibility, so it is drawn as before
      // rather than as "you hold none of the roles".
      const { element, eligibility, answered } = await shownWith(awaiting([MANUAL_REVIEW]));
      eligibility()[0].flush({ eligibleRequirementIds: [] });
      await answered();
      expect(buttons(element)).toEqual(['Decline release']);
      expect(element.querySelector('app-release-approval')?.textContent).not.toContain(
        'You hold none of the roles',
      );
    });

    it('reads eligibility and shows header pre-approval toggles even without requirements (qits-6100)', async () => {
      const { element, eligibility, answered } = await shownWith(awaiting([]));
      const calls = eligibility();
      expect(calls).toHaveLength(1);
      calls[0].flush({
        eligibility: { heldRoles: ['person'], eligibleRequirementIds: [] },
      });
      await answered();
      expect(element.querySelector('[data-requirement]')).toBeNull();
      expect(buttons(element)).toEqual(['Decline release']);
      expect(headerApprovalButtons(element)).toEqual(['Commit', 'Request']);
    });

    describe('header dual approval toggles and revocation (qits-6100, qits-6163)', () => {
      it('approves fold hiding Request, revokes to restore both, approves whole request hiding Commit, and revokes', async () => {
        const body = awaiting([MANUAL_REVIEW]);
        const { element, eligibility, answered } = await shownWith(body);
        eligibility()[0].flush({
          eligibility: { heldRoles: ['person'], eligibleRequirementIds: ['manual-review'] },
        });
        await answered();

        const foldBtn = () =>
          element.querySelector<HTMLButtonElement>(
            'app-release-approval-actions button[data-approval-action="fold"]',
          );
        const reqBtn = () =>
          element.querySelector<HTMLButtonElement>(
            'app-release-approval-actions button[data-approval-action="request"]',
          );

        expect(foldBtn()!.getAttribute('aria-pressed')).toBe('false');
        expect(reqBtn()!.getAttribute('aria-pressed')).toBe('false');

        // Single-click Commit sends kind: 'SHA' and hides Request
        foldBtn()!.click();
        await settle();
        const [shaCall] = http.match(releaseUrl(body.request, '/approve'));
        expect(shaCall.request.method).toBe('POST');
        expect(shaCall.request.body).toEqual({
          mergedSha: body.request.mergedSha,
          kind: 'SHA',
        });
        shaCall.flush({
          request: {
            ...body.request,
            state: 'READY',
            approvalState: 'APPROVED',
            approvedKind: 'SHA',
          },
        });
        await answered();
        expect(foldBtn()!.getAttribute('aria-pressed')).toBe('true');
        expect(reqBtn()).toBeNull();

        // Clicking active Commit revokes via DELETE and restores both buttons
        foldBtn()!.click();
        await settle();
        const [revokeFoldCall] = http.match(releaseUrl(body.request, '/approve'));
        expect(revokeFoldCall.request.method).toBe('DELETE');
        revokeFoldCall.flush({
          request: {
            ...body.request,
            state: 'FOLDED',
            approvalState: 'WAITING',
            approvedKind: null,
          },
        });
        await answered();
        expect(foldBtn()!.getAttribute('aria-pressed')).toBe('false');
        expect(reqBtn()!.getAttribute('aria-pressed')).toBe('false');

        // Clicking Request approves REQUEST and hides Commit
        reqBtn()!.click();
        await settle();
        const [reqCall] = http.match(releaseUrl(body.request, '/approve'));
        expect(reqCall.request.method).toBe('POST');
        expect(reqCall.request.body).toEqual({
          mergedSha: body.request.mergedSha,
          kind: 'REQUEST',
        });
        reqCall.flush({
          request: {
            ...body.request,
            state: 'READY',
            approvalState: 'APPROVED',
            approvedKind: 'REQUEST',
          },
        });
        await answered();
        expect(foldBtn()).toBeNull();
        expect(reqBtn()!.getAttribute('aria-pressed')).toBe('true');

        // Clicking active Request revokes via DELETE and restores both buttons
        reqBtn()!.click();
        await settle();
        const [revokeReqCall] = http.match(releaseUrl(body.request, '/approve'));
        expect(revokeReqCall.request.method).toBe('DELETE');
        revokeReqCall.flush({
          request: {
            ...body.request,
            state: 'FOLDED',
            approvalState: 'WAITING',
            approvedKind: null,
          },
        });
        await answered();
        expect(foldBtn()).not.toBeNull();
        expect(foldBtn()!.getAttribute('aria-pressed')).toBe('false');
        expect(reqBtn()!.getAttribute('aria-pressed')).toBe('false');
      });

      it('names the kind of each approval, and marks one carried from an earlier fold', async () => {
        const fold = awaiting().request.mergedSha!;
        const earlier = 'abcdef1234567890abcdef1234567890abcdef12';
        const satisfied = (id: string, kind: 'SHA' | 'REQUEST', mergedSha: string) => ({
          ...SCREENSHOTS,
          id,
          satisfiedBy: { ...APPROVED, kind, mergedSha },
        });
        const { element, eligibility, answered } = await shownWith(
          awaiting([
            satisfied('this-fold', 'SHA', fold),
            satisfied('here', 'REQUEST', fold),
            satisfied('carried', 'REQUEST', earlier),
          ]),
        );
        eligibility()[0].flush({ eligibility: { eligibleRequirementIds: [] } });
        await answered();
        const line = (id: string) => element.querySelector(`[data-requirement="${id}"]`)!;
        const kind = (id: string) =>
          line(id).querySelector('[data-approval-kind]')?.textContent?.trim();
        const carried = (id: string) =>
          line(id).querySelector('[data-approval-carried]')?.textContent?.replace(/\s+/g, ' ');
        expect(kind('this-fold')).toBe(', for this fold');
        expect(kind('here')).toBe(', for the whole request');
        expect(kind('carried')).toBe(', for the whole request');
        expect(carried('this-fold')).toBeUndefined();
        expect(carried('here')).toBeUndefined();
        expect(carried('carried')).toBe(', carried from fold abcdef1');
      });
    });
  });

  describe('upstream override (epic qits-897)', () => {
    /** What the service sends on a 403 from the override door: only a person may decide. */
    const ONLY_A_PERSON = 'Only a person may make this decision; an agent or a service may not.';

    /** The state qits-release recorded a request in while one upstream request holds it. */
    const WAITING_STATE = 'a release request waiting for an upstream request';
    /** The state whose override of that upstream qits-release recorded. */
    const HELD_STATE = 'a release request held by an upstream request';

    /** The upstream request holding this one, as the gate's check names it. */
    const UPSTREAM = 'csl-rr-1';
    /** The gate's detail while the upstream holds it (`upstream.go`). */
    const WAITING = `Waiting for upstream releases: ${UPSTREAM}.`;
    /** The gate's detail once a-person overrode the upstream (`upstream.go`). */
    const OVERRIDDEN = `Overridden: ${UPSTREAM} (a-person).`;

    /** A request as qits-release answers it, its read and its override alike, as recorded. */
    type Body = OverrideReleaseRequestUpstreamResponse & {
      request: ReleaseRequestDto & { qualifiedId: string };
    };

    /** The recorded request, PENDING before QA on its upstream-in-flight gate (`QualityGateView`). */
    const waiting = () => releaseGoldenMasters.body<Body>(WAITING_STATE, 'getReleaseRequest');

    /** The recorded answer to overriding that upstream: the gate PASSED, naming who overrode. */
    const overridden = () =>
      releaseGoldenMasters.body<Body>(HELD_STATE, 'overrideReleaseRequestUpstream');

    /**
     * The overridden answer with the upstream gone from the gate's checks: the request held by no
     * upstream. No recording holds that state, hence the one edit.
     */
    const unheld = () => {
      const body = structuredClone(overridden());
      body.request.qualityGates = body.request.qualityGates?.map((gate) =>
        gate.kind === 'upstream-in-flight' ? { ...gate, checks: [] } : gate,
      );
      return body;
    };

    /** The page with `body` read. */
    async function shownWith(body: Body) {
      const page = await render(body.request.qualifiedId);
      read(body.request.qualifiedId).flush(body);
      await page.answered();
      const overrides = () => http.match(releaseUrl(body.request, '/upstream-overrides'));
      const button = () =>
        Array.from(page.element.querySelectorAll('app-upstream-override button')).find((b) =>
          /override/i.test(b.textContent ?? ''),
        ) as HTMLButtonElement | undefined;
      /** The check's row of the upstream gate, by the upstream's qualified id. */
      const check = (name: string) =>
        Array.from(page.element.querySelectorAll('li li')).find(
          (li) => li.querySelector('qits-rr-ref button.qits-rr-ref')?.textContent?.trim() === name,
        ) as HTMLElement | undefined;
      return { ...page, request: body.request, overrides, button, check };
    }

    /** Types a note, presses Override twice, and answers the override with `answer`. */
    async function override(
      shown: Awaited<ReturnType<typeof shownWith>>,
      answer: (call: ReturnType<typeof http.match>[number]) => void,
    ) {
      const input = shown.element.querySelector('app-upstream-override input') as HTMLInputElement;
      input.value = '  The service change is docs only.  ';
      input.dispatchEvent(new Event('input'));
      shown.button()!.click();
      await shown.answered();
      expect(shown.button()?.textContent?.trim()).toBe('Confirm override?');
      expect(shown.overrides()).toHaveLength(0);
      shown.button()!.click();
      await settle();
      const [call] = shown.overrides();
      expect(call.request.method).toBe('POST');
      expect(call.request.body).toEqual({
        upstreamRequestId: UPSTREAM,
        note: 'The service change is docs only.',
      });
      answer(call);
      await shown.answered();
    }

    it('names each upstream of the PENDING upstream-in-flight gate, and offers Override there only', async () => {
      const { element, check, answered } = await shownWith(waiting());
      expect(element.textContent).toContain(WAITING);
      expect(element.querySelectorAll('app-upstream-override')).toHaveLength(1);
      const upstreamRow = check(UPSTREAM);
      expect(upstreamRow).toBeDefined();
      expect(upstreamRow!.querySelector('app-upstream-override')).not.toBeNull();
      const trigger = upstreamRow!.querySelector<HTMLButtonElement>(
        'qits-rr-ref button.qits-rr-ref',
      )!;
      trigger.click();
      await answered();
      expect(
        upstreamRow!
          .querySelector<HTMLAnchorElement>('qits-rr-ref a.qits-rr-ref-link')
          ?.getAttribute('href'),
      ).toBe(`/releases/requests/${UPSTREAM}`);
    });

    it('offers no Override once the upstream-in-flight gate PASSED, and says who overrode', async () => {
      const { element, check } = await shownWith(overridden());
      expect(element.textContent).toContain(OVERRIDDEN);
      expect(check(UPSTREAM)).toBeDefined();
      expect(element.querySelector('app-upstream-override')).toBeNull();
    });

    it('offers no Override while the request is held by no upstream', async () => {
      const { element } = await shownWith(unheld());
      expect(element.querySelector('app-upstream-override')).toBeNull();
    });

    it('posts the upstream and the note on the second press, and shows the gate overridden', async () => {
      const shown = await shownWith(waiting());
      await override(shown, (call) => call.flush(overridden()));
      expect(shown.element.textContent).toContain(OVERRIDDEN);
      expect(shown.element.textContent).not.toContain(WAITING);
      expect(shown.check(UPSTREAM)?.querySelector('app-upstream-override')).toBeNull();
    });

    it('shows the service’s sentence on a 403', async () => {
      const shown = await shownWith(waiting());
      await override(shown, (call) =>
        call.flush({ message: ONLY_A_PERSON }, { status: 403, statusText: 'Forbidden' }),
      );
      const alert = shown.element.querySelector('app-upstream-override [role="alert"]');
      expect(alert?.textContent?.trim()).toBe(ONLY_A_PERSON);
      expect(shown.button()?.textContent?.trim()).toBe('Override');
    });

    it('says the upstream is no longer building on a 409, and reads the request again', async () => {
      const shown = await shownWith(waiting());
      await override(shown, (call) =>
        call.flush({ message: 'The override is moot' }, { status: 409, statusText: 'Conflict' }),
      );
      // The upstream finished: the gate holds no one any more.
      read(shown.request.qualifiedId).flush(unheld());
      await shown.answered();
      expect(shown.element.querySelector('app-upstream-override')).toBeNull();
      expect(shown.element.textContent).toContain(
        `The upstream is no longer building (${UPSTREAM}).`,
      );
    });
  });

  describe('staleness (qits-1270)', () => {
    /** The page with its request read, and the live stream it opened. */
    async function shown() {
      const page = await render(request.qualifiedId);
      read(request.qualifiedId).flush(recorded);
      await page.answered();
      // The stream opens once its subscriptions have settled.
      await new Promise((resolve) => setTimeout(resolve, REOPEN_DEBOUNCE_MS + 50));
      const source = sources.filter((s) => s.readyState !== 2).at(-1)!;
      return { ...page, source };
    }

    /** Lets a burst's debounce pass, then the generated client's awaits. */
    async function after(push: () => void) {
      vi.useFakeTimers();
      push();
      vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
      vi.useRealTimers();
      await settle();
    }

    afterEach(() => vi.useRealTimers());

    it('subscribes to the release request events on the one stream', async () => {
      const { source } = await shown();
      expect(decodeURIComponent(source.url)).toContain('ReleaseRequestStateChanged');
    });

    it('reads the request again after an event that names it', async () => {
      const { source, answered } = await shown();
      await after(() =>
        source.push('ReleaseRequestStateChanged', {
          projectId: project.slug,
          releaseRequestQualifiedId: request.qualifiedId,
          previousState: 'RELEASED',
          state: 'FINALIZED',
        }),
      );
      read(request.qualifiedId).flush(recorded);
      await answered();
    });

    it('reads the commits again for a new fold, the old fold’s taken off, and for no other change', async () => {
      const { element, source, answered } = await shown();
      const commits = () => http.match(releaseUrl(request, '/commits'));
      const label = () =>
        [...element.querySelectorAll('nav[aria-label="Release request views"] a')]
          .find((a) => a.textContent?.includes('Commits'))
          ?.textContent?.trim();
      const answer = releaseGoldenMasters.body<{ commits: object[] }>(
        'a folded release request with two branches',
        'listReleaseRequestCommits',
      );
      commits()[0].flush(answer);
      await answered();
      expect(label()).toBe(`Commits${answer.commits.length}`);
      const moved = async (change: object) => {
        await after(() =>
          source.push('ReleaseRequestChanged', {
            releaseRequestQualifiedId: request.qualifiedId,
          }),
        );
        read(request.qualifiedId).flush({ request: { ...request, ...change } });
        await answered();
        return commits().length;
      };
      expect(await moved({ priority: 'HIGH' })).toBe(0);
      expect(await moved({ mergedSha: 'f01d000000000000000000000000000000000009' })).toBe(1);
      expect(label()).toBe('Commits');
    });

    it('reads nothing after an event about another request of the project', async () => {
      const { source } = await shown();
      await after(() =>
        source.push('ReleaseRequestStateChanged', {
          projectId: project.slug,
          releaseRequestQualifiedId: 'another-rr-1',
          state: 'FINALIZED',
        }),
      );
      expect(http.match(`/release/api/release-requests/${request.qualifiedId}`)).toHaveLength(0);
    });

    it('reads the request again after an event about one of its threads, and no other’s (qits-3668)', async () => {
      const { source, answered } = await shown();
      await after(() =>
        source.push('ReleaseRequestThreadCommented', {
          projectId: project.slug,
          releaseRequestQualifiedId: 'another-rr-1',
        }),
      );
      expect(http.match(`/release/api/release-requests/${request.qualifiedId}`)).toHaveLength(0);
      await after(() =>
        source.push('ReleaseRequestThreadCommented', {
          projectId: project.slug,
          releaseRequestQualifiedId: request.qualifiedId,
        }),
      );
      read(request.qualifiedId).flush(recorded);
      await answered();
      // On the overview the threads are not read, before or after the event.
      expect(http.match((r) => r.url.split('?')[0].endsWith('/threads'))).toHaveLength(0);
    });
  });

  describe('review threads (qits-3668)', () => {
    const THREADED = 'a release request with a review thread';
    /** The recorded request, open, with one thread unresolved and nothing else to approve. */
    const open = (detail: readonly string[]) => ({
      request: {
        ...request,
        state: 'PENDING',
        version: null,
        approvalRequired: true,
        approvalState: 'WAITING',
        approvalRequirements: [
          {
            id: 'threads-resolved',
            reason: 'unresolved review threads',
            admits: ['person', 'desk'],
            excludesAuthors: false,
            detail,
            satisfied: detail.length === 0,
            satisfiedBy: null,
          },
        ],
      },
    });
    const ONE = open(['thread 00000000-0000-4000-8000-000000000031 at src/app.go:3-4: Why?']);
    const base = releaseUrl(request, '').split('?')[0];
    const threadsRead = () => http.match((r) => r.urlWithParams.startsWith(`${base}/threads`));
    const tabOf = (element: HTMLElement) =>
      [...element.querySelectorAll('nav[aria-label="Release request views"] a')]
        .find((a) => a.textContent?.includes('Comments'))
        ?.textContent?.trim();

    it.each([[undefined], ['builds'], ['commits'], ['reports']])(
      'are not read on the tab %s, where the count comes from the request',
      async (tab) => {
        const { element, answered } = await render(request.qualifiedId, tab);
        read(request.qualifiedId).flush(ONE);
        await answered();
        expect(threadsRead()).toHaveLength(0);
        expect(tabOf(element)).toBe('Comments1');
      },
    );

    it.each([['comments'], ['changes']])('are read once, whole, on the tab %s', async (tab) => {
      const { answered } = await render(request.qualifiedId, tab);
      read(request.qualifiedId).flush(ONE);
      await answered();
      const reads = threadsRead();
      expect(reads.map((r) => r.request.urlWithParams)).toEqual([
        releaseUrl(request, '/threads', { includeRead: 'true' }),
      ]);
      reads[0].flush(releaseGoldenMasters.body(THREADED, 'listReleaseRequestThreads'));
      await answered();
      expect(threadsRead()).toHaveLength(0);
    });

    it('show on the Comments tab, and a resolve reads the request again', async () => {
      const { element, answered } = await render(request.qualifiedId, 'comments');
      read(request.qualifiedId).flush(ONE);
      await answered();
      threadsRead()[0].flush(releaseGoldenMasters.body(THREADED, 'listReleaseRequestThreads'));
      await answered();
      const thread = element.querySelector('app-release-thread')!;
      expect(thread.textContent).toContain('src/app.go:3-4');
      [...thread.querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'Resolve')!
        .click();
      await answered();
      http
        .expectOne((r) => r.method === 'PUT' && r.url.split('?')[0].endsWith('/resolved'))
        .flush(releaseGoldenMasters.body(THREADED, 'setReleaseRequestThreadResolved'));
      await answered();
      expect(thread.querySelector('[data-resolution]')).not.toBeNull();
      read(request.qualifiedId).flush(open([]));
      await answered();
      expect(tabOf(element)).toBe('Comments');
      expect(threadsRead()).toHaveLength(0);
    });

    it('are read again after an event about them while their tab is open', async () => {
      const { answered } = await render(request.qualifiedId, 'comments');
      read(request.qualifiedId).flush(ONE);
      await answered();
      const threads = releaseGoldenMasters.body(THREADED, 'listReleaseRequestThreads') as object;
      threadsRead()[0].flush(threads);
      await answered();
      await new Promise((resolve) => setTimeout(resolve, REOPEN_DEBOUNCE_MS + 50));
      const source = sources.filter((s) => s.readyState !== 2).at(-1)!;
      expect(decodeURIComponent(source.url)).toContain('ReleaseRequestThreadResolved');
      vi.useFakeTimers();
      source.push('ReleaseRequestThreadResolved', {
        releaseRequestQualifiedId: request.qualifiedId,
        resolved: true,
      });
      vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
      vi.useRealTimers();
      await settle();
      const again = threadsRead();
      expect(again).toHaveLength(1);
      again[0].flush(threads);
      read(request.qualifiedId).flush(ONE);
      await answered();
    });

    it('hold the approval back: neither button in lifecycle, header approve disabled, and a link to the Comments tab', async () => {
      const { element, answered } = await render(request.qualifiedId);
      read(request.qualifiedId).flush(ONE);
      await answered();
      http.expectOne(releaseUrl(request, '/approval-eligibility')).flush({
        eligibility: { heldRoles: ['person'], eligibleRequirementIds: ['threads-resolved'] },
      });
      await answered();
      const approval = element.querySelector('app-release-approval')!;
      expect(approval.querySelectorAll('button')).toHaveLength(0);
      expect(approval.textContent).toContain('Resolve the review threads first');
      const headerButtons = Array.from(
        element.querySelectorAll<HTMLButtonElement>('app-release-approval-actions button'),
      );
      expect(headerButtons).toHaveLength(2);
      expect(headerButtons.every((b) => b.disabled)).toBe(true);
      expect(headerButtons.every((b) => b.title.includes('Resolve the review threads first'))).toBe(
        true,
      );
      const panel = element.querySelector('[data-requirement="threads-resolved"]')!;
      expect(panel.querySelector('a')?.getAttribute('href')).toContain(
        '?tab=comments#thread-00000000-0000-4000-8000-000000000031',
      );
    });
  });
});
