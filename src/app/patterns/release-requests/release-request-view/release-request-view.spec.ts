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
import { LIVE_GRACE_MS } from '$core/events/live-stream';
import { REFRESH_DEBOUNCE_MS } from '$core/events/refresh-on';
import type {
  ReleaseAutomationsAnswer,
  ReleaseRequest,
} from '$core/release-requests/release-request.consumes';
import { goldenMaster } from '../../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../../testing/live-release';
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
          { path: 'projects/:slug/releases/requests/:requestId', component: ReleaseRequestView },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(githostClient),
        provideHeyApiClient(releaseClient),
        provideHeyApiClient(systemClient),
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

  describe('the live stream of the request (qits-5566)', () => {
    beforeEach(() => (streams.exist = true));

    const DOORS = /\/release-requests\/[^/]+(\/automations|\/steps|\/checkout)?(\?|$)/;
    const rows = (request: ReleaseRequest, automations = answer().automations) => [
      { kind: 'request', id: request.qualifiedId, row: request },
      ...automations.map((row) => ({ kind: 'automation', id: row.kind, row })),
    ];

    /** The page of `pending`, its stream opened and not a word said. */
    async function stream() {
      const harness = await RouterTestingHarness.create();
      const navigated = harness.navigateByUrl(
        `/projects/${project.slug}/releases/requests/${pending.qualifiedId}`,
      );
      await settle();
      http.expectOne('/projects/api/projects').flush(projects);
      await navigated;
      const drawn = async () => {
        for (let round = 0; round < 3; round++) {
          await settle();
          harness.fixture.detectChanges();
        }
      };
      await drawn();
      const element = harness.routeNativeElement as HTMLElement;
      const text = () => element.textContent?.replace(/\s+/g, ' ') ?? '';
      const doors = () => http.match(({ urlWithParams }) => DOORS.test(urlWithParams));
      const source = () => streams.open(`request=${pending.qualifiedId}`).at(-1)!;
      return { drawn, text, doors, source, element };
    }

    it('draws the request and its automations from it, reads neither door, and follows its rows', async () => {
      const { drawn, text, doors, source, element } = await stream();
      expect(doors()).toHaveLength(0);
      source().tell(...rows(pending), { kind: 'ready' });
      await drawn();
      expect(text()).toContain(pending.qualifiedId);
      expect(element.querySelectorAll('app-release-automations li')).toHaveLength(
        answer().automations.length,
      );
      const [first] = answer().automations;
      source().tell({
        kind: 'automation',
        id: first.kind,
        row: { ...first, state: 'FAILED', detail: 'told by the stream' },
      });
      source().tell({ kind: 'lease', id: '1', row: {} });
      await drawn();
      expect(text()).toContain('told by the stream');
      source().tell({ kind: 'automation', id: first.kind, gone: true });
      await drawn();
      expect(text()).not.toContain('told by the stream');
      expect(doors()).toHaveLength(0);
    });

    it('keeps what it shows while the stream is opened again', async () => {
      const { drawn, text, doors, source } = await stream();
      source().tell(...rows(pending), { kind: 'ready' });
      await drawn();
      const before = text();
      vi.useFakeTimers();
      source().fail();
      vi.advanceTimersByTime(3_000);
      vi.useRealTimers();
      await drawn();
      expect(text()).toBe(before);
      source().tell(...rows(pending));
      await drawn();
      expect(text()).toBe(before);
      source().tell({ kind: 'ready' });
      await drawn();
      expect(text()).toBe(before);
      expect(doors()).toHaveLength(0);
    });

    it('reads the doors when an older qits-release has no stream', async () => {
      const { drawn, text, doors, source } = await stream();
      source().fail(404);
      await drawn();
      const [read, ...others] = doors();
      expect(others).toHaveLength(0);
      read.flush({ request: pending });
      await drawn();
      expect(text()).toContain(pending.qualifiedId);
      const [automations] = doors();
      expect(automations.request.url).toContain('/automations');
      automations.flush(answer());
    });

    it('reads the doors once when the stream does not come back', async () => {
      const { drawn, text, doors, source } = await stream();
      source().tell(...rows(pending), { kind: 'ready' });
      await drawn();
      vi.useFakeTimers();
      source().fail();
      vi.advanceTimersByTime(LIVE_GRACE_MS);
      vi.useRealTimers();
      await drawn();
      expect(text()).toContain(pending.qualifiedId);
      expect(doors()).toHaveLength(2);
    });
  });

  /** An event naming `request`, which reads it again. */
  const changed = (request: ReleaseRequest) => ({
    releaseRequestQualifiedId: request.qualifiedId,
  });

  describe('a read again that fails (qits-5166)', () => {
    it('keeps what it shows with a note and Retry, and drops the note once a read answers', async () => {
      const { element, answered, push, read, words } = await open(pending);
      const note = () => element.querySelector<HTMLElement>('[data-stale-read]');
      expect(note()).toBeNull();
      await push('ReleaseRequestChanged', changed(pending));
      read().flush(null, { status: 500, statusText: 'Server Error' });
      await answered();
      expect(note()?.getAttribute('role')).toBe('status');
      expect(words(note())).toMatch(
        /^This page shows the request as last read at \d\d:\d\d:\d\d UTC; reading it again failed \(500\)\. Retry$/,
      );
      // What it showed stays.
      expect(element.querySelector('app-release-lifecycle')).not.toBeNull();
      expect(element.querySelector('ui-load-failure')?.classList).toContain('hidden');
      note()!.querySelector('button')!.click();
      await settle();
      read().flush({ request: pending });
      await answered();
      expect(note()).toBeNull();
    });
  });

  describe('the upstream-in-flight gate (qits-5166)', () => {
    /** The recorded request PENDING before QA, held by its one upstream, csl-rr-1. */
    const waiting = recordedRequest('a release request waiting for an upstream request');

    /** `waiting` with its upstream gate changed, as qits-release answers it in other moments. */
    const gated = (gate: Partial<ReleaseRequest['qualityGates'][number]>): ReleaseRequest => ({
      ...waiting,
      qualityGates: waiting.qualityGates.map((entry) =>
        entry.kind === 'upstream-in-flight' ? { ...entry, ...gate } : entry,
      ),
    });

    /** Held by csl-rr-1 and csd-rr-4: no recording holds two upstreams. */
    const heldByTwo = gated({ checks: ['csl-rr-1', 'csd-rr-4'] });

    /** The read of another request of the project, by its qualified id. */
    const upstreamRead = (qualifiedId: string) =>
      http.expectOne(`/release/api/projects/${project.slug}/release-requests/${qualifiedId}`);

    const departures = (element: HTMLElement) =>
      [...element.querySelectorAll('[data-departure]')].map((line) => line.textContent?.trim());

    it('says once, above two Override offers, that each lifts one upstream only', async () => {
      const { element, words } = await open(heldByTwo);
      expect(element.querySelectorAll('app-upstream-override')).toHaveLength(2);
      expect(words(element.querySelector('[data-override-reach]'))).toBe(
        'An override lifts the hold for one upstream request only; the others still hold.',
      );
    });

    it('says nothing of it above one Override offer', async () => {
      const { element } = await open(waiting);
      expect(element.querySelectorAll('app-upstream-override')).toHaveLength(1);
      expect(element.querySelector('[data-override-reach]')).toBeNull();
    });

    it('says an upstream that stopped holding was released, from its own read', async () => {
      const { element, answered, push, read } = await open(waiting);
      expect(departures(element)).toEqual([]);
      await push('ReleaseRequestChanged', changed(waiting));
      read().flush({ request: gated({ state: 'PASSED', checks: [], detail: null }) });
      await answered();
      // The recorded released request, under the upstream's id.
      upstreamRead('csl-rr-1').flush({
        request: {
          ...recordedRequest('a released request whose deploy is held for a ticket'),
          qualifiedId: 'csl-rr-1',
        },
      });
      await answered();
      const step = element.querySelector('#check-gate-PRE_RUN_QA-UPSTREAM_IN_FLIGHT');
      expect(departures(element)).toEqual([
        'csl-rr-1 no longer holds this request: it was released.',
      ]);
      expect(step?.querySelector('[data-departure]')).not.toBeNull();
    });

    it('gives no reason when the upstream cannot be read', async () => {
      const { element, answered, push, read } = await open(waiting);
      await push('ReleaseRequestChanged', changed(waiting));
      read().flush({ request: gated({ state: 'PASSED', checks: [], detail: null }) });
      await answered();
      upstreamRead('csl-rr-1').flush(null, { status: 404, statusText: 'Not Found' });
      await answered();
      expect(departures(element)).toEqual(['csl-rr-1 no longer holds this request.']);
    });

    it('says an upstream overridden here was overridden, while another still holds', async () => {
      const { element, answered } = await open(heldByTwo);
      // The first offer, csl-rr-1's: pressed, then confirmed.
      const override = () =>
        [...element.querySelectorAll<HTMLButtonElement>('app-upstream-override button')].find(
          (button) => /override/i.test(button.textContent ?? ''),
        )!;
      override().click();
      await answered();
      override().click();
      await settle();
      http
        .expectOne(releaseUrl(heldByTwo, '/upstream-overrides'))
        .flush({ request: gated({ checks: ['csd-rr-4'] }) });
      await answered();
      expect(departures(element)).toEqual([
        'csl-rr-1 no longer holds this request: it was overridden.',
      ]);
      expect(element.querySelectorAll('app-upstream-override')).toHaveLength(1);
      expect(element.querySelector('[data-override-reach]')).toBeNull();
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

  it('names what the request carries by its branches, a work item linked in its own project', async () => {
    const [main, ticket] = releaseRequest().sources;
    const { element, words } = await open(
      releaseRequest({ sources: [main, ticket, { ...ticket, name: 'maintenance/dependencies' }] }),
    );
    const items = [...element.querySelectorAll('h1 [data-item]')];
    expect(items.map(words)).toEqual(['qits-12', 'maintenance/dependencies']);
    expect(items.map((item) => item.querySelector('a')?.getAttribute('href') ?? null)).toEqual([
      '/projects/qits/work/detail/qits-12',
      null,
    ]);
  });

  it.each([
    ['REJECTED', true, true],
    ['FOLDED', true, false],
    ['REJECTED', false, false],
  ] as const)(
    'a %s request with automatic %s says nobody is watching: %s',
    async (state, automatic, says) => {
      const { element } = await open(releaseRequest({ state, automatic }));
      expect(element.textContent?.includes('nobody watching')).toBe(says);
    },
  );
});
