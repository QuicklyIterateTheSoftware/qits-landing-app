import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { Subject } from 'rxjs';
import { client as maintenanceClient } from '../../../api/maintenance/client.gen';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/maintenance/client/client.gen';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { PENDING_BUMPS } from '$core/maintenance/maintenance.consumes';
import { goldenMaster, maintenanceGoldenMaster } from '../../../../testing/golden-masters';
import { BUMP_EVENTS, BumpsMenu, REFRESH_DEBOUNCE_MS } from './bumps-menu';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** Where a bump's link leads, and the open project's page: they render nothing. */
@Component({ template: '' })
class Stub {}

describe('BumpsMenu', () => {
  let http: HttpTestingController;
  let events: Subject<DomainEvent>;
  let names: readonly string[];
  const LIST = `/maintenance/api/bumps/pending?limit=${PENDING_BUMPS}`;

  beforeEach(() => {
    events = new Subject<DomainEvent>();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'projects/:slug', component: Stub },
          { path: 'projects/:slug/components/:repo/bumps/:bumpId', component: Stub },
        ]),
        provideHeyApiClient(maintenanceClient),
        provideHeyApiClient(projectsClient),
        {
          provide: DomainEvents,
          useValue: {
            on: (wanted: readonly string[]) => {
              names = wanted;
              return events.asObservable();
            },
          },
        },
        // The bumps' resource follows the app's one stream, as `app.config.ts` provides it.
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function render() {
    const fixture = TestBed.createComponent(BumpsMenu);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const button = element.querySelector('button')!;
    const panel = element.querySelector<HTMLElement>('#bumps-menu')!;
    return { fixture, button, panel };
  }

  /** Opens the panel and flushes the bumps request. */
  async function opened() {
    const rendered = render();
    rendered.button.click();
    rendered.fixture.detectChanges();
    await settle();
    http.expectOne(LIST).flush(maintenanceGoldenMaster('pending bumps', 'listPendingBumps'));
    await settle();
    rendered.fixture.detectChanges();
    return rendered;
  }

  /** Closes the open panel (its trigger again), then opens it again. */
  async function reopen(rendered: ReturnType<typeof render>) {
    rendered.button.click();
    rendered.fixture.detectChanges();
    rendered.button.click();
    rendered.fixture.detectChanges();
    await settle();
  }

  it('fetches the bumps on its first opening, and lists the pending ones', async () => {
    const { button, panel } = await opened();
    expect(button.getAttribute('aria-label')).toBe('Version bumps');
    const rows = [...panel.querySelectorAll('ui-spinner > ul > li')].map((li) =>
      li.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(rows).toHaveLength(4);
    expect(rows[0]).toContain('contract-service');
    expect(rows[0]).toContain('TARGETED');
    expect(rows[0]).toContain('REQUESTED');
    expect(rows[0]).toContain('qits/build-images/ci-base 2026.1.1 → 2026.2.1 docker');
    expect(rows[2]).toContain('RELEASE OWED');
    expect(rows[3]).toContain('PENDING');
  });

  it('links no row while no project is open', async () => {
    const { panel } = await opened();
    expect(panel.querySelectorAll('ui-spinner > ul > li')).toHaveLength(4);
    expect(panel.querySelectorAll('ui-spinner > ul > li a')).toHaveLength(0);
  });

  it('open-menu-bump bump: links each row’s repository to the bump’s page in the open project', async () => {
    const project = goldenMaster('a project exists', 'listProjects').entries[0].project;
    await TestBed.inject(Router).navigateByUrl(`/projects/${project.slug}`);
    const { panel, fixture } = await opened();
    // `SelectedProject` reads the project list once the URL names a project; the slug is enough.
    for (const read of http.match('/projects/api/projects')) {
      read.flush(goldenMaster('a project exists', 'listProjects'));
    }
    const bumps = maintenanceGoldenMaster('pending bumps', 'listPendingBumps').bumps;
    const links = [...panel.querySelectorAll<HTMLAnchorElement>('ui-spinner > ul > li a')];
    expect(links.map((a) => a.textContent?.trim())).toEqual(
      bumps.map((bump: { repository: string }) => bump.repository),
    );
    expect(links.map((a) => a.getAttribute('href'))).toEqual(
      bumps.map(
        (bump: { id: string; repository: string }) =>
          `/projects/${project.slug}/components/${bump.repository}/bumps/${bump.id}`,
      ),
    );
    expect(links[0].getAttribute('data-qits-outcome')).toBe('open-menu-bump:bump');
    links[0].click();
    await settle();
    fixture.detectChanges();
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${project.slug}/components/${bumps[0].repository}/bumps/${bumps[0].id}`,
    );
    // Following a row closes the menu.
    expect(panel.classList.contains('hidden')).toBe(true);
  });

  it('fetches again, once, after a burst of events that move bumps', async () => {
    const { fixture } = await opened();
    expect(names).toEqual(BUMP_EVENTS);
    vi.useFakeTimers();
    events.next({ id: '1', name: 'SoftwareRelease' });
    events.next({ id: '2', name: 'BuildSuccessful' });
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
    vi.useRealTimers();
    // The resource reads again on its next turn (qits-2146): let it run, then its request build.
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    await settle();
    http.expectOne(LIST).flush(maintenanceGoldenMaster('no pending bumps', 'listPendingBumps'));
    await settle();
    fixture.detectChanges();
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('#bumps-menu')?.textContent,
    ).toContain('No pending version bumps');
  });

  it('reads nothing before the first opening, and nothing more once the bumps loaded', async () => {
    const rendered = render();
    await settle();
    http.expectNone(LIST);
    rendered.button.click();
    rendered.fixture.detectChanges();
    await settle();
    http.expectOne(LIST).flush(maintenanceGoldenMaster('pending bumps', 'listPendingBumps'));
    await settle();
    await reopen(rendered);
    // The bumps loaded: an opening reads them only after a failure.
    http.expectNone(LIST);
  });
});
