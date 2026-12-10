import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as projectsClient } from '../../../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../../../api/projects/client/client.gen';
import { client as releaseClient } from '../../../../../api/release/client.gen';
import {
  goldenMaster,
  releaseGoldenMasters as run,
  SHADOW_RUN_EMPTY,
  SHADOW_RUN_GREEN,
} from '../../../../../../testing/golden-masters';
import { ShadowRunPage } from './shadow-run.page';

const settle = () => new Promise((resolve) => setTimeout(resolve));
const GREEN = 'a mirrored release request with a green build';

describe('ShadowRunPage', () => {
  let http: HttpTestingController;
  const list = goldenMaster('a project exists', 'listProjects');
  const project = list.entries[0].project;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'projects/:slug/releases/shadow', component: ShadowRunPage }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(releaseClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render() {
    const harness = await RouterTestingHarness.create();
    const navigated = harness.navigateByUrl(`/projects/${project.slug}/releases/shadow`);
    await settle();
    http.expectOne('/projects/api/projects').flush(list);
    await navigated;
    harness.fixture.detectChanges();
    await settle();
    const answered = async () => {
      await settle();
      harness.fixture.detectChanges();
      await settle();
      harness.fixture.detectChanges();
    };
    return { element: harness.routeNativeElement as HTMLElement, answered };
  }

  it('compares the project’s requests in both flows, with the sums', async () => {
    const { element, answered } = await render();
    http
      .expectOne('/release/api/shadow/requests')
      .flush(run.body(SHADOW_RUN_GREEN, 'listShadowPairs'));
    http.expectOne('/release/api/shadow/summary').flush(run.body(GREEN, 'getShadowSummary'));
    await answered();
    const rows = element.querySelectorAll('[data-testid="shadow-pairs"] tbody tr');
    expect(rows.length).toBeGreaterThan(0);
    const first = rows[0];
    expect(first.querySelector('a')?.getAttribute('href')).toBe(
      `/projects/${project.slug}/releases/requests/contract-suite-app-rr-1`,
    );
    expect(first.textContent).toContain('csa-rr-1');
    expect(first.textContent).toContain('agree');
    const sums = element.querySelector('[data-testid="shadow-sums"]')?.textContent ?? '';
    expect(sums.replace(/\s+/g, '')).toContain(`Requests:${rows.length}Bothjudged:`);
    expect(element.querySelector('[data-testid="shadow-run-sums"]')?.textContent).toContain(
      'The whole run, every project:',
    );
  });

  it('takes the project’s slug as its id, as the deployed service answers it', async () => {
    const { element, answered } = await render();
    const recorded = run.body<{ pairs: { projectId: string }[] }>(
      SHADOW_RUN_GREEN,
      'listShadowPairs',
    );
    http.expectOne('/release/api/shadow/requests').flush({
      pairs: [
        ...recorded.pairs.map((pair) => ({ ...pair, projectId: project.slug })),
        ...recorded.pairs.map((pair) => ({ ...pair, projectId: 'another-project' })),
      ],
    });
    http.expectOne('/release/api/shadow/summary').flush(run.body(GREEN, 'getShadowSummary'));
    await answered();
    expect(element.querySelectorAll('[data-testid="shadow-pairs"] tbody tr')).toHaveLength(
      recorded.pairs.length,
    );
  });

  it('says so when the run mirrored nothing of the project', async () => {
    const { element, answered } = await render();
    http
      .expectOne('/release/api/shadow/requests')
      .flush(run.body(SHADOW_RUN_EMPTY, 'listShadowPairs'));
    http.expectOne('/release/api/shadow/summary').flush(run.body(GREEN, 'getShadowSummary'));
    await answered();
    expect(element.querySelector('[data-empty]')?.textContent).toContain(
      'has not mirrored a request of this project yet',
    );
  });

  it('shows the usual failure with Retry when the API cannot be read', async () => {
    const { element, answered } = await render();
    http
      .expectOne('/release/api/shadow/requests')
      .flush(null, { status: 503, statusText: 'Service Unavailable' });
    http
      .expectOne('/release/api/shadow/summary')
      .flush(null, { status: 503, statusText: 'Service Unavailable' });
    await answered();
    const failure = element.querySelector('ui-load-failure');
    expect(failure?.classList.contains('hidden')).toBe(false);
    (failure?.querySelector('button') as HTMLButtonElement).click();
    await answered();
    http
      .expectOne('/release/api/shadow/requests')
      .flush(run.body(SHADOW_RUN_GREEN, 'listShadowPairs'));
    http.expectOne('/release/api/shadow/summary').flush(run.body(GREEN, 'getShadowSummary'));
    await answered();
    expect(element.querySelector('ui-load-failure')?.classList.contains('hidden')).toBe(true);
  });
});
