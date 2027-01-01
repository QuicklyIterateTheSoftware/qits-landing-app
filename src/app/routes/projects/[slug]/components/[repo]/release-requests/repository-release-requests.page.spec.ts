import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { EMPTY } from 'rxjs';
import { client as githostClient } from '../../../../../../api/githost/client.gen';
import { provideHeyApiClient } from '../../../../../../api/githost/client/client.gen';
import { client as releaseClient } from '../../../../../../api/release/client.gen';
import {
  githostGoldenMasters,
  releaseGoldenMasters,
} from '../../../../../../../testing/golden-masters';
import { SelectedProject } from '$core/projects/selected-project';
import { RepositoryReleaseRequestsPage } from './repository-release-requests.page';

const settle = () => new Promise((resolve) => setTimeout(resolve));

/** The links of `RepositoryReleaseRequestsPage`; the rest is its browser spec's. */
describe('RepositoryReleaseRequestsPage', () => {
  it('links the work item a request carries in the item’s own project (qits-5428)', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: 'projects/:slug/components/:repo/release-requests',
            component: RepositoryReleaseRequestsPage,
          },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(githostClient),
        provideHeyApiClient(releaseClient),
        {
          provide: SelectedProject,
          useValue: { slug: signal('nodes'), project: signal({ slug: 'nodes' }) },
        },
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => EMPTY } },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const harness = await RouterTestingHarness.create(
      '/projects/nodes/components/contract-service/release-requests',
    );
    const answered = async () => {
      await settle();
      TestBed.tick();
      await settle();
      harness.fixture.detectChanges();
    };
    await answered();
    http
      .expectOne('/githost/api/projects/nodes/repositories')
      .flush(
        githostGoldenMasters.body<object>(
          'a project with repository rows, asked for by its slug',
          'listProjectRepositoryRecords',
        ),
      );
    await answered();
    http
      .expectOne((r) =>
        r.url.startsWith('/release/api/repositories/contract-service/release-requests'),
      )
      .flush(
        releaseGoldenMasters.body<object>(
          'a project with steps running, next and waiting',
          'listRepositoryReleaseRequests',
        ),
      );
    await answered();
    const element = harness.routeNativeElement as HTMLElement;
    const trigger = [
      ...element.querySelectorAll<HTMLButtonElement>(
        '[data-items] qits-work-ref button.qits-work-ref',
      ),
    ].find((b) => b.textContent?.trim() === 'qits-12')!;
    trigger.click();
    TestBed.tick();
    const link = [...element.querySelectorAll('[data-items] a.qits-work-ref-link')].find(
      (a) => a.textContent?.trim() === 'qits-12',
    );
    expect(link?.getAttribute('href')).toBe('/work/detail/qits-12');
    http.verify();
  });
});
