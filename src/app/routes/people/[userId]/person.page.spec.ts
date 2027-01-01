import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { BehaviorSubject } from 'rxjs';
import { DomainEvents, EVENT_SOURCE } from '$core/events/domain-events';
import { client as idpClient } from '../../../api/idp/client.gen';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { ME, provideSignedInAs, SOMEBODY, SUBJECTS_URL } from '../../../../testing/adhoc';
import { PersonPage } from './person.page';

const WORK_URL = (id: string) => `/projects/api/work?assigneeId=${id}`;
const REQUESTS_URL = (id: string, limit = 21) =>
  `/release/api/release-requests?state=all&participant=${id}&limit=${limit}`;
const FAILED = { status: 500, statusText: 'Server Error' };

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('PersonPage', () => {
  let http: HttpTestingController;
  let stream: { onmessage: ((message: { data: string }) => void) | null };

  function create(userId = ME) {
    stream = { onmessage: null };
    const paramMap = new BehaviorSubject(convertToParamMap({ userId }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(idpClient),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(releaseClient),
        ...provideSignedInAs(ME),
        {
          provide: EVENT_SOURCE,
          useValue: () => Object.assign(stream, { onerror: null, readyState: 1, close: () => {} }),
        },
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
        { provide: ActivatedRoute, useValue: { paramMap } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    return TestBed.createComponent(PersonPage);
  }

  async function run(fixture: ReturnType<typeof create>) {
    for (let round = 0; round < 3; round++) {
      fixture.detectChanges();
      await settle();
    }
  }

  const section = (fixture: ReturnType<typeof create>, id: string) =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      `section[aria-labelledby=${id}]`,
    )!;
  const rows = (element: HTMLElement) =>
    [...element.querySelectorAll('li')].map((li) => li.textContent?.replace(/\s+/g, ' ').trim());
  const empty = (element: HTMLElement) => element.querySelector('p[uiEmptyText]')!;
  const failure = (element: HTMLElement) => element.querySelector('ui-load-failure')!;

  afterEach(() => http.verify());

  it('resolves the heading to the username (never "you") and lists work and release requests', async () => {
    const fixture = create(ME);
    await run(fixture);
    http.expectOne(SUBJECTS_URL).flush([
      { subject: ME, username: 'wohlben' },
      { subject: SOMEBODY, username: 'alex' },
    ]);
    http.expectOne(WORK_URL(ME)).flush({
      entities: [
        {
          qualifiedId: 'qits-2',
          projectSlug: 'qits',
          title: 'Finished item',
          status: 'DONE',
          blocked: false,
        },
        {
          qualifiedId: 'nodes-5',
          projectSlug: 'nodes',
          title: 'Active item',
          status: 'IMPLEMENTING',
          blocked: true,
        },
      ],
    });
    http.expectOne(REQUESTS_URL(ME)).flush({
      requests: [
        {
          qualifiedId: 'qwogs-rr-517',
          projectSlug: 'qits',
          repoName: 'qits-workspaces-goservice',
          state: 'REJECTED',
          detail: 'tests failed',
        },
        {
          qualifiedId: 'ncons-rr-10',
          projectSlug: 'nodes',
          repoName: 'nodes-control-goservice',
          state: 'FINALIZED',
          version: '2026.1230.1',
        },
      ],
    });
    await run(fixture);

    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('h1')?.textContent?.trim()).toBe('wohlben');
    expect(root.textContent).toContain(ME);

    const work = section(fixture, 'person-work');
    expect(rows(work)).toEqual([
      'nodes-5 Active itemimplementing (blocked)',
      'qits-2 Finished itemdone',
    ]);
    expect([...work.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      '/work/detail/nodes-5',
      '/work/detail/qits-2',
    ]);

    const requests = section(fixture, 'person-requests');
    expect(rows(requests)).toEqual([
      'qwogs-rr-517qits-workspaces-goservicetests failedrejected',
      'ncons-rr-10nodes-control-goservice2026.1230.1finalized',
    ]);
    expect([...requests.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      '/releases/requests/qwogs-rr-517',
      '/releases/requests/ncons-rr-10',
    ]);
  });

  it('shows empty messages and falls back to the UUID heading when user subjects are refused', async () => {
    const fixture = create(SOMEBODY);
    await run(fixture);
    http
      .expectOne(SUBJECTS_URL)
      .flush({ error: 'access_denied' }, { status: 403, statusText: 'Forbidden' });
    http.expectOne(WORK_URL(SOMEBODY)).flush({ entities: [] });
    http.expectOne(REQUESTS_URL(SOMEBODY)).flush({ requests: [] });
    await run(fixture);

    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('h1')?.textContent?.trim()).toBe(SOMEBODY);
    expect(empty(section(fixture, 'person-work')).classList.contains('hidden')).toBe(false);
    expect(empty(section(fixture, 'person-requests')).classList.contains('hidden')).toBe(false);
  });

  it('shows load failures for each section', async () => {
    const fixture = create(ME);
    await run(fixture);
    http.expectOne(SUBJECTS_URL).flush([{ subject: ME, username: 'wohlben' }]);
    http.expectOne(WORK_URL(ME)).flush(null, FAILED);
    http.expectOne(REQUESTS_URL(ME)).flush(null, FAILED);
    await run(fixture);

    expect(failure(section(fixture, 'person-work')).classList.contains('hidden')).toBe(false);
    expect(failure(section(fixture, 'person-requests')).classList.contains('hidden')).toBe(false);
  });
});
