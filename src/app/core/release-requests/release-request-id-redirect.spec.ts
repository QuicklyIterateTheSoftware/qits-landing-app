import { Location } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { client as releaseClient } from '../../api/release/client.gen';
import { provideHeyApiClient } from '../../api/release/client/client.gen';
import { releaseGoldenMasters } from '../../../testing/golden-masters';
import { releaseRequestIdToQualifiedId } from './release-request-id-redirect';

@Component({ template: '' })
class Shown {}

/** The client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** qits-release's recorded request, as the project door answers it. */
const answer = releaseGoldenMasters.body<{ request: { qualifiedId: string } }>(
  'a folded release request with two branches',
  'getProjectReleaseRequest',
);
const { qualifiedId } = answer.request;
/** The uuid an old link names it by; the answer names it by its qualified id alone. */
const id = '00000000-0000-4000-8000-000000000011';

describe('releaseRequestIdToQualifiedId', () => {
  let http: HttpTestingController;

  function configure(platform: 'browser' | 'server' = 'browser') {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: platform },
        provideRouter([
          {
            path: 'projects/:slug/releases',
            children: [
              {
                path: 'requests/:requestId',
                canActivate: [releaseRequestIdToQualifiedId],
                component: Shown,
              },
            ],
          },
          {
            path: 'projects/:slug/components/:repo/release-requests/:requestId',
            canActivate: [releaseRequestIdToQualifiedId],
            component: Shown,
          },
          { path: 'start', component: Shown },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  }

  afterEach(() => http.verify());

  /** Navigates to `url`, the read of the request `ref` answered with `body` when given. */
  async function open(url: string, body?: object, status = 200) {
    const router = TestBed.inject(Router);
    const navigation = router.navigateByUrl(url);
    await settle();
    if (body) {
      http
        .expectOne(`/release/api/projects/qits/release-requests/${id}`)
        .flush(body, { status, statusText: String(status) });
    }
    await navigation;
    await settle();
    return router.url;
  }

  it('replaces the uuid of an old link with the qualified id, the tab kept', async () => {
    configure();
    expect(await open(`/projects/qits/releases/requests/${id}?tab=commits`, answer)).toBe(
      `/projects/qits/releases/requests/${qualifiedId}?tab=commits`,
    );
  });

  it('does the same under a repository', async () => {
    configure();
    expect(await open(`/projects/qits/components/r/release-requests/${id}`, answer)).toBe(
      `/projects/qits/components/r/release-requests/${qualifiedId}`,
    );
  });

  it('leaves no entry with the uuid to go back to', async () => {
    configure();
    await open('/start');
    await open(`/projects/qits/releases/requests/${id}`, answer);
    const location = TestBed.inject(Location);
    expect(location.path()).toBe(`/projects/qits/releases/requests/${qualifiedId}`);
    location.back();
    expect(location.path()).toBe('/start');
  });

  it('asks nothing for a qualified id', async () => {
    configure();
    const url = `/projects/qits/releases/requests/${qualifiedId}`;
    expect(await open(url)).toBe(url);
  });

  it('leaves the address alone when the project has no such request, or the read fails', async () => {
    configure();
    const url = `/projects/qits/releases/requests/${id}`;
    expect(await open(url, { message: 'none' }, 404)).toBe(url);
    await open('/start');
    expect(await open(url, { message: 'down' }, 500)).toBe(url);
  });

  it('asks nothing on the server, which has no session', async () => {
    configure('server');
    const url = `/projects/qits/releases/requests/${id}`;
    expect(await open(url)).toBe(url);
  });
});
