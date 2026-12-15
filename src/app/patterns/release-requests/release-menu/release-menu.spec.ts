import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, inject, PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { client as releaseClient } from '../../../api/release/client.gen';
import { client as systemClient } from '../../../api/system/client.gen';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { ProjectReleaseRequests } from '$core/projects/project-release-requests';
import { SelectedProject } from '$core/projects/selected-project';
import {
  goldenMaster,
  releaseGoldenMasters,
  systemGoldenMaster,
} from '../../../../testing/golden-masters';
import { Subject } from 'rxjs';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { isPendingRelease, type ReleaseRequestEntry } from '$core/projects/projects.consumes';
import { attentionOf } from '$core/release-requests/release-lifecycle';
import { ReleaseMenu, REFRESH_DEBOUNCE_MS } from './release-menu';

/** Runs the effects a read starts on, then the generated client's few awaits. */
const settle = () => {
  TestBed.tick();
  return new Promise((resolve) => setTimeout(resolve));
};

/** The menu as the shell draws it: handed the shell's release requests. */
@Component({
  imports: [ReleaseMenu],
  template: `<app-release-menu [requests]="shared.resource" [state]="shared.state()" />`,
})
class Host {
  protected readonly shared = inject(ProjectReleaseRequests);
}

describe('ReleaseMenu', () => {
  let http: HttpTestingController;
  /** What a fake `DomainEvents` hands the menu. */
  let events: Subject<DomainEvent>;
  const project = signal<{ id: string; name: string; slug: string } | undefined>(undefined);
  const recorded = goldenMaster('a project exists', 'getProject').project;

  beforeEach(() => {
    events = new Subject<DomainEvent>();
    project.set(recorded);
    TestBed.configureTestingModule({
      providers: [
        // The browser: the shell's requests are read there only (the project list is a stub).
        { provide: PLATFORM_ID, useValue: 'browser' },
        // A clicked request link goes nowhere, but goes somewhere the router knows.
        provideRouter([{ path: '**', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(releaseClient),
        provideHeyApiClient(systemClient),
        provideTestPlatformOrigins(),
        { provide: DomainEvents, useValue: { on: () => events.asObservable() } },
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
        {
          provide: SelectedProject,
          useValue: { project, slug: signal(recorded.slug), url: signal('') },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  /** Opening the menu also reads qits-system's targets, for the runners and slots line. */
  const TARGETS = '/system/api/targets';

  // The tests below that open the menu are about the requests: their targets read is refused, which
  // hides the line (its own spec is `runner-slots.spec.ts`).
  afterEach(async () => {
    await settle();
    for (const read of http.match((r) => r.url === TARGETS))
      read.flush(null, { status: 403, statusText: 'Forbidden' });
    http.verify();
  });

  function render() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const element = fixture.debugElement.query(By.directive(ReleaseMenu))
      .nativeElement as HTMLElement;
    const button = element.querySelector('button')!;
    const panel = element.querySelector<HTMLElement>('#release-menu')!;
    return { fixture, element, button, panel };
  }

  it('is hidden while no project is open, and fetches nothing', async () => {
    project.set(undefined);
    const { element } = render();
    expect(element.classList.contains('hidden')).toBe(true);
    await settle();
    http.expectNone(`/release/api/projects/${recorded.id}/release-requests`);
  });

  it('fetches the requests as soon as a project is open, and counts those needing a person', async () => {
    const { fixture, button, panel } = render();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(panel.classList.contains('hidden')).toBe(true);
    await settle();
    http
      .expectOne(`/release/api/projects/${recorded.id}/release-requests`)
      .flush(goldenMaster('a project with pending release requests', 'listProjectReleaseRequests'));
    await settle();
    fixture.detectChanges();
    // The recorded REJECTED (a red build) and CONFLICTED requests need a person; with none it
    // would count all five pending ones.
    expect(button.textContent?.trim()).toBe('2');

    button.click(); // opens, from what the shell's read holds
    fixture.detectChanges();
    await settle();
    http.expectNone(`/release/api/projects/${recorded.id}/release-requests`);
    expect(panel.classList.contains('hidden')).toBe(false);
    expect(panel.querySelectorAll('li')).toHaveLength(5);
  });

  it('lists the pending requests in the order answered, each linking to its page there', async () => {
    const { fixture, button, panel } = render();
    await settle();
    const answer = goldenMaster(
      'a project with pending release requests',
      'listProjectReleaseRequests',
    ) as { requests: ReleaseRequestEntry[] };
    http.expectOne(`/release/api/projects/${recorded.id}/release-requests`).flush(answer);
    await settle();
    button.click();
    fixture.detectChanges();
    const links = Array.from(panel.querySelectorAll<HTMLAnchorElement>('li a'));
    const pending = answer.requests.filter(isPendingRelease);
    // qits-3953: the service's order is the order work runs; the menu does not sort it. A request
    // that needs a person links to what it needs.
    expect(links.map((a) => a.getAttribute('href'))).toEqual(
      pending.map((r) => {
        const needs = attentionOf(r);
        const page = `/projects/${recorded.slug}/releases/requests/${r.qualifiedId}`;
        return needs.length ? `${page}#${needs[0].anchor}` : page;
      }),
    );
    expect(pending.filter((r) => attentionOf(r).length > 0).length).toBe(2);
    // Each row is named by its logical id (`<repository>-rr-<n>`).
    expect(links.map((a) => a.querySelector('span')?.textContent?.trim())).toEqual(
      pending.map((r) => r.qualifiedId),
    );
    expect(links[0].textContent).toMatch(/-rr-\d+/);

    links[0].click();
    fixture.detectChanges();
    expect(panel.classList.contains('hidden')).toBe(true);
  });

  it('keeps the order work runs in and shows each request’s place in the queue', async () => {
    const { fixture, button, panel } = render();
    await settle();
    const answer = releaseGoldenMasters.body<{ requests: ReleaseRequestEntry[] }>(
      'a project with steps running, next and waiting',
      'listProjectReleaseRequests',
    );
    http.expectOne(`/release/api/projects/${recorded.id}/release-requests`).flush(answer);
    await settle();
    button.click();
    fixture.detectChanges();
    const pending = answer.requests.filter(isPendingRelease);
    const rows = Array.from(panel.querySelectorAll<HTMLElement>('li'));
    expect(rows.map((li) => li.querySelector('a span')?.textContent?.trim())).toEqual(
      pending.map((r) => r.qualifiedId),
    );
    expect(rows.map((li) => li.querySelector('[data-queue]')?.textContent?.trim() ?? '')).toEqual(
      pending.map((r) =>
        r.queue?.group === 'RUNNING'
          ? 'running'
          : r.queue?.group === 'NEXT'
            ? `next #${r.queue.position}`
            : r.queue?.group === 'WAITING'
              ? 'waiting'
              : '',
      ),
    );
  });

  it('fetches again, once, after a burst of events about the open project', async () => {
    const { fixture } = render();
    await settle();
    http
      .expectOne(`/release/api/projects/${recorded.id}/release-requests`)
      .flush(goldenMaster('a project with no release requests', 'listProjectReleaseRequests'));
    await settle();
    vi.useFakeTimers();
    const ofThisProject = JSON.stringify({ projectId: recorded.id });
    events.next({ id: '1', name: 'ReleaseRequestChanged', payload: ofThisProject });
    events.next({ id: '2', name: 'BuildSuccessful', payload: ofThisProject });
    events.next({ id: '3', name: 'BuildFailed', payload: JSON.stringify({ projectId: 'other' }) });
    // A deployment names no project; with nothing RELEASED waiting for one, it is ignored.
    events.next({ id: '4', name: 'DeploymentActive', payload: '{"applicationName":"x"}' });
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
    vi.useRealTimers();
    await settle();
    http
      .expectOne(`/release/api/projects/${recorded.id}/release-requests`)
      .flush(goldenMaster('a project with pending release requests', 'listProjectReleaseRequests'));
    await settle();
    fixture.detectChanges();
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('button')?.textContent?.trim(),
    ).toBe('2');
  });

  it('closes on Escape, returning the focus to its button, and on a click outside', async () => {
    const { fixture, button, panel } = render();
    await settle();
    http
      .expectOne(`/release/api/projects/${recorded.id}/release-requests`)
      .flush(goldenMaster('a project with no release requests', 'listProjectReleaseRequests'));
    button.click();
    fixture.detectChanges();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(panel.classList.contains('hidden')).toBe(true);
    expect(document.activeElement).toBe(button);

    button.click();
    fixture.detectChanges();
    document.body.click();
    fixture.detectChanges();
    expect(panel.classList.contains('hidden')).toBe(true);
  });

  it('reads the targets on opening and shows the runners and slots line above the list', async () => {
    const { fixture, button, panel } = render();
    await settle();
    http
      .expectOne(`/release/api/projects/${recorded.id}/release-requests`)
      .flush(goldenMaster('a project with no release requests', 'listProjectReleaseRequests'));
    await settle();
    expect(panel.querySelector('app-runner-slots')?.textContent?.trim()).toBe('');
    button.click();
    fixture.detectChanges();
    await settle();
    http
      .expectOne(TARGETS)
      .flush(systemGoldenMaster('a connected target with leases', 'listTargets'));
    await settle();
    fixture.detectChanges();
    const line = panel.querySelector('app-runner-slots')!;
    expect(line.nextElementSibling?.tagName).toBe('UI-SPINNER');
    expect(line.textContent).toContain('runners: 1');
    expect(line.textContent).toContain('slots:');
  });
});
