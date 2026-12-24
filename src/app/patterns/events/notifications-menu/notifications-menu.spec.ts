import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { client as eventsClient } from '../../../api/events/client.gen';
import { provideHeyApiClient } from '../../../api/events/client/client.gen';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { RECENT_EVENTS } from '$core/events/events.consumes';
import { SelectedProject } from '$core/projects/selected-project';
import { eventsGoldenMaster } from '../../../../testing/golden-masters';
import { eventTime, NotificationsMenu } from './notifications-menu';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** A slug for qits-events' recorded project ("a project with recent events"). */
const SLUG = 'contract-00000005';
/** A project named by its UUID alone. */
const UNTOLD = '00000000-0000-4000-8000-000000000004';

/** The read of a project's events by its slug: the Events page's first page (qits-2948). */
const projectRead =
  (projectSlug: string) =>
  (req: { urlWithParams: string }): boolean => {
    const [path, search] = req.urlWithParams.split('?');
    const query = new URLSearchParams(search);
    return (
      path === '/events/api/events' &&
      query.getAll('attr').join() === `projectid=${projectSlug}` &&
      query.get('limit') === '50' &&
      query.get('order') === 'desc' &&
      [...query.keys()].length === 3
    );
  };

describe('NotificationsMenu', () => {
  let http: HttpTestingController;
  let events: Subject<DomainEvent>;
  const LIST = `/events/api/events?limit=${RECENT_EVENTS}`;
  /** The open project, as `SelectedProject` holds it: none at first (the root). */
  const slug = signal<string | undefined>(undefined);
  const project = signal<{ slug: string } | undefined>(undefined);

  beforeEach(() => {
    events = new Subject<DomainEvent>();
    slug.set(undefined);
    project.set(undefined);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(eventsClient),
        { provide: DomainEvents, useValue: { on: () => events.asObservable() } },
        { provide: SelectedProject, useValue: { slug, project } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  /** Opens the project `projectSlug`, as a navigation and the project list's answer do. */
  function openProject(projectSlug = SLUG) {
    slug.set(projectSlug);
    project.set({ slug: projectSlug });
  }

  afterEach(() => http.verify());

  function render() {
    const fixture = TestBed.createComponent(NotificationsMenu);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const button = element.querySelector('button')!;
    const panel = element.querySelector<HTMLElement>('#notifications-menu')!;
    return { fixture, button, panel };
  }

  it('fetches the newest events on its first opening, and lists them', async () => {
    const { fixture, button, panel } = render();
    expect(button.getAttribute('aria-label')).toBe('Notifications');
    await settle();
    http.expectNone(LIST);

    button.click();
    fixture.detectChanges();
    await settle();
    http.expectOne(LIST).flush(eventsGoldenMaster('a few recent events', 'listEvents'));
    await settle();
    fixture.detectChanges();
    const rows = [...panel.querySelectorAll('li')].map((li) =>
      li.textContent?.replace(/\s+/g, ' '),
    );
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain('DeploymentActive');
    expect(rows[0]).toContain('2026-01-01 00:00 UTC');
    expect(rows[0]).toContain('qits-projects is deployed');
  });

  it('puts an event from the live stream at the top, once the list is loaded', async () => {
    const { fixture, button, panel } = render();
    events.next({ id: 'early', name: 'BuildFailed' }); // before loading: dropped
    button.click();
    fixture.detectChanges();
    await settle();
    http.expectOne(LIST).flush(eventsGoldenMaster('no events', 'listEvents'));
    await settle();
    events.next({ id: 'late', name: 'SCMRelease', description: 'A release' });
    fixture.detectChanges();
    const names = [...panel.querySelectorAll('li')].map((li) => li.textContent);
    expect(names).toHaveLength(1);
    expect(names[0]).toContain('SCMRelease');
  });

  it('inside a project, reads only its events, the Events page’s query (qits-2906)', async () => {
    openProject();
    const { fixture, button, panel } = render();
    button.click();
    fixture.detectChanges();
    await settle();
    http.expectNone(LIST);
    http
      .expectOne(projectRead(SLUG))
      .flush(eventsGoldenMaster('a project with recent events', 'listEvents'));
    await settle();
    fixture.detectChanges();
    const rows = [...panel.querySelectorAll('li')].map((li) =>
      li.textContent?.replace(/\s+/g, ' '),
    );
    expect(rows).toHaveLength(4);
    expect(rows[0]).toContain('SCMPublishCommit');
    // No description recorded: what each concerns, as the Events page names it.
    expect(rows[0]).toContain('qits-ci-service · main');
    expect(rows[1]).toContain(`${SLUG}-42`);
    // What tells each apart from another of its name comes first (qits-2908).
    expect(rows[0]).toContain('89abcde · qits-ci-service · main');
    // No UUID on any row (epic qits-2909), though every recorded payload carries several.
    expect(panel.textContent).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
    );
    expect(rows[1]).toContain(`REPORTED → REFINED · ${SLUG}-42`);
    expect(rows[2]).toContain('BuildStatusChanged');
    expect(rows[2]).toContain('RUNNING → SUCCEEDED · VERIFY · qits-ci-service');
    expect(rows[3]).toContain('PENDING → READY · qits-ci-service · qits-ci-service-rr-12');
  });

  it('tells apart the packages one release publishes at one instant (qits-2908)', async () => {
    openProject();
    const { fixture, button, panel } = render();
    button.click();
    fixture.detectChanges();
    await settle();
    http.expectOne(projectRead(SLUG)).flush(eventsGoldenMaster('no events', 'listEvents'));
    await settle();
    const release = (id: string, packageName: string, packageType: string) =>
      events.next({
        id,
        name: 'SoftwareRelease',
        payload: JSON.stringify({
          packageName,
          packageType,
          projectId: SLUG,
          releaseRequestQualifiedId: 'qits-platform-access-monorepo-rr-275',
          repoName: 'qits-platform-access-monorepo',
          version: '2026.1130.171207',
        }),
      });
    release('jar', 'eu.wohlben.qits:qits-platform-access-contracts', 'maven');
    release('image', 'qits/qits-platform-access-mcp-service', 'docker');
    fixture.detectChanges();
    const rows = [...panel.querySelectorAll('li')].map((li) =>
      li.textContent?.replace(/\s+/g, ' '),
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain(
      'qits/qits-platform-access-mcp-service · docker · 2026.1130.171207 · qits-platform-access-monorepo',
    );
    expect(rows[1]).toContain(
      'eu.wohlben.qits:qits-platform-access-contracts · maven · 2026.1130.171207',
    );
  });

  it('reads nothing while the URL names a project that is not loaded yet', async () => {
    slug.set(SLUG);
    const { fixture, button } = render();
    button.click();
    fixture.detectChanges();
    await settle();
    http.expectNone(() => true);
    project.set({ slug: SLUG });
    fixture.detectChanges();
    await settle();
    http.expectOne(projectRead(SLUG)).flush(eventsGoldenMaster('no events', 'listEvents'));
  });

  it('puts only the project’s live events at the top', async () => {
    openProject();
    const { fixture, button, panel } = render();
    button.click();
    fixture.detectChanges();
    await settle();
    http.expectOne(projectRead(SLUG)).flush(eventsGoldenMaster('no events', 'listEvents'));
    await settle();
    events.next({ id: 'other', name: 'BuildFailed', payload: '{"projectId":"other"}' });
    events.next({ id: 'none', name: 'TargetLeaseChanged', payload: '{"targetId":"t"}' });
    events.next({ id: 'own', name: 'BuildFailed', payload: `{"projectId":"${SLUG}"}` });
    events.next({ id: 'slug', name: 'DeploymentStarted', payload: `{"projectId":"${SLUG}"}` });
    fixture.detectChanges();
    const names = [...panel.querySelectorAll('li')].map((li) => li.textContent);
    expect(names).toHaveLength(2);
    expect(names[0]).toContain('DeploymentStarted');
    expect(names[1]).toContain('BuildFailed');
  });

  it('reads the list again for a live event that does not say whose it is (qits-4958)', async () => {
    openProject();
    const { fixture, button, panel } = render();
    button.click();
    fixture.detectChanges();
    await settle();
    http.expectOne(projectRead(SLUG)).flush(eventsGoldenMaster('no events', 'listEvents'));
    await settle();
    events.next({ id: 'untold', name: 'BuildFailed', payload: `{"projectId":"${UNTOLD}"}` });
    fixture.detectChanges();
    await settle();
    // Not put on top: it may be another project's. The list by the slug has it if it is this one's.
    expect(panel.querySelectorAll('li')).toHaveLength(0);
    http
      .expectOne(projectRead(SLUG))
      .flush(eventsGoldenMaster('a project with recent events', 'listEvents'));
    await settle();
    fixture.detectChanges();
    expect(panel.querySelectorAll('li')).toHaveLength(4);
  });

  it('reads the list again when the open project changes, and drops the old one’s arrivals', async () => {
    openProject();
    const { fixture, button, panel } = render();
    button.click();
    fixture.detectChanges();
    await settle();
    http.expectOne(projectRead(SLUG)).flush(eventsGoldenMaster('no events', 'listEvents'));
    await settle();
    events.next({ id: 'own', name: 'BuildFailed', payload: `{"projectId":"${SLUG}"}` });
    fixture.detectChanges();
    expect(panel.querySelectorAll('li')).toHaveLength(1);

    openProject('other');
    fixture.detectChanges();
    await settle();
    http.expectOne(projectRead('other')).flush(eventsGoldenMaster('no events', 'listEvents'));
    await settle();
    fixture.detectChanges();
    expect(panel.querySelectorAll('li')).toHaveLength(0);

    // Back at the root: every project's newest again.
    slug.set(undefined);
    project.set(undefined);
    fixture.detectChanges();
    await settle();
    http.expectOne(LIST).flush(eventsGoldenMaster('a few recent events', 'listEvents'));
    await settle();
    fixture.detectChanges();
    expect(panel.querySelectorAll('li')).toHaveLength(3);
  });

  it('writes times the same way on every machine', () => {
    expect(eventTime('2026-01-01T12:34:56.789Z')).toBe('2026-01-01 12:34 UTC');
    expect(eventTime(undefined)).toBe('');
    expect(eventTime('soon')).toBe('soon');
  });
});
