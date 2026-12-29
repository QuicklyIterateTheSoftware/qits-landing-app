import { Component } from '@angular/core';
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
import { DomainEvents } from '$core/events/domain-events';
import { goldenMaster, releaseGoldenMasters } from '../../../../../../testing/golden-masters';
import { FlakyTestsPage } from './flaky-tests.page';

/** The Flaky tests page (qits-4741), answered with qits-release-service's "a project with a flaky test". */
const settle = () => new Promise((resolve) => setTimeout(resolve));

@Component({ template: 'stub' })
class Stub {}

describe('FlakyTestsPage', () => {
  let http: HttpTestingController;
  const list = goldenMaster('a project exists', 'listProjects');
  const project = list.entries[0].project;
  const recorded = releaseGoldenMasters.body(
    'a project with a flaky test',
    'listProjectFlakyTests',
  ) as { tests: Record<string, unknown>[] };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'projects/:slug/releases/flaky-tests', component: FlakyTestsPage },
          { path: 'projects/:slug/work/detail/:id', component: Stub },
          { path: 'projects/:slug/releases/requests/:requestId', component: Stub },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(releaseClient),
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
        { provide: DomainEvents, useValue: { on: () => NEVER } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function open(body: object | null, status = 200) {
    const harness = await RouterTestingHarness.create();
    const navigated = harness.navigateByUrl(`/projects/${project.slug}/releases/flaky-tests`);
    const drawn = async () => {
      for (let i = 0; i < 3; i++) {
        await settle();
        TestBed.tick();
        harness.fixture.detectChanges();
      }
    };
    await settle();
    http.expectOne('/projects/api/projects').flush(list);
    await navigated;
    await drawn();
    http
      .expectOne(`/release/api/projects/${project.slug}/flaky-tests`)
      .flush(body, { status, statusText: status === 200 ? 'OK' : 'Error' });
    await drawn();
    return harness.routeNativeElement as HTMLElement;
  }

  it('shows a flaky test with its failures, request, error lines and ticket', async () => {
    const element = await open(recorded);
    const row = element.querySelector('[data-flaky-test]')!;
    const text = row.textContent?.replace(/\s+/g, ' ');
    expect(text).toContain('internal/server.TestLease/a_waiting_lease_is_ended');
    expect(text).toContain('contract-suite-app');
    expect(text).toContain('failed 2 times');
    expect(text).toContain('lease_test.go:27: got RUNNING, want QUEUED');
    const links = [...row.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(links).toEqual([
      `/projects/${project.slug}/releases/requests/csa-rr-1`,
      `/projects/${project.slug}/work/detail/qits-900`,
    ]);
    const pre = row.querySelector('pre')!;
    expect(pre.classList).toContain('wrap-anywhere');
    expect(pre.classList).toContain('whitespace-pre-wrap');
    expect(pre.classList).not.toContain('overflow-x-auto');
  });

  it('says when a ticket is not filed yet', async () => {
    const element = await open({ tests: [{ ...recorded.tests[0], failures: 1, ticket: null }] });
    expect(element.querySelector('[data-no-ticket]')?.textContent).toBe('ticket not filed yet');
    expect(element.textContent).toContain('failed once');
  });

  it('says when there is none', async () => {
    const element = await open({ tests: [] });
    expect(element.querySelector('[data-no-flaky-tests]')?.textContent.trim()).toBe(
      'No flaky tests found.',
    );
  });

  it('says a failed read, with Retry', async () => {
    const element = await open(null, 500);
    expect(element.querySelector('ui-load-failure')?.classList).not.toContain('hidden');
  });
});
