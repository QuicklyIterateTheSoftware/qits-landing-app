import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient } from '../../api/projects/client/client.gen';
import { goldenMaster } from '../../../testing/golden-masters';
import { projectIdToSlug, withSlug } from './project-id-redirect';

@Component({ template: '' })
class Shown {}

/** The client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** qits-projects' recorded project ("a project exists"), read by its UUID: that UUID and the slug. */
const recorded = (): { id: string; slug: string } =>
  goldenMaster('a project exists', 'getProject').project;

describe('withSlug', () => {
  it('replaces the id after /projects/ with the slug, keeping the rest', () => {
    expect(withSlug('/projects/abc/observability/rules/r/x?y=1#z', 'abc', 'qits')).toBe(
      '/projects/qits/observability/rules/r/x?y=1#z',
    );
    expect(withSlug('/projects/abc', 'abc', 'a b')).toBe('/projects/a%20b');
    expect(withSlug('/elsewhere/abc', 'abc', 'qits')).toBe('/elsewhere/abc');
  });
});

/**
 * The guard on the Observability section (qits-3215), on qits-projects' recorded project
 * ("a project exists"): qits-observability's older ISSUE links name the project by its UUID.
 */
describe('projectIdToSlug', () => {
  let http: HttpTestingController;

  function configure(platform: 'browser' | 'server') {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: platform },
        provideRouter([
          {
            path: 'projects/:slug/observability',
            canActivate: [projectIdToSlug],
            children: [{ path: '**', component: Shown }],
          },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  }

  afterEach(() => http.verify());

  /** Navigates to `url`, answering the read of the project it names with `answer`, if any. */
  async function open(url: string, answer?: unknown, status = 200) {
    const router = TestBed.inject(Router);
    const navigation = router.navigateByUrl(url);
    await settle();
    if (answer !== undefined) {
      const asked = `/projects/api/projects/${url.split('/')[2]}`;
      http.expectOne(asked).flush(answer, { status, statusText: String(status) });
    }
    await navigation;
    await settle();
    return router.url;
  }

  it('replaces a project id with its slug, keeping the path and the query', async () => {
    configure('browser');
    const { id, slug } = recorded();
    const url = await open(
      `/projects/${id}/observability/rules/r-1/latency-p95?y=1`,
      goldenMaster('a project exists', 'getProject'),
    );
    expect(url).toBe(`/projects/${slug}/observability/rules/r-1/latency-p95?y=1`);
  });

  it('asks nothing for a slug that is no uuid', async () => {
    configure('browser');
    expect(await open('/projects/qits/observability/rules')).toBe(
      '/projects/qits/observability/rules',
    );
  });

  it('leaves a uuid no project has alone, for the page to say so', async () => {
    configure('browser');
    const url = await open(
      '/projects/00000000-0000-4000-8000-0000000000ff/observability/rules',
      goldenMaster('no project with the given id', 'getProject'),
      404,
    );
    expect(url).toBe('/projects/00000000-0000-4000-8000-0000000000ff/observability/rules');
  });

  it('leaves the address alone when the project cannot be read', async () => {
    configure('browser');
    const { id } = recorded();
    const router = TestBed.inject(Router);
    const navigation = router.navigateByUrl(`/projects/${id}/observability/rules`);
    await settle();
    http
      .expectOne(`/projects/api/projects/${id}`)
      .flush(null, { status: 500, statusText: 'Error' });
    await navigation;
    expect(router.url).toBe(`/projects/${id}/observability/rules`);
  });

  it('asks nothing on the server, which has no session', async () => {
    configure('server');
    const { id } = recorded();
    expect(await open(`/projects/${id}/observability/rules`)).toBe(
      `/projects/${id}/observability/rules`,
    );
  });
});
