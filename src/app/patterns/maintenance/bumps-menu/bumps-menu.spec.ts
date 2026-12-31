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
import { goldenMaster, maintenanceGoldenMaster } from '../../../../testing/golden-masters';
import { BUMP_EVENTS, bumpState, BumpsMenu, REFRESH_DEBOUNCE_MS } from './bumps-menu';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** Where a bump's link leads, and the open project's page: they render nothing. */
@Component({ template: '' })
class Stub {}

describe('bumpState', () => {
  it('says how each bump stands, and does not call pact states owed', () => {
    const labels = ['HELD', 'BLOCKED', 'READY', 'NEXT_RELEASE'].map(
      (reason) => bumpState({ repository: 'r', reason, blockedBy: [], changes: [] }).label,
    );
    expect(labels).toEqual(['IN FLIGHT', 'WAITING', 'OWED', 'NEXT RELEASE']);
  });
});

describe('BumpsMenu', () => {
  let http: HttpTestingController;
  let events: Subject<DomainEvent>;
  let names: readonly string[];
  const LIST = '/maintenance/api/bumps/standing';
  const HELD_AND_BLOCKED = 'bumps held and blocked';

  beforeEach(() => {
    events = new Subject<DomainEvent>();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'projects/:slug', component: Stub },
          { path: 'projects/:slug/components/:repo/release-requests', component: Stub },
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
    http.expectOne(LIST).flush(maintenanceGoldenMaster(HELD_AND_BLOCKED, 'getBumpStanding'));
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

  it('fetches the standing on its first opening, and lists every owed bump with how it stands', async () => {
    const { button, panel } = await opened();
    expect(button.getAttribute('aria-label')).toBe('Version bumps');
    expect(panel.textContent?.replace(/\s+/g, ' ')).toContain('2 owed, 1 in flight');
    const rows = [...panel.querySelectorAll('ui-spinner > ul > li')].map((li) =>
      li.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('contract-service');
    expect(rows[0]).toContain('WAITING');
    expect(rows[0]).toContain('waits on contract-javalib');
    expect(rows[0]).toContain('eu.wohlben.qits:contract-core 2026.811.1 → 2026.821.1 maven');
    expect(rows[1]).toContain('contract-javalib');
    expect(rows[1]).toContain('IN FLIGHT');
    expect(rows[1]).toContain('eu.wohlben.qits:qits-eventstream 2026.811.1 → 2026.821.3 maven');
    expect(panel.textContent).not.toContain('No version bumps owed');
  });

  it('says a READY one is owed', async () => {
    const rendered = render();
    rendered.button.click();
    rendered.fixture.detectChanges();
    await settle();
    http
      .expectOne(LIST)
      .flush(maintenanceGoldenMaster('bumps owed to a repository', 'getBumpStanding'));
    await settle();
    rendered.fixture.detectChanges();
    const row = rendered.panel.querySelector('ui-spinner > ul > li')?.textContent;
    expect(row).toContain('contract-service');
    expect(row).toContain('OWED');
    expect(row).not.toContain('waits on');
  });

  it('links no row while no project is open', async () => {
    const { panel } = await opened();
    expect(panel.querySelectorAll('ui-spinner > ul > li')).toHaveLength(2);
    expect(panel.querySelectorAll('ui-spinner > ul > li a')).toHaveLength(0);
  });

  it('open-menu-bump requests: links each row’s repository to its release requests in the open project', async () => {
    const project = goldenMaster('a project exists', 'listProjects').entries[0].project;
    await TestBed.inject(Router).navigateByUrl(`/projects/${project.slug}`);
    const { panel, fixture } = await opened();
    // `SelectedProject` reads the project list once the URL names a project; the slug is enough.
    for (const read of http.match('/projects/api/projects')) {
      read.flush(goldenMaster('a project exists', 'listProjects'));
    }
    const owed = maintenanceGoldenMaster(HELD_AND_BLOCKED, 'getBumpStanding').standing;
    const links = [...panel.querySelectorAll<HTMLAnchorElement>('ui-spinner > ul > li a')];
    expect(links.map((a) => a.textContent?.trim())).toEqual(
      owed.map((entry: { repository: string }) => entry.repository),
    );
    expect(links.map((a) => a.getAttribute('href'))).toEqual(
      owed.map(
        (entry: { repository: string }) =>
          `/projects/${project.slug}/components/${entry.repository}/release-requests`,
      ),
    );
    expect(links[0].getAttribute('data-qits-outcome')).toBe('open-menu-bump:requests');
    links[0].click();
    await settle();
    fixture.detectChanges();
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${project.slug}/components/${owed[0].repository}/release-requests`,
    );
    // Following a row closes the menu.
    expect(panel.classList.contains('hidden')).toBe(true);
  });

  it('fetches again, once, after a burst of events that move bumps', async () => {
    const { fixture } = await opened();
    expect(names).toEqual(BUMP_EVENTS);
    vi.useFakeTimers();
    events.next({ id: '1', name: 'SoftwareRelease' });
    events.next({ id: '2', name: 'ReleaseRequestStateChanged' });
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
    vi.useRealTimers();
    // The resource reads again on its next turn (qits-2146): let it run, then its request build.
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    await settle();
    http.expectOne(LIST).flush(maintenanceGoldenMaster('nothing owed a bump', 'getBumpStanding'));
    await settle();
    fixture.detectChanges();
    const panel = (fixture.nativeElement as HTMLElement).querySelector('#bumps-menu');
    expect(panel?.textContent).toContain('No version bumps owed');
    expect(panel?.textContent).not.toContain('in flight');
  });

  it('reads nothing before the first opening, and nothing more once the bumps loaded', async () => {
    const rendered = render();
    await settle();
    http.expectNone(LIST);
    rendered.button.click();
    rendered.fixture.detectChanges();
    await settle();
    http.expectOne(LIST).flush(maintenanceGoldenMaster(HELD_AND_BLOCKED, 'getBumpStanding'));
    await settle();
    await reopen(rendered);
    // The bumps loaded: an opening reads them only after a failure.
    http.expectNone(LIST);
  });
});
