import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { client as githostClient } from '../../api/githost/client.gen';
import { provideHeyApiClient as provideGithostClient } from '../../api/githost/client/client.gen';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient as provideProjectsClient } from '../../api/projects/client/client.gen';
import { goldenMaster } from '../../../testing/golden-masters';
import { projectIdToSlug } from '$core/projects/project-id-redirect';
import { repositoryIdToName, withRepositoryName } from './repository-id-redirect';

@Component({ template: '' })
class Shown {}

/** The client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** qits-projects' recorded project ("a project exists"): its id and slug. */
const project = (): { id: string; slug: string } =>
  goldenMaster('a project exists', 'listProjects').entries[0].project;

/** An old link's repository, and one of the same name in another project. */
const REPOSITORY = '00000000-0000-4000-8000-0000000000a1';
const NAMESAKE = '00000000-0000-4000-8000-0000000000b2';
const NAME = 'qits-ci-service';

/** The project's repositories, as far as the guard reads them. */
const repositories = (...entries: { id: string; name: string }[]) => ({
  entries: entries.map((repository) => ({ repository })),
});
const HELD = repositories({ id: REPOSITORY, name: NAME });

describe('withRepositoryName', () => {
  it('replaces the id’s segment, keeping the rest, the query and the fragment', () => {
    const url = `/projects/p/observability/rules/${REPOSITORY}/x?of=${REPOSITORY}#z`;
    expect(withRepositoryName(url, REPOSITORY, 'a b')).toBe(
      `/projects/p/observability/rules/a%20b/x?of=${REPOSITORY}#z`,
    );
    expect(withRepositoryName('/projects/p/observability', REPOSITORY, 'x')).toBe(
      '/projects/p/observability',
    );
  });
});

/**
 * The guard on a metric rule's page (qits-4893) and on a release's deployment requests (qits-4898),
 * on qits-projects' recorded project list ("a project exists"): older links name the repository by
 * its id.
 */
describe('repositoryIdToName', () => {
  let http: HttpTestingController;

  function configure(platform: 'browser' | 'server' = 'browser') {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: platform },
        provideRouter([
          {
            path: 'projects/:slug/observability',
            canActivate: [projectIdToSlug],
            children: [
              {
                path: 'rules/:repositoryId/:ruleId',
                canActivate: [repositoryIdToName('repositoryId')],
                component: Shown,
              },
            ],
          },
          {
            path: 'projects/:slug/deployments/requests/by-release/:repoId/:version',
            canActivate: [repositoryIdToName('repoId')],
            component: Shown,
          },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideProjectsClient(projectsClient),
        provideGithostClient(githostClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  }

  afterEach(() => http.verify());

  const answerProjects = () =>
    http
      .expectOne('/projects/api/projects')
      .flush(goldenMaster('a project exists', 'listProjects'));
  const repositoriesRead = () =>
    http.expectOne(`/githost/api/projects/${project().id}/repositories`);

  /** Navigates to `url`; the guard's two reads answered, the second with `answer`. */
  async function open(url: string, answer?: object) {
    const router = TestBed.inject(Router);
    const navigation = router.navigateByUrl(url);
    await settle();
    if (answer) {
      answerProjects();
      await settle();
      repositoriesRead().flush(answer);
    }
    await navigation;
    await settle();
    return router.url;
  }

  it('replaces the id in an old rule link with the repository’s name', async () => {
    configure();
    const { slug } = project();
    expect(
      await open(`/projects/${slug}/observability/rules/${REPOSITORY}/latency-p95?y=1`, HELD),
    ).toBe(`/projects/${slug}/observability/rules/${NAME}/latency-p95?y=1`);
  });

  it('replaces both ids of a link qits-observability wrote into an ISSUE', async () => {
    configure();
    const { id, slug } = project();
    const router = TestBed.inject(Router);
    const navigation = router.navigateByUrl(
      `/projects/${id}/observability/rules/${REPOSITORY}/latency-p95`,
    );
    // The project's id first (`projectIdToSlug`), then the repository's, in the project by slug.
    await settle();
    answerProjects();
    await settle();
    answerProjects();
    await settle();
    repositoriesRead().flush(HELD);
    await navigation;
    await settle();
    expect(router.url).toBe(`/projects/${slug}/observability/rules/${NAME}/latency-p95`);
  });

  it('replaces the id in an old link to a release’s deployment requests', async () => {
    configure();
    const base = `/projects/${project().slug}/deployments/requests/by-release`;
    expect(await open(`${base}/${REPOSITORY}/2026.1.1`, HELD)).toBe(`${base}/${NAME}/2026.1.1`);
  });

  it('leaves the id of another project’s repository alone, also one of the same name', async () => {
    configure();
    const url = `/projects/${project().slug}/observability/rules/${NAMESAKE}/latency-p95`;
    expect(await open(url, HELD)).toBe(url);
  });

  it('leaves a repository named like an id alone', async () => {
    configure();
    const url = `/projects/${project().slug}/observability/rules/${REPOSITORY}/latency-p95`;
    const named = repositories({ id: NAMESAKE, name: REPOSITORY }, { id: REPOSITORY, name: NAME });
    expect(await open(url, named)).toBe(url);
  });

  it('leaves the address alone when a read fails', async () => {
    configure();
    const url = `/projects/${project().slug}/observability/rules/${REPOSITORY}/latency-p95`;
    const router = TestBed.inject(Router);
    const navigation = router.navigateByUrl(url);
    await settle();
    answerProjects();
    await settle();
    repositoriesRead().flush(null, { status: 500, statusText: 'Error' });
    await navigation;
    expect(router.url).toBe(url);
  });

  it('asks nothing for a name, nor on the server', async () => {
    configure();
    const named = `/projects/qits/observability/rules/${NAME}/latency-p95`;
    expect(await open(named)).toBe(named);
    TestBed.resetTestingModule();
    configure('server');
    const old = `/projects/qits/observability/rules/${REPOSITORY}/latency-p95`;
    expect(await open(old)).toBe(old);
  });
});
