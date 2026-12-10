import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { client as releaseClient } from '../../../api/release/client.gen';
import { client as systemClient } from '../../../api/system/client.gen';
import { provideHeyApiClient } from '../../../api/release/client/client.gen';
import {
  DomainEvents,
  EVENT_SOURCE,
  REOPEN_DEBOUNCE_MS,
  type EventSourceLike,
} from '$core/events/domain-events';
import { REFRESH_DEBOUNCE_MS } from '$core/events/refresh-on';
import {
  JAVA_REQUEST_ID,
  MIRROR_ID,
  releaseGoldenMasters as masters,
  REPO_ID,
  systemGoldenMasters,
} from '../../../../testing/golden-masters';
import { ShadowRelease } from './shadow-release';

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

const PAIRS = `/release/api/shadow/requests?repoId=${REPO_ID}`;
const MIRROR = `/release/api/repositories/${REPO_ID}/release-requests/${MIRROR_ID}`;
const TARGETS = '/system/api/targets';
const TARGETS_STATE = 'a connected target with leases';

/** The words of `node`: its text nodes, one space between them, whitespace folded. */
function words(node: Element | null | undefined): string {
  if (!node) return '';
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  for (let text = walker.nextNode(); text; text = walker.nextNode()) {
    const part = text.textContent?.replace(/\s+/g, ' ').trim();
    if (part) parts.push(part);
  }
  return parts.join(' ');
}

describe('ShadowRelease', () => {
  let http: HttpTestingController;
  let sources: FakeSource[];

  beforeEach(() => {
    sources = [];
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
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

  afterEach(() => http.verify());

  /** The panel of the recorded Java request, its pairs answered from `state`. */
  async function render(state: string) {
    const fixture = TestBed.createComponent(ShadowRelease);
    fixture.componentRef.setInput('javaId', JAVA_REQUEST_ID);
    fixture.componentRef.setInput('repoId', REPO_ID);
    fixture.detectChanges();
    await settle();
    http.expectOne(PAIRS).flush(masters.body(state, 'listShadowPairs'));
    const answered = async () => {
      await settle();
      fixture.detectChanges();
      await settle();
      fixture.detectChanges();
    };
    await answered();
    return { fixture, element: fixture.nativeElement as HTMLElement, answered };
  }

  /**
   * The panel of a mirrored request in `state`, its mirror and the targets answered, each recorded
   * target with `extra` (qits-3630: no pinned state records an upgrading target yet).
   */
  async function mirrored(state: string, extra: Record<string, unknown> = {}) {
    const rendered = await render(state);
    http.expectOne(MIRROR).flush(masters.body(state, 'getReleaseRequest'));
    const targets = systemGoldenMasters.body(TARGETS_STATE, 'listTargets') as object[];
    http.expectOne(TARGETS).flush(targets.map((target) => ({ ...target, ...extra })));
    await rendered.answered();
    return rendered;
  }

  const testId = (element: HTMLElement, id: string) =>
    element.querySelector(`[data-testid="${id}"]`);

  it('says a request the new service does not mirror is not mirrored, and reads nothing more', async () => {
    const { element } = await render('no mirrored release request');
    expect(words(testId(element, 'shadow-not-mirrored'))).toBe('Not mirrored.');
    expect(element.querySelector('table')).toBeNull();
  });

  it('says why the shadow run could not mirror a request', async () => {
    const { element } = await render('a release request the shadow run could not mirror');
    const detail = masters.body<{ pairs: { detail: string }[] }>(
      'a release request the shadow run could not mirror',
      'listShadowPairs',
    ).pairs[0].detail;
    expect(detail).toContain('has no short slug yet');
    expect(words(testId(element, 'shadow-not-mirrored'))).toBe(`Not mirrored. ${detail}`);
  });

  it('shows a volume still commissioning, with no target, and no steps yet', async () => {
    const { element } = await mirrored('a mirrored release request waiting for its volume');
    expect(element.textContent).toContain('csa-rr-1');
    expect(words(testId(element, 'shadow-volume'))).toBe(
      'commissioning on not placed yet qits-system did not hold the volume; it is asked again: no target has room for the volume',
    );
    expect(element.textContent).toContain('No worktree yet.');
    expect(element.textContent).toContain('No step has run on the fold yet.');
    expect(words(testId(element, 'shadow-verdict'))).toBe('pending');
  });

  it('shows a volume on an upgrading target as upgrading, not as not connected (qits-3630)', async () => {
    const { element } = await mirrored('a mirrored release request building on release memory', {
      connected: false,
      connectionState: 'UPGRADING',
    });
    expect(words(testId(element, 'shadow-volume'))).toBe('held on lab upgrading');
  });

  it('shows the volume on its named, connected target, the worktrees and the fold’s steps in order', async () => {
    const { element } = await mirrored('a mirrored release request building on release memory');
    expect(words(testId(element, 'shadow-volume'))).toBe('held on lab connected');
    const worktrees = Array.from(testId(element, 'shadow-worktrees')?.querySelectorAll('li') ?? []);
    expect(worktrees.map(words)).toEqual([
      'fold fold 00000000 build',
      'source ticket/qits-12 00000000 ready',
    ]);
    const rows = Array.from(element.querySelectorAll('tr[data-step]'));
    expect(rows.map((row) => row.getAttribute('data-step'))).toEqual([
      'checkout',
      'npm ci',
      'npm test',
      'submit reports',
    ]);
    const running = rows[2].querySelectorAll('td');
    expect(words(running[1])).toBe('running');
    expect(words(running[2])).toBe('2048 MB');
    expect(words(running[3])).toBe('lab');
    expect(words(rows[0].querySelectorAll('td')[2])).toBe('no lease');
    expect(words(rows[0].querySelectorAll('td')[4])).toBe('0s');
    expect(words(rows[3].querySelectorAll('td')[2])).toBe('–');
    expect(words(testId(element, 'shadow-verdict'))).toBe('pending');
    expect(element.textContent).toContain('The build is running.');
    // qits-3669: every fold has its four gates, each with its sentence.
    const gates = Array.from(testId(element, 'shadow-gates')?.querySelectorAll('li') ?? []);
    expect(gates.map(words)).toEqual([
      'Automations passed No automation is owed on this fold.',
      'Upstream releases passed No upstream release is in flight.',
      'Build pending Building a1b2c3d4e5.',
      'Approval pending Waits for the gates before it.',
    ]);
  });

  it('says a step waits for release memory', async () => {
    const { element } = await mirrored('a mirrored release request waiting for release memory');
    const rows = Array.from(element.querySelectorAll('tr[data-step]'));
    const waiting = rows[2].querySelectorAll('td');
    // qits-3669: its lease is queued at qits-system for a target with room: LEASED, not placed.
    expect(words(waiting[1])).toBe('leased');
    expect(words(waiting[2])).toBe('4096 MB');
    expect(words(waiting[3])).toBe('–');
    expect(words(waiting[4])).toBe('–');
    expect(element.textContent).toContain('Waiting for 4096 MB of release memory.');
  });

  it('shows a red verdict with its reason, the comparison, and a failed step’s stored log', async () => {
    const { fixture, element, answered } = await mirrored(
      'a mirrored release request whose build failed',
    );
    expect(words(testId(element, 'shadow-verdict'))).toBe('red');
    expect(element.textContent).toContain(
      '“npm test” was stopped because it used more than its 2048 MB.',
    );
    expect(words(testId(element, 'shadow-comparison'))).toBe(
      'Java flow: green after 8m 20s. New service: red after 4m 0s. The verdicts differ.',
    );
    const failed = element.querySelector('tr[data-step="npm test"] button') as HTMLButtonElement;
    expect(failed.textContent?.trim()).toBe('Show log');
    failed.click();
    fixture.detectChanges();
    await settle();
    http
      .expectOne(`${MIRROR}/steps/104/log`)
      .flush(
        masters.body('a mirrored release request whose build failed', 'getReleaseRequestStepLog'),
      );
    await answered();
    const log = testId(element, 'shadow-step-log');
    expect(log?.textContent).toContain('The last lines the service kept when the step failed.');
    expect(log?.querySelector('pre')?.textContent).toContain('Killed');
    // A stored tail is whole: nothing more to read.
    expect(log?.querySelector('button')).toBeNull();
    failed.click();
    fixture.detectChanges();
    expect(testId(element, 'shadow-step-log')).toBeNull();
  });

  it('reads a running step’s log page by page, and says when a read fails', async () => {
    const { fixture, element, answered } = await mirrored(
      'a mirrored release request building on release memory',
    );
    (element.querySelector('tr[data-step="npm test"] button') as HTMLButtonElement).click();
    fixture.detectChanges();
    await settle();
    http.expectOne(`${MIRROR}/steps/104/log`).flush({
      text: 'line 1\n',
      truncated: true,
      next: '2026-12-08T16:53:01Z',
      source: 'LEASE',
    });
    await answered();
    const more = testId(element, 'shadow-step-log')?.querySelector('button') as HTMLButtonElement;
    expect(more.textContent?.trim()).toBe('Show more');
    more.click();
    fixture.detectChanges();
    await settle();
    http
      .expectOne(`${MIRROR}/steps/104/log?after=${encodeURIComponent('2026-12-08T16:53:01Z')}`)
      .flush(null, { status: 503, statusText: 'Service Unavailable' });
    await answered();
    expect(testId(element, 'shadow-step-log')?.textContent).toContain(
      'The step’s log could not be read.',
    );
  });

  it('shows a blocked verdict with the step that cannot run', async () => {
    const { element } = await mirrored(
      'a mirrored release request blocked by a step it cannot run',
    );
    expect(words(testId(element, 'shadow-verdict'))).toBe('blocked');
    expect(element.textContent).toContain('“build image” cannot run here yet: Building images');
  });

  it('shows a green verdict and that both flows agree', async () => {
    const { element } = await mirrored('a mirrored release request with a green build');
    expect(words(testId(element, 'shadow-verdict'))).toBe('green');
    expect(words(testId(element, 'shadow-comparison'))).toBe(
      'Java flow: green after 8m 20s. New service: green after 5m 10s. The verdicts agree.',
    );
  });

  it('says a failed read in the panel, and reads again on Retry', async () => {
    const fixture = TestBed.createComponent(ShadowRelease);
    fixture.componentRef.setInput('javaId', JAVA_REQUEST_ID);
    fixture.componentRef.setInput('repoId', REPO_ID);
    fixture.detectChanges();
    await settle();
    http.expectOne(PAIRS).flush(null, { status: 500, statusText: 'Server Error' });
    await settle();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const failure = element.querySelector('ui-load-failure') as HTMLElement;
    expect(failure.classList.contains('hidden')).toBe(false);
    expect(failure.textContent).toContain('The new release service could not be read.');
    (failure.querySelector('button') as HTMLButtonElement).click();
    await settle();
    http.expectOne(PAIRS).flush(masters.body('no mirrored release request', 'listShadowPairs'));
    await settle();
    fixture.detectChanges();
    expect(failure.classList.contains('hidden')).toBe(true);
  });

  it('reads the mirror again after the new service’s event about it, and nothing for another', async () => {
    const { answered } = await mirrored('a mirrored release request building on release memory');
    await new Promise((resolve) => setTimeout(resolve, REOPEN_DEBOUNCE_MS + 50));
    const source = sources.at(-1);
    expect(source?.url).toContain('shadow.ReleaseRequestStepChanged');
    source?.push('shadow.ReleaseRequestStepChanged', { releaseRequestId: 'another' });
    source?.push('shadow.ReleaseRequestStepChanged', {
      releaseRequestId: MIRROR_ID,
      state: 'SUCCEEDED',
    });
    await new Promise((resolve) => setTimeout(resolve, REFRESH_DEBOUNCE_MS + 50));
    await answered();
    http
      .expectOne(MIRROR)
      .flush(masters.body('a mirrored release request with a green build', 'getReleaseRequest'));
    // The pair follows the same event (its verdict is the fold's).
    http
      .expectOne(PAIRS)
      .flush(masters.body('a mirrored release request with a green build', 'listShadowPairs'));
    await answered();
  });
});
