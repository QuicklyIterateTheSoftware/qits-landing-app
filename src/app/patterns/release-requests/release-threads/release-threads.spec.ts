import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/release/client/client.gen';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import type { ReviewThread, ReviewThreads } from '$core/release-requests/release-threads.consumes';
import { loadState } from '$core/resources/load-state';
import { provideQitsWorkBriefs } from '$core/work/work-briefs';
import { releaseGoldenMasters } from '../../../../testing/golden-masters';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { releaseRequest } from '../../../../testing/release-request';
import { resourceStub } from '../../../../testing/resource-stub';
import { testWorkLink } from '../../../../testing/work-link';
import { ReleaseThreadsView } from './release-threads';

const recorded = releaseGoldenMasters.body<{ threads: ReviewThread[] }>(
  'a release request with a review thread',
  'listReleaseRequestThreads',
).threads[0];
const REQUEST = releaseRequest({ state: 'PENDING' });

describe('ReleaseThreadsView', () => {
  let scrolled: Element[];

  beforeEach(() => {
    scrolled = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  function render(
    answer: ReviewThreads | Error | undefined,
    { request = REQUEST, fragment = null as string | null } = {},
  ) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
        provideTestPlatformOrigins(),
        testWorkLink,
        provideQitsWorkBriefs(async () => []),
        { provide: ActivatedRoute, useValue: { fragment: of(fragment) } },
      ],
    });
    const threads = resourceStub<ReviewThreads>(answer);
    const fixture = TestBed.createComponent(ReleaseThreadsView);
    fixture.componentRef.setInput('request', request);
    fixture.componentRef.setInput('threads', threads);
    fixture.componentRef.setInput('state', loadState(threads));
    fixture.detectChanges();
    TestBed.tick();
    const element = fixture.nativeElement as HTMLElement;
    const none = [...element.querySelectorAll('p')].find(
      (p) => p.textContent?.trim() === 'No comments yet',
    )!;
    return {
      element,
      threads,
      none: () => !none.classList.contains('hidden'),
      failed: () => !element.querySelector('ui-load-failure')!.classList.contains('hidden'),
      shown: () => [...element.querySelectorAll('app-release-thread')].map((thread) => thread.id),
      start: () => element.querySelector('app-release-thread-start'),
    };
  }

  const THREADS: ReviewThreads = {
    threads: [
      { ...recorded, id: 'resolved', resolved: true, startedAt: '2025-12-01T00:00:00Z' },
      { ...recorded, id: 'second', startedAt: '2026-01-02T00:00:00Z' },
      { ...recorded, id: 'first' },
    ],
  };

  it('lists the unresolved threads first, then the resolved, with a box for a new one', () => {
    const { shown, none, start, element } = render(THREADS);
    expect(shown()).toEqual(['thread-first', 'thread-second', 'thread-resolved']);
    expect(none()).toBe(false);
    expect(start()).not.toBeNull();
    expect(element.querySelectorAll('a[data-anchor]')).toHaveLength(3);
    expect(scrolled).toHaveLength(0);
  });

  it('says there are no comments yet', () => {
    const { shown, none, start } = render({ threads: [] });
    expect(shown()).toEqual([]);
    expect(none()).toBe(true);
    expect(start()).not.toBeNull();
  });

  it('says why the request takes no new comments in place of the box', () => {
    const { element, start, shown } = render(THREADS, {
      request: { ...REQUEST, state: 'FINALIZED', version: '2026.101.1' },
    });
    expect(start()).toBeNull();
    expect(element.querySelector('[data-closed]')?.textContent?.trim()).toBe(
      'This request was released as 2026.101.1, so it takes no new comments.',
    );
    expect(shown()).toHaveLength(3);
  });

  it('claims nothing while the read is on its way', () => {
    const { none, failed, start } = render(undefined);
    expect(none()).toBe(false);
    expect(failed()).toBe(false);
    expect(start()).toBeNull();
  });

  it('says the comments could not be read, and reads them again on Retry', () => {
    const { failed, none, element, threads } = render(new Error('500'));
    expect(failed()).toBe(true);
    expect(none()).toBe(false);
    element.querySelector<HTMLButtonElement>('ui-load-failure button')!.click();
    expect(threads.reloads()).toBe(1);
  });

  it('scrolls to the thread the fragment names, and outlines it', () => {
    const { element } = render(THREADS, { fragment: 'thread-second' });
    const target = element.querySelector('#thread-second')!;
    expect(scrolled).toEqual([target]);
    expect(target.classList.contains('ring-2')).toBe(true);
    expect(element.querySelector('#thread-first')!.classList.contains('ring-2')).toBe(false);
  });

  it('scrolls nowhere for a thread it does not hold', () => {
    render(THREADS, { fragment: 'thread-gone' });
    expect(scrolled).toHaveLength(0);
  });
});
