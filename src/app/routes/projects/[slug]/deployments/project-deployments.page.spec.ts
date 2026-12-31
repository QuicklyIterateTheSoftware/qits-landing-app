import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { filter, Subject } from 'rxjs';
import { client as deploymentsClient } from '../../../../api/deployments/client.gen';
import { provideHeyApiClient } from '../../../../api/deployments/client/client.gen';
import { client as maintenanceClient } from '../../../../api/maintenance/client.gen';
import { client as nodesClient } from '../../../../api/nodes/client.gen';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { SelectedProject } from '$core/projects/selected-project';
import { FakeLiveStreams } from '../../../../../testing/live-release';
import { ProjectDeploymentsPage } from './project-deployments.page';

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('ProjectDeploymentsPage', () => {
  let http: HttpTestingController;
  let events: Subject<DomainEvent>;
  let streams: FakeLiveStreams;

  const SLUG = 'qits';

  const APPS = {
    applications: [
      {
        name: 'qits-landing',
        repositoryName: 'qits-landing-app',
        projectSlug: SLUG,
        environmentName: 'dev',
      },
      {
        name: 'qits-projects',
        repositoryName: 'qits-projects-goservice',
        projectSlug: SLUG,
        environmentName: 'dev',
      },
      {
        name: 'qits-deployments',
        repositoryName: 'qits-deployments-goservice',
        projectSlug: SLUG,
        environmentName: 'dev',
      },
      {
        name: 'qits-dns',
        repositoryName: 'qits-dns-service',
        projectSlug: SLUG,
        environmentName: 'dev',
      },
      {
        name: 'nodes-control',
        repositoryName: 'nodes-control-goservice',
        projectSlug: 'nodes',
        environmentName: 'dev',
      },
    ],
  };

  const DEPLOYMENTS = {
    deployments: [
      {
        id: 'd1',
        applicationName: 'qits-landing',
        environmentName: 'dev',
        version: '2026.1231.115408',
        status: 'ACTIVE',
        containerName: 'dev-qits-landing',
        createdAt: '2026-12-31T11:54:08Z',
        finishedAt: '2026-12-31T11:55:00Z',
      },
      {
        id: 'd2',
        applicationName: 'qits-projects',
        environmentName: 'dev',
        version: '2026.1231.120000',
        status: 'ACTIVE',
        containerName: 'dev-qits-projects',
        createdAt: '2026-12-31T12:00:00Z',
        finishedAt: '2026-12-31T12:01:00Z',
      },
      {
        id: 'd3',
        applicationName: 'qits-deployments',
        environmentName: 'dev',
        version: '2026.1230.182657',
        status: 'ACTIVE',
        containerName: 'dev-qits-deployments',
        createdAt: '2026-12-30T18:26:57Z',
        finishedAt: '2026-12-30T18:28:00Z',
      },
      {
        id: 'd4',
        applicationName: 'qits-dns',
        environmentName: 'dev',
        version: '2026.1220.100000',
        status: 'SCALED_TO_ZERO',
        containerName: 'dev-qits-dns',
        createdAt: '2026-12-20T10:00:00Z',
        finishedAt: '2026-12-20T10:01:00Z',
      },
    ],
  };

  const HOMES = {
    services: [
      {
        service: 'dev-qits-landing',
        applicationName: 'qits-landing',
        environmentName: 'dev',
        home: 'nodes',
        node: 'ubuntu-16gb-fsn1-1',
        nodesId: 'svc-landing',
        problem: null,
      },
      {
        service: 'dev-qits-projects',
        applicationName: 'qits-projects',
        environmentName: 'dev',
        home: 'nodes',
        node: 'ubuntu-16gb-fsn1-2',
        nodesId: 'svc-projects',
        problem: null,
      },
      {
        service: 'dev-qits-deployments',
        applicationName: 'qits-deployments',
        environmentName: 'dev',
        home: 'nodes',
        node: 'ubuntu-16gb-fsn1-1',
        nodesId: 'svc-deployments',
        problem: null,
      },
    ],
  };

  const SERVICES = [
    {
      id: 'svc-landing',
      consumer: 'qits-deployments',
      swarm: 'swarm-1',
      name: 'dev-qits-landing',
      application: null,
      image: 'qits/qits-landing:2026.1231.115408',
      replicas: 2,
      running: 2,
      state: 'running',
      lastState: null,
      stateSince: '2026-12-31T11:55:00Z',
      problem: null,
      result: { operation: 'deploy', outcome: 'healthy', kept: false },
    },
    {
      id: 'svc-projects',
      consumer: 'qits-deployments',
      swarm: 'swarm-1',
      name: 'dev-qits-projects',
      application: null,
      image: 'qits/qits-projects:2026.1231.120000',
      replicas: 1,
      running: 1,
      state: 'running',
      lastState: null,
      stateSince: '2026-12-31T12:01:00Z',
      problem: null,
      result: { operation: 'deploy', outcome: 'healthy', kept: false },
    },
    {
      id: 'svc-deployments',
      consumer: 'qits-deployments',
      swarm: 'swarm-1',
      name: 'dev-qits-deployments',
      application: null,
      image: 'qits/qits-deployments:2026.1230.182657',
      replicas: 1,
      running: 1,
      state: 'running',
      lastState: null,
      stateSince: '2026-12-30T18:28:00Z',
      problem: null,
      result: { operation: 'deploy', outcome: 'healthy', kept: false },
    },
  ];

  const PACT_EDGES = {
    project: SLUG,
    edges: [
      {
        consumerRepository: 'qits-landing-app',
        consumerProject: SLUG,
        providerRepository: 'qits-projects-goservice',
        providerProject: SLUG,
        providerName: 'qits-projects-service',
      },
      {
        consumerRepository: 'qits-landing-app',
        consumerProject: SLUG,
        providerRepository: 'nodes-control-goservice',
        providerProject: 'nodes',
        providerName: 'nodes-control-goservice',
      },
      {
        consumerRepository: 'qits-projects-goservice',
        consumerProject: SLUG,
        providerRepository: 'qits-deployments-goservice',
        providerProject: SLUG,
        providerName: 'qits-deployments-goservice',
      },
      {
        consumerRepository: 'qits-deployments-goservice',
        consumerProject: SLUG,
        providerRepository: 'qits-projects-goservice',
        providerProject: SLUG,
        providerName: 'qits-projects-goservice',
      },
    ],
  };

  beforeEach(() => {
    events = new Subject<DomainEvent>();
    streams = new FakeLiveStreams();
    streams.exist = false;
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        streams.provider,
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(deploymentsClient),
        provideHeyApiClient(maintenanceClient),
        provideHeyApiClient(nodesClient),
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
        {
          provide: DomainEvents,
          useValue: {
            on: (names: readonly string[]) =>
              events.pipe(filter((event) => names.includes(event.name ?? ''))),
          },
        },
        {
          provide: SelectedProject,
          useValue: {
            project: signal({ slug: SLUG }),
            slug: signal(SLUG),
            url: signal(''),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function ticked() {
    for (let i = 0; i < 4; i++) {
      TestBed.tick();
      await settle();
    }
  }

  async function mountLoaded(
    overrides: {
      apps?: unknown;
      deployments?: unknown;
      homes?: unknown;
      services?: unknown;
      pactEdges?: unknown;
      appsError?: { status: number; statusText: string };
      pactError?: { status: number; statusText: string };
      homesError?: { status: number; statusText: string };
      servicesError?: { status: number; statusText: string };
    } = {},
  ) {
    const fixture = TestBed.createComponent(ProjectDeploymentsPage);
    fixture.detectChanges();
    await ticked();

    const appsReq = http.expectOne('/deployments/api/applications');
    const homesReq = http.expectOne('/deployments/api/service-homes');
    const servicesReq = http.expectOne('/nodes/api/services');
    const pactReq = http.expectOne(`/maintenance/api/pact-edges?project=${SLUG}`);

    if (overrides.appsError) appsReq.flush(null, overrides.appsError);
    else appsReq.flush(overrides.apps ?? APPS);

    if (overrides.homesError) homesReq.flush(null, overrides.homesError);
    else homesReq.flush(overrides.homes ?? HOMES);

    if (overrides.servicesError) servicesReq.flush(null, overrides.servicesError);
    else servicesReq.flush(overrides.services ?? SERVICES);

    if (overrides.pactError) pactReq.flush(null, overrides.pactError);
    else pactReq.flush(overrides.pactEdges ?? PACT_EDGES);

    await ticked();

    const tierReqs = http.match((req) =>
      req.urlWithParams.startsWith('/deployments/api/deployments'),
    );
    for (const req of tierReqs) {
      req.flush(overrides.deployments ?? DEPLOYMENTS);
    }

    await ticked();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('renders project tiles with zero edges by default and keeps Requests link in header', async () => {
    const { el } = await mountLoaded();
    const tiles = [...el.querySelectorAll<HTMLElement>('[data-tile-id]')];
    expect(tiles.map((t) => t.dataset['application'])).toEqual([
      'qits-deployments',
      'qits-dns',
      'qits-landing',
      'qits-projects',
    ]);
    expect(el.querySelectorAll('[data-edge]')).toHaveLength(0);
    expect(el.querySelector('[data-selection-summary]')).toBeNull();

    const requestsLink = el.querySelector<HTMLAnchorElement>(
      `a[href="/projects/${SLUG}/deployments/requests"]`,
    );
    expect(requestsLink?.textContent?.trim()).toBe('Requests');

    const landing = el.querySelector<HTMLElement>('[data-application="qits-landing"]')!;
    expect(landing.querySelector('[data-tile-tasks]')?.textContent?.trim()).toBe('2 of 2');
    expect(landing.querySelector('[data-tile-node]')?.textContent?.trim()).toBe(
      'ubuntu-16gb-fsn1-1',
    );
    expect(
      landing.querySelector(`a[href="/projects/${SLUG}/components/qits-landing-app"]`),
    ).not.toBeNull();
    expect(
      landing.querySelector(
        `a[href="/projects/${SLUG}/deployments/requests/by-release/qits-landing-app/2026.1231.115408"]`,
      ),
    ).not.toBeNull();
    expect(landing.querySelector('a[href="/nodes/-/services/svc-landing"]')).not.toBeNull();
  });

  it('highlights connected tiles, dims unrelated ones, shows external links and supports deselect via re-click, Escape and Clear', async () => {
    const { fixture, el } = await mountLoaded();
    const projects = el.querySelector<HTMLElement>('[data-application="qits-projects"]')!;
    projects.click();
    fixture.detectChanges();
    await ticked();
    fixture.detectChanges();

    expect(projects.getAttribute('aria-pressed')).toBe('true');
    expect(projects.dataset['relation']).toBe('selected');
    expect(
      el.querySelector<HTMLElement>('[data-application="qits-landing"]')?.dataset['relation'],
    ).toBe('dependent');
    expect(
      el.querySelector<HTMLElement>('[data-application="qits-deployments"]')?.dataset['relation'],
    ).toBe('both');
    expect(
      el.querySelector<HTMLElement>('[data-application="qits-dns"]')?.dataset['relation'],
    ).toBe('unrelated');
    expect(el.querySelector('[data-edge-counts]')?.textContent).toContain(
      '2 dependents · 1 dependee',
    );

    // Select landing to verify external dependee chip
    const landing = el.querySelector<HTMLElement>('[data-application="qits-landing"]')!;
    landing.click();
    fixture.detectChanges();
    expect(el.querySelector('[data-external-dependees]')?.textContent).toContain(
      'nodes-control-goservice',
    );
    expect(el.querySelector('[data-external-dependees]')?.textContent).toContain('(nodes)');

    // Select dns (zero Pact edges) to verify empty-edges note
    const dns = el.querySelector<HTMLElement>('[data-application="qits-dns"]')!;
    dns.click();
    fixture.detectChanges();
    expect(el.querySelector('[data-no-pact-edges]')?.textContent).toContain(
      'No Pact dependency edges recorded',
    );

    // Deselect via re-click
    dns.click();
    fixture.detectChanges();
    expect(el.querySelector('[data-selection-summary]')).toBeNull();

    // Select via keyboard Enter and deselect via Escape
    projects.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    fixture.detectChanges();
    expect(projects.getAttribute('aria-pressed')).toBe('true');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(el.querySelector('[data-selection-summary]')).toBeNull();

    // Select via Space and deselect via Clear selection button
    projects.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    fixture.detectChanges();
    expect(el.querySelector('[data-selection-summary]')).not.toBeNull();

    const clearBtn = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Clear selection'),
    )!;
    clearBtn.click();
    fixture.detectChanges();
    expect(el.querySelector('[data-selection-summary]')).toBeNull();
  });

  it('shows EmptyText for a project with no deployed applications', async () => {
    const { el } = await mountLoaded({
      apps: { applications: [] },
      deployments: { deployments: [] },
    });
    expect(el.querySelector('[data-no-deployments]')?.textContent).toContain(
      'No deployed applications in this project yet.',
    );
  });

  it('shows 403 refusal when deployments cannot be read', async () => {
    const { el } = await mountLoaded({ appsError: { status: 403, statusText: 'Forbidden' } });
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Reading deployments needs qits:admin',
    );
  });

  it('degrades gracefully when pact edges, service homes or swarm services return 403/503', async () => {
    const { el } = await mountLoaded({
      pactError: { status: 503, statusText: 'Service Unavailable' },
      homesError: { status: 503, statusText: 'Service Unavailable' },
      servicesError: { status: 403, statusText: 'Forbidden' },
    });
    expect(el.querySelectorAll('[data-tile-id]')).toHaveLength(4);
    expect(el.querySelector('[data-pact-edges-problem]')?.textContent).toContain(
      'Pact dependency edges could not be loaded',
    );
    expect(el.querySelector('[data-runtime-problem]')?.textContent).toContain(
      'node placement, live task counts',
    );
    const landing = el.querySelector<HTMLElement>('[data-application="qits-landing"]')!;
    expect(landing.querySelector('[data-tile-tasks]')?.textContent?.trim()).toBe('–');
    expect(landing.querySelector('[data-tile-node]')?.textContent?.trim()).toBe('–');
  });
});
