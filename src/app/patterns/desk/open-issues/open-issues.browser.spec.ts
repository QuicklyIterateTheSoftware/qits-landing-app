import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DestroyRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AllOpenIssues } from '$core/work/all-open-issues';
import { provideRouter, Router } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page, userEvent } from 'vitest/browser';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { DomainEvents, EVENT_SOURCE } from '$core/events/domain-events';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { provideQitsWorkBriefs, workLink } from '$core/work/work-briefs';
import { OpenIssues } from './open-issues';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const OPEN_ISSUES = 'two projects with open issues';
const OPEN_ISSUE = 'a project with an open issue';

/**
 * Screenshots of the Desk's open issues (qits-1819), 40rem wide, on qits-projects' "two projects
 * with open issues" (`listWork`, qits-5417). The first issue's own read (`getWork`,
 * `app-issue-description`) is that of "a project with an open issue" (qits-2039), whose description
 * shows below its title; the second's is recorded nowhere and fails, which draws none.
 *
 * An issue's id opens its page via `<qits-work-ref lazy>` (`open-work-ref:opened`, epic qits-2000),
 * shown by `open-issue` and followed once, to a stub of the issue's page.
 */
describe('OpenIssues (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'work/detail/:id', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideTestPlatformOrigins(),
        // Work references in the issues: no briefs, app's work link (`open-work-ref:opened`).
        workLink,
        provideQitsWorkBriefs(async () => []),
        // No live stream in a screenshot: the real DomainEvents, on a stream that never connects.
        {
          provide: EVENT_SOURCE,
          useValue: () => ({ onmessage: null, onerror: null, readyState: 0, close: () => {} }),
        },
        // The work's `refreshOn` (qits-2146) follows that stream.
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** The recorded project's open issues, its work and the issue's description answered. */
  async function shown() {
    const list = await goldenMaster(OPEN_ISSUES, 'listWork');
    const issue = await goldenMaster(OPEN_ISSUE, 'getWork');
    const fixture = TestBed.createComponent(OpenIssues);
    const all = TestBed.inject(AllOpenIssues);
    all.follow(fixture.debugElement.injector.get(DestroyRef));
    fixture.componentRef.setInput('read', all.resource);
    (fixture.nativeElement as HTMLElement).style.width = '40rem';
    fixture.detectChanges();
    await settle();
    http.expectOne('/projects/api/work?archetype=ISSUE&status=OPEN').flush(list);
    // Not `whenStable()`: the issue's own read, which drawing the row starts, is a pending task
    // until it is answered (qits-2146). Draw the row, and run the effect that starts that read.
    for (let i = 0; i < 3; i++) {
      await settle();
      TestBed.tick();
    }
    fixture.detectChanges();
    await settle();
    // No project list: `SelectedProject` reads it once a URL names a project (qits-2146).
    http.expectNone('/projects/api/projects');
    for (const { qualifiedId } of list.entities) {
      const read = http.expectOne(`/projects/api/work/${qualifiedId}`);
      if (qualifiedId === issue.qualifiedId) read.flush(issue);
      else read.flush(null, { status: 404, statusText: 'Not Found' });
    }
    await settle();
    await fixture.whenStable();
    fixture.detectChanges();
    const locator = page.elementLocator(fixture.nativeElement as HTMLElement);
    await expect.element(locator).toMatchTextContent(issue.title);
    if (issue.description) {
      await expect
        .poll(() => {
          const div = (fixture.nativeElement as HTMLElement).querySelector(
            'app-issue-description ui-markdown > div',
          );
          return !!div && !div.classList.contains('hidden');
        })
        .toBe(true);
    }
    return { locator, issue };
  }

  it('lists an open issue, its id opening a work-ref popover', async () => {
    const { locator, issue } = await shown();
    await expect
      .element(locator.getByRole('button', { name: issue.qualifiedId, exact: true }))
      .toBeVisible();
    await commands.parkPointer();
    await expect.element(locator).toMatchScreenshot('open-issue', { kind: 'DATA' });
  });

  it('open-work-ref opened: an issue’s id opens its page via the popover', async () => {
    const { locator, issue } = await shown();
    await userEvent.click(locator.getByRole('button', { name: issue.qualifiedId, exact: true }));
    await userEvent.click(
      locator.getByRole('tooltip').getByRole('link', { name: issue.qualifiedId, exact: true }),
    );
    await settle();
    // The URL names a project now, so the list the texts' references are checked against is read.
    http
      .expectOne('/projects/api/projects')
      .flush(await goldenMaster('a project exists', 'listProjects'));
    expect(TestBed.inject(Router).url).toBe(`/work/detail/${issue.qualifiedId}`);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-work-ref:opened',
    ]);
  });

  it('says that the issues could not be read, with Retry', async () => {
    const fixture = TestBed.createComponent(OpenIssues);
    const all = TestBed.inject(AllOpenIssues);
    all.follow(fixture.debugElement.injector.get(DestroyRef));
    fixture.componentRef.setInput('read', all.resource);
    (fixture.nativeElement as HTMLElement).style.width = '40rem';
    fixture.detectChanges();
    await settle();
    http
      .expectOne('/projects/api/work?archetype=ISSUE&status=OPEN')
      .flush(null, { status: 503, statusText: 'Unavailable' });
    await settle();
    await fixture.whenStable();
    fixture.detectChanges();
    const locator = page.elementLocator(fixture.nativeElement as HTMLElement);
    await expect
      .element(locator.getByRole('alert'))
      .toMatchTextContent('The open issues could not be read.');
    await commands.parkPointer();
    await expect.element(locator).toMatchScreenshot('error', { kind: 'ERROR' });
  });

  it('renders Markdown headings, lists, emphasis, and code blocks inside a Desk issue card (qits-6042)', async () => {
    const list = await goldenMaster(OPEN_ISSUES, 'listWork');
    const markdownItem = await goldenMaster('an epic in detail', 'getWork');

    const fixture = TestBed.createComponent(OpenIssues);
    const all = TestBed.inject(AllOpenIssues);
    all.follow(fixture.debugElement.injector.get(DestroyRef));
    fixture.componentRef.setInput('read', all.resource);
    (fixture.nativeElement as HTMLElement).style.width = '40rem';
    fixture.detectChanges();
    await settle();

    http.expectOne('/projects/api/work?archetype=ISSUE&status=OPEN').flush(list);
    for (let i = 0; i < 3; i++) {
      await settle();
      TestBed.tick();
    }
    fixture.detectChanges();
    await settle();

    for (const { qualifiedId } of list.entities) {
      const read = http.expectOne(`/projects/api/work/${qualifiedId}`);
      if (qualifiedId === markdownItem.qualifiedId) read.flush(markdownItem);
      else read.flush(null, { status: 404, statusText: 'Not Found' });
    }
    await settle();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const locator = page.elementLocator(host);
    await expect.element(locator.getByRole('heading', { name: 'Why' })).toBeVisible();
    await expect.element(locator.getByRole('heading', { name: 'What' })).toBeVisible();
    expect(host.querySelector('app-issue-description strong')?.textContent).toBe('CSV export');
    expect(host.querySelector('app-issue-description pre code')?.textContent).toContain(
      'GET /billing/api/invoices/export',
    );
    expect(host.querySelector('li > p')).toBeNull();
  });
});
