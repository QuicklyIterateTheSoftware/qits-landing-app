import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { EMPTY } from 'rxjs';
import { ProjectReleaseRequests } from '$core/projects/project-release-requests';
import type { ReleaseRequestEntry } from '$core/projects/projects.consumes';
import { client as releaseClient } from '../../api/release/client.gen';
import { provideHeyApiClient } from '../../api/release/client/client.gen';
import { listedRequest, releaseRequest } from '../../../testing/release-request';
import { ReleaseRequestPreviews } from './release-request-previews';

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('ReleaseRequestPreviews', () => {
  let http: HttpTestingController;

  function configure(
    options: {
      platform?: 'browser' | 'server';
      listed?: ReturnType<typeof signal<readonly ReleaseRequestEntry[]>>;
      withDomainEvents?: boolean;
    } = {},
  ) {
    const { platform = 'browser', listed, withDomainEvents = false } = options;
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: platform },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
        ...(withDomainEvents
          ? [{ provide: QITS_DOMAIN_EVENTS, useValue: { on: () => EMPTY } }]
          : []),
        ...(listed ? [{ provide: ProjectReleaseRequests, useValue: { requests: listed } }] : []),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    return TestBed.inject(ReleaseRequestPreviews);
  }

  afterEach(() => http.verify());

  it('starts idle and makes no HTTP calls until load() is called', () => {
    const previews = configure();
    expect(previews.stateOf('csa-rr-1')).toBe('idle');
    expect(previews.of('csa-rr-1')()).toBe('idle');
    http.expectNone(() => true);
  });

  it('resolves from live ProjectReleaseRequests case-insensitively with zero HTTP calls', () => {
    const entry = listedRequest({ qualifiedId: 'csa-rr-42', state: 'FOLDED' });
    const listed = signal<readonly ReleaseRequestEntry[]>([entry]);
    const previews = configure({ listed, withDomainEvents: true });

    const state = previews.of('  CSA-RR-42 ');
    expect(state()).toEqual({ status: 'loaded', request: entry });

    // load() is a no-op when already live-cached.
    previews.load('csa-rr-42');
    http.expectNone(() => true);

    // Live updates to ProjectReleaseRequests propagate reactively.
    const updated = { ...entry, state: 'READY' as const };
    listed.set([updated]);
    expect(state()).toEqual({ status: 'loaded', request: updated });
  });

  it('lazily fetches via getReleaseRequestByRef on load() and deduplicates in-flight & settled calls', async () => {
    const previews = configure();
    const request = releaseRequest({ qualifiedId: 'qlaka-rr-32' });
    const state = previews.of('qlaka-rr-32');

    expect(state()).toBe('idle');
    previews.load('qlaka-rr-32');
    expect(state()).toBe('loading');

    // Second call (and different casing) deduplicates while in flight.
    previews.load('QLAKA-RR-32');
    await settle();

    const call = http.expectOne('/release/api/release-requests/qlaka-rr-32');
    expect(call.request.method).toBe('GET');
    call.flush({ request });
    await settle();

    expect(state()).toEqual({ status: 'loaded', request });
    expect(previews.stateOf('QLAKA-RR-32')).toEqual({ status: 'loaded', request });

    // Settled entry does not re-fetch on subsequent load().
    previews.load('qlaka-rr-32');
    await settle();
    http.expectNone(() => true);
  });

  it('caches 404 as not-found and does not re-fetch on load()', async () => {
    const previews = configure();
    const state = previews.of('missing-rr-99');

    previews.load('missing-rr-99');
    expect(state()).toBe('loading');
    await settle();

    http
      .expectOne('/release/api/release-requests/missing-rr-99')
      .flush(null, { status: 404, statusText: 'Not Found' });
    await settle();

    expect(state()).toBe('not-found');
    previews.load('missing-rr-99');
    await settle();
    http.expectNone(() => true);
  });

  it('surfaces non-404 errors and re-fetches on retry()', async () => {
    const previews = configure();
    const state = previews.of('flaky-rr-7');
    const request = releaseRequest({ qualifiedId: 'flaky-rr-7' });

    previews.load('flaky-rr-7');
    await settle();
    http
      .expectOne('/release/api/release-requests/flaky-rr-7')
      .flush(
        { message: 'Service unavailable' },
        { status: 503, statusText: 'Service Unavailable' },
      );
    await settle();

    expect(state()).toEqual({ status: 'error', message: 'Service unavailable' });

    // Re-opening (load) does not spam retries; explicit retry() re-fetches.
    previews.load('flaky-rr-7');
    await settle();
    http.expectNone(() => true);

    previews.retry('flaky-rr-7');
    expect(state()).toBe('loading');
    await settle();
    http.expectOne('/release/api/release-requests/flaky-rr-7').flush({ request });
    await settle();

    expect(state()).toEqual({ status: 'loaded', request });
  });

  it('is a no-op on the server', async () => {
    const previews = configure({ platform: 'server' });
    previews.load('csa-rr-1');
    previews.retry('csa-rr-1');
    await settle();
    expect(previews.stateOf('csa-rr-1')).toBe('idle');
    http.expectNone(() => true);
  });
});
