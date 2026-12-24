import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { client as githostClient } from '../../../api/githost/client.gen';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { client as releaseClient } from '../../../api/release/client.gen';
import { client as systemClient } from '../../../api/system/client.gen';
import {
  DomainEvents,
  EVENT_SOURCE,
  REOPEN_DEBOUNCE_MS,
  type EventSourceLike,
} from '$core/events/domain-events';
import { REFRESH_DEBOUNCE_MS } from '$core/events/refresh-on';
import type {
  ReleaseAutomationsAnswer,
  ReleaseRequest,
} from '$core/release-requests/release-request.consumes';
import { goldenMaster } from '../../../../testing/golden-masters';
import {
  recordedAutomations,
  recordedRequest,
  releaseRequest,
} from '../../../../testing/release-request';
import { releaseUrl } from '../../../../testing/release-url';
import { ReleaseRequestView } from './release-request-view';

/** Runs the effects a read starts on, then the generated client's few awaits. */
const settle = () => {
  TestBed.tick();
  return new Promise((resolve) => setTimeout(resolve));
};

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

/**
 * What the request's page shows of the answers qits-release gives today (qits-5158): the
 * automations by their own door, what the request carries by its sources, and the verdicts in
 * words. Every answer is qits-release's own recording.
 */
describe('ReleaseRequestView', () => {
  let http: HttpTestingController;
  let sources: FakeSource[];
  const projects = goldenMaster('a project exists', 'listProjects');
  const project = projects.entries[0].project;

  beforeEach(() => {
    sources = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'projects/:slug/releases/requests/:requestId', component: ReleaseRequestView },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(githostClient),
        provideHeyApiClient(releaseClient),
        provideHeyApiClient(systemClient),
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
    vi.useRealTimers();
    // The reads this spec does not look at: an error for each until none is left.
    for (let round = 0; round < 5; round++) {
      for (const call of http.match(() => true)) {
        call.flush(null, { status: 500, statusText: 'Server Error' });
      }
      await settle();
    }
    http.verify();
  });

  /** The page of `request`, its request answered; `tab` its `?tab=`. */
  async function open(request: ReleaseRequest, tab = '') {
    const harness = await RouterTestingHarness.create();
    const navigated = harness.navigateByUrl(
      `/projects/${project.slug}/releases/requests/${request.qualifiedId}${tab && `?tab=${tab}`}`,
    );
    await settle();
    http.expectOne('/projects/api/projects').flush(projects);
    await navigated;
    const answered = async () => {
      for (let round = 0; round < 2; round++) {
        await settle();
        harness.fixture.detectChanges();
      }
      await settle();
    };
    await answered();
    const read = () =>
      http.expectOne(
        `/release/api/projects/${project.slug}/release-requests/${request.qualifiedId}`,
      );
    read().flush({ request });
    await answered();
    const element = harness.routeNativeElement as HTMLElement;
    /** The reads of the automations on their way. */
    const automations = () => http.match(releaseUrl(request, '/automations'));
    const step = () => element.querySelector<HTMLElement>('#check-automations')!;
    const words = (node: Element | null) => node?.textContent?.replace(/\s+/g, ' ').trim();
    /** Pushes one event on the live stream and lets its debounce pass. */
    const push = async (name: string, payload: object) => {
      await new Promise((resolve) => setTimeout(resolve, REOPEN_DEBOUNCE_MS + 50));
      const source = sources.filter((s) => s.readyState !== 2).at(-1)!;
      vi.useFakeTimers();
      source.push(name, payload);
      vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
      vi.useRealTimers();
      await settle();
    };
    return { element, answered, read, automations, step, words, push };
  }

  const pending = recordedRequest('a mirrored release request whose automation runs');
  /** The recorded automations, as those of `pending`'s fold. */
  const answer = (
    overrides: Partial<ReleaseAutomationsAnswer['automations'][number]> = {},
  ): ReleaseAutomationsAnswer => ({
    foldSha: pending.mergedSha,
    automations: recordedAutomations().automations.map((row) => ({ ...row, ...overrides })),
  });

  describe('the automations', () => {
    it('shows their gate until they are read, then each with its state', async () => {
      const { automations, answered, step, words } = await open(pending);
      expect(words(step())).toBe('AutomationspendingWaiting for: screenshot-baselines.');
      const [read] = automations();
      read.flush(answer());
      await answered();
      const row = step().querySelector('app-release-automations li')!;
      expect(words(row)).toContain('CLI tapes');
      expect(words(row)).toContain('failed: The tapes differ from the recorded ones.');
      expect(words(row)).toContain('Re-run');
      expect(automations()).toHaveLength(0);
    });

    it('shows their gate when they cannot be read, and never "none apply"', async () => {
      const { automations, answered, step, words } = await open(pending);
      automations()[0].flush(null, { status: 503, statusText: 'Service Unavailable' });
      await answered();
      expect(words(step())).toBe('AutomationspendingWaiting for: screenshot-baselines.');
      expect(step().querySelector('app-release-automations')).toBeNull();
    });

    it('says none apply when every one does not', async () => {
      const passed = releaseRequest();
      const { automations, answered, step, words } = await open(passed);
      automations()[0].flush({
        ...answer({ state: 'NOT_APPLICABLE' }),
        foldSha: passed.mergedSha,
      });
      await answered();
      expect(words(step())).toContain('none apply');
      expect(words(step())).toContain('not applicable');
    });

    it('reads them again after an event about them, with their gate, and for no other request', async () => {
      const { automations, answered, push, read, step, words } = await open(pending);
      automations()[0].flush(answer({ state: 'RUNNING', detail: null }));
      await answered();
      await push('ReleaseRequestAutomationChanged', { releaseRequestQualifiedId: 'other-rr-1' });
      expect(automations()).toHaveLength(0);
      await push('ReleaseRequestAutomationChanged', {
        releaseRequestQualifiedId: pending.qualifiedId,
        state: 'FAILED',
      });
      read().flush({ request: pending });
      automations()[0].flush(answer());
      await answered();
      expect(words(step())).toContain('failed: The tapes differ from the recorded ones.');
    });

    it('reads them again for a new fold, and shows none of the old one’s', async () => {
      const { automations, answered, push, read, step } = await open(pending);
      automations()[0].flush(answer());
      await answered();
      await push('ReleaseRequestStepChanged', { releaseRequestQualifiedId: pending.qualifiedId });
      expect(automations()).toHaveLength(0);
      read().flush({ request: { ...pending, mergedSha: 'f01d00000000000000000000000000000009' } });
      await answered();
      expect(step().querySelector('app-release-automations')).toBeNull();
      expect(automations()).toHaveLength(1);
    });

    it('reads them again after a re-run', async () => {
      const { automations, answered, step } = await open(pending);
      automations()[0].flush(answer());
      await answered();
      step().querySelector<HTMLButtonElement>('app-release-automations li button')!.click();
      await settle();
      http
        .expectOne(releaseUrl(pending, '/automations/cli-tapes/runs'))
        .flush({}, { status: 202, statusText: 'Accepted' });
      await answered();
      expect(automations()).toHaveLength(1);
    });

    it('are read on the overview alone', async () => {
      const { automations } = await open(pending, 'commits');
      expect(automations()).toHaveLength(0);
    });
  });

  it('gives a rejected request’s verdict in words, never an object', async () => {
    const { element, words } = await open(
      recordedRequest('a mirrored release request whose build failed'),
    );
    const lifecycle = words(element.querySelector('app-release-lifecycle'));
    expect(lifecycle).toContain('build/npm test failed: The kernel stopped the step');
    expect(element.textContent).not.toContain('[object Object]');
  });

  it('names what the request carries by its branches, a work item linked', async () => {
    const [main, ticket] = releaseRequest().sources;
    const { element, words } = await open(
      releaseRequest({ sources: [main, ticket, { ...ticket, name: 'maintenance/dependencies' }] }),
    );
    const items = [...element.querySelectorAll('h1 [data-item]')];
    expect(items.map(words)).toEqual(['qits-12', 'maintenance/dependencies']);
    expect(items.map((item) => item.querySelector('a')?.getAttribute('href') ?? null)).toEqual([
      `/projects/${project.slug}/work/detail/qits-12`,
      null,
    ]);
  });

  it.each([
    ['REJECTED', true, true],
    ['FOLDED', true, false],
    ['REJECTED', false, false],
  ])(
    'a %s request with automatic %s says nobody is watching: %s',
    async (state, automatic, says) => {
      const { element } = await open(releaseRequest({ state, automatic }));
      expect(element.textContent?.includes('nobody watching')).toBe(says);
    },
  );
});
