import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page, userEvent } from 'vitest/browser';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { client as releaseClient } from '../../../api/release/client.gen';
import { DomainEvents, EVENT_SOURCE } from '$core/events/domain-events';
import { ProjectReleaseRequests } from '$core/projects/project-release-requests';
import { ReleaseMenu } from './release-menu';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { projectReleaseRequests } from '../../../../testing/browser/release-requests';

/**
 * Screenshots of the top bar's release menu, its requests from
 * `release-requests.ts`. The open project is the recorded one ("a project exists"): the URL
 * names its slug, and `SelectedProject` finds it in the recorded project list. The menu is drawn as
 * the shell draws it, handed the shell's release requests (`ProjectReleaseRequests`, qits-2146).
 *
 * A request's row is a declared exit (`open-menu-release-request:request`, epic qits-2000), followed
 * once to a stub of the request's page, at the anchor of the check that needs a person.
 */

/** The routed page under the menu; it renders nothing. */
@Component({ selector: 'app-test-page', template: `` })
class TestPage {}

/** The menu as the shell draws it: handed the shell's release requests. */
@Component({
  imports: [ReleaseMenu],
  template: `<app-release-menu [requests]="shared.resource" [state]="shared.state()" />`,
})
class Host {
  protected readonly shared = inject(ProjectReleaseRequests);
}

/** Runs the effects a read starts on, then the generated client's few awaits. */
const settle = () => {
  TestBed.tick();
  return new Promise((resolve) => setTimeout(resolve));
};

describe('ReleaseMenu (screenshots)', () => {
  let http: HttpTestingController;
  let projectId: string;
  let slug: string;

  beforeEach(async () => {
    const recorded = (await goldenMaster('a project exists', 'getProject')).project;
    projectId = recorded.slug;
    slug = recorded.slug;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'projects', component: TestPage },
          { path: 'projects/:slug', component: TestPage },
          { path: 'releases/requests/:requestId', component: TestPage },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(releaseClient),
        // No live stream in a screenshot: the real DomainEvents, on a stream that never connects.
        {
          provide: EVENT_SOURCE,
          useValue: () => ({ onmessage: null, onerror: null, readyState: 0, close: () => {} }),
        },
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    // The page a link opened shows the requests of all projects (qits-5892).
    http.match('/release/api/release-requests');
    http.verify();
  });

  /**
   * The menu at the right of a 400px-wide bar, room below it for the panel; nothing opened. The
   * open project's requests are asked for at once; the returned request is that ask, unanswered.
   */
  async function render() {
    await TestBed.inject(Router).navigateByUrl(`/projects/${slug}`);
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    // The host box takes no room, so the menu sits in the frame as it did on its own.
    const host = fixture.nativeElement as HTMLElement;
    host.style.display = 'contents';
    const element = host.parentElement!;
    element.style.cssText =
      'display:flex; justify-content:flex-end; width:25rem; height:26rem; padding:0.5rem; align-items:flex-start';
    fixture.detectChanges();
    await settle();
    // In the browser `SelectedProject` reads the project list on its own; answer it as recorded.
    http
      .expectOne('/projects/api/projects')
      .flush(await goldenMaster('a project exists', 'listProjects'));
    await settle();
    fixture.detectChanges();
    await settle();
    const requests = http.expectOne(`/release/api/release-requests?project=${projectId}`);
    return { fixture, frame: page.elementLocator(element), requests };
  }

  /** Opens the panel: it holds the requests only (qits-4006), so opening reads nothing more. */
  async function open(fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) {
    await userEvent.click(page.getByRole('button', { name: 'Release requests' }));
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
  }

  async function answered(fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) {
    await settle();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('is a closed lightning button with the pending count', async () => {
    const { fixture, frame, requests } = await render();
    requests.flush(await projectReleaseRequests('one in each state'));
    await answered(fixture);
    await expect
      .element(page.getByRole('button', { name: 'Release requests' }))
      .toHaveAttribute('aria-expanded', 'false');
    await expect.element(frame).toMatchScreenshot('closed', { kind: 'DATA' });
  });

  it('lists the pending release requests with their lifecycle in a line', async () => {
    const { fixture, frame, requests } = await render();
    requests.flush(await projectReleaseRequests('one in each state'));
    await answered(fixture);
    await open(fixture);
    http.expectNone(`/release/api/release-requests?project=${projectId}`);
    const panel = page.getByRole('region', { name: 'Pending release requests' });
    expect(panel.getByRole('listitem').elements()).toHaveLength(5);
    // The lifecycle line: phase chips and the quality gates' shield, labelled as the service names
    // each gate; the two needing a person are marked, with a red broken shield. The rows keep the
    // service's order (qits-3953).
    await expect.element(panel.getByTitle('Test: failed').first()).toBeVisible();
    await expect
      .element(panel.getByRole('img', { name: /Build: failed/ }).first())
      .toHaveAttribute('data-shield', 'failed');
    expect(
      panel
        .getByRole('link', { name: /csa-rr-3/ })
        .elements()
        .some((a) => a.getAttribute('title') === 'Look: Build'),
    ).toBe(true);
    // The finalized request is not pending, so the menu leaves it out.
    await expect.element(panel).not.toMatchTextContent('csa-rr-1');
    // The requests only: the runners and slots are the nodes menu's (qits-4006).
    await expect.element(panel).not.toMatchTextContent(/runners/);
    await expect.element(frame).toMatchScreenshot('open', { kind: 'DATA' });
  });

  it('open-menu-release-request request: a request opens its page at the check needing a person', async () => {
    const { fixture, requests } = await render();
    requests.flush(await projectReleaseRequests('one in each state'));
    await answered(fixture);
    await open(fixture);
    const panel = page.getByRole('region', { name: 'Pending release requests' });
    // The rows keep the service's order (qits-3953): the request that needs a person is the one
    // whose link opens at the check.
    const needing = panel
      .getByRole('link')
      .elements()
      .find((a) => a.getAttribute('href')?.includes('#'))!;
    const link = page.elementLocator(needing);
    const href = needing.getAttribute('href')!;
    expect(href).toMatch(new RegExp(`^/releases/requests/[^/#]+#.+`));
    await userEvent.click(link);
    await settle();
    await settle();
    expect(TestBed.inject(Router).url).toBe(href);
    // The request's page is no project's: its menu shows all projects' requests (qits-5892).
    http
      .expectOne('/release/api/release-requests')
      .flush(await projectReleaseRequests('one in each state'));
    await answered(fixture);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-menu-release-request:request',
    ]);
    await expect
      .element(page.getByRole('button', { name: 'Release requests' }))
      .toHaveAttribute('aria-expanded', 'false');
  });

  it('says so when nothing is pending', async () => {
    const { fixture, frame, requests } = await render();
    requests.flush(await projectReleaseRequests('none'));
    await answered(fixture);
    await open(fixture);
    await expect.element(frame).toMatchTextContent('No pending release requests');
    await expect.element(frame).toMatchScreenshot('empty', { kind: 'NO_DATA' });
  });

  it('shows the spinner while the requests load', async () => {
    const { fixture, frame, requests } = await render();
    await open(fixture);
    const panel = page.getByRole('region', { name: 'Pending release requests' });
    await expect.element(panel.getByRole('img', { name: 'Loading' })).toBeVisible();
    await expect.element(frame).toMatchScreenshot('loading', { kind: 'PENDING' });
    requests.flush(null, { status: 500, statusText: 'Server Error' });
    await answered(fixture);
  });

  it('shows the error icon when the requests fail', async () => {
    const { fixture, frame, requests } = await render();
    requests.flush(null, { status: 500, statusText: 'Server Error' });
    await answered(fixture);
    await open(fixture);
    // Opening after a failure asks again; that ask fails too.
    http
      .expectOne(`/release/api/release-requests?project=${projectId}`)
      .flush(null, { status: 500, statusText: 'Server Error' });
    await answered(fixture);
    const panel = page.getByRole('region', { name: 'Pending release requests' });
    await expect.element(panel.getByRole('img', { name: 'Failed to load' })).toBeVisible();
    // The empty note is always rendered and hidden by class; on an error it stays hidden.
    await expect.element(page.getByText('No pending release requests')).not.toBeVisible();
    await expect.element(frame).toMatchScreenshot('error', { kind: 'ERROR' });
  });

  it('shows all projects’ pending requests at root scope, navigates to a request, and closes with no extra fetch (qits-6087)', async () => {
    await TestBed.inject(Router).navigateByUrl('/projects');
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await settle();
    http.expectNone('/projects/api/projects');
    http
      .expectOne('/release/api/release-requests')
      .flush(await projectReleaseRequests('one in each state'));
    await answered(fixture);

    const button = page.getByRole('button', { name: 'Release requests' });
    await expect.element(button).toBeVisible();
    await expect.element(button).toHaveAttribute('aria-expanded', 'false');
    expect(button.element().textContent?.trim()).toBe('2');

    await open(fixture);
    http.expectNone('/release/api/release-requests');
    const panel = page.getByRole('region', { name: 'Pending release requests' });
    expect(panel.getByRole('listitem').elements()).toHaveLength(5);

    const needing = panel
      .getByRole('link')
      .elements()
      .find((a) => a.getAttribute('href')?.includes('#'))!;
    const href = needing.getAttribute('href')!;
    expect(href).toMatch(/^\/releases\/requests\/[^/#]+#.+/);
    await userEvent.click(page.elementLocator(needing));
    await settle();
    await settle();
    // Navigating to `/releases/requests/...` triggers `SelectedProject` to load the project list.
    http
      .expectOne('/projects/api/projects')
      .flush(await goldenMaster('a project exists', 'listProjects'));
    await answered(fixture);

    expect(TestBed.inject(Router).url).toBe(href);
    await expect.element(button).toHaveAttribute('aria-expanded', 'false');
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-menu-release-request:request',
    ]);
    // Root scope and unfiltered release request detail share the same all-projects read.
    http.expectNone('/release/api/release-requests');
  });
});
