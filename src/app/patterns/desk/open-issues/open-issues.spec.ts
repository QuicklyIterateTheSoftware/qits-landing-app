import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DestroyRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AllOpenIssues } from '$core/work/all-open-issues';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { DomainEvents } from '$core/events/domain-events';
import { SelectedProject } from '$core/projects/selected-project';
import { provideQitsWorkBriefs } from '$core/work/work-briefs';
import { NEVER } from 'rxjs';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { openIssues } from '$core/work/open-issues';
import { OpenIssues } from './open-issues';
import { resourceStub } from '../../../../testing/resource-stub';
import { testWorkLink } from '../../../../testing/work-link';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const issue = {
  qualifiedId: 'qits-7',
  projectSlug: 'qits',
  archetype: 'ISSUE',
  status: 'OPEN',
  title: 'CI retry refused',
} as const;

const OPEN = '/projects/api/work?archetype=ISSUE&status=OPEN';

describe('openIssues', () => {
  it('keeps the open issues and nothing else', () => {
    expect(
      openIssues([
        issue,
        { ...issue, qualifiedId: 'qits-8', status: 'RESOLVED' },
        { ...issue, qualifiedId: 'qits-9', status: 'OBSOLETE' },
        { ...issue, qualifiedId: 'qits-10', archetype: 'TICKET', status: 'REPORTED' },
      ]).map((entry) => entry.qualifiedId),
    ).toEqual(['qits-7']);
  });
});

describe('OpenIssues', () => {
  /** The briefs the descriptions' work ids ask for, by project. */
  let asked: [string, readonly string[]][];

  async function render(
    description = 'A person must lift the lease.',
    title: string = issue.title,
  ) {
    asked = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        testWorkLink,
        {
          provide: SelectedProject,
          useValue: {
            projects: resourceStub({ entries: [{ project: { slug: 'nodes', name: 'Nodes' } }] }),
          },
        },
        provideQitsWorkBriefs(async (project, ids) => {
          asked.push([project, ids]);
          return [];
        }),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        // The open issues follow the domain events: a stream that never delivers.
        { provide: DomainEvents, useValue: { on: () => NEVER } },
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(OpenIssues);
    const all = TestBed.inject(AllOpenIssues);
    all.follow(fixture.debugElement.injector.get(DestroyRef));
    fixture.componentRef.setInput('read', all.resource);
    fixture.detectChanges();
    await settle();
    http.expectOne(OPEN).flush({ entities: [{ ...issue, title }] });
    await settle();
    fixture.detectChanges();
    await settle();
    // The issue's own read, for its description (`app-issue-description`): no thread with it.
    http.expectOne('/projects/api/work/qits-7').flush({
      ...issue,
      title,
      description,
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, http, element: fixture.nativeElement as HTMLElement };
  }

  it("draws the project's work ids in the description as references (qits-1898)", async () => {
    const { element } = await render('Retry once qits-5 is released.');
    await settle();
    const ref = element.querySelector('li app-issue-description qits-work-ref');
    expect(ref?.textContent?.trim()).toBe('qits-5');
    expect(
      element.querySelector('li app-issue-description ui-markdown > div')?.textContent?.trim(),
    ).toBe('Retry once qits-5 is released.');
    expect(element.querySelector('li > p')).toBeNull();
    expect(asked).toEqual([['qits', ['qits-5']]]);
  });

  it('renders Markdown links, inline code, and logical references in the description (qits-6042)', async () => {
    const { element } = await render(
      'Open [Agent configuration](/agent-configuration) or run `qits workspaces sign-in --harness claude --renew` after qits-5 for @desk.',
    );
    const desc = element.querySelector('li app-issue-description')!;
    const link = desc.querySelector<HTMLAnchorElement>('a[href="/agent-configuration"]');
    expect(link?.textContent).toBe('Agent configuration');
    expect(desc.querySelector('code')?.textContent).toBe(
      'qits workspaces sign-in --harness claude --renew',
    );
    expect(desc.querySelector('qits-work-ref')?.textContent?.trim()).toBe('qits-5');
    expect(desc.querySelector('qits-text-ref a')?.getAttribute('href')).toBe('/desk');
    expect(asked).toEqual([['qits', ['qits-5']]]);
  });

  it("draws the ids in an issue's title as references (qits-5272)", async () => {
    const title = 'Schedule two bugs of project nodes: nodes-4 and nodes-5, after qits-6';
    const { element } = await render(undefined, title);
    const heading = element.querySelector('li qits-commit-message')!;
    expect(heading.textContent).toBe(title);
    expect(heading.closest('a, button')).toBeNull();
    expect([...heading.querySelectorAll('qits-work-ref')].map((ref) => ref.textContent)).toEqual([
      'nodes-4',
      'nodes-5',
      'qits-6',
    ]);
    expect(asked).toEqual([
      ['nodes', ['nodes-4', 'nodes-5']],
      ['qits', ['qits-6']],
    ]);
  });

  it("uses each issue's own project for its link and the references in its texts (qits-5417)", async () => {
    const { fixture, http, element } = await render('Wait for qits-5.');
    // The list again, with an issue of another project beside the first.
    button(element, 'Resolve').click();
    await settle();
    http.expectOne('/projects/api/work/qits-7/status').flush({ status: 'RESOLVED' });
    await settle();
    TestBed.tick();
    await settle();
    const other = { ...issue, qualifiedId: 'nodes-3', projectSlug: 'nodes', title: 'See nodes-4' };
    http.expectOne(OPEN).flush({ entities: [issue, other] });
    await settle();
    fixture.detectChanges();
    await settle();
    http.expectOne('/projects/api/work/nodes-3').flush({ ...other, description: 'After idea:9.' });
    await settle();
    fixture.detectChanges();
    const rows = [...element.querySelectorAll('li')];
    expect(rows.map((row) => row.querySelector('span')?.textContent?.trim())).toEqual([
      'qits',
      'nodes',
    ]);
    const hrefs = rows.map((row) => {
      row.querySelector<HTMLButtonElement>('qits-work-ref button.qits-work-ref')!.click();
      fixture.detectChanges();
      return row.querySelector('qits-work-ref a.qits-work-ref-link')?.getAttribute('href');
    });
    expect(hrefs).toEqual(['/work/detail/qits-7', '/work/detail/nodes-3']);
    expect(asked).toContainEqual(['nodes', ['nodes-4']]);
  });

  const button = (element: HTMLElement, text: string) =>
    Array.from(element.querySelectorAll('button')).find((b) => b.textContent?.includes(text))!;

  function type(element: HTMLElement, value: string) {
    const area = element.querySelector('textarea')!;
    area.value = value;
    area.dispatchEvent(new Event('input'));
  }

  it('shows an open issue with its short text', async () => {
    const { element } = await render();
    expect(element.textContent).toContain('qits-7');
    expect(element.textContent).toContain('A person must lift the lease.');
  });

  it('writes the answer on the thread, then resolves', async () => {
    const { fixture, http, element } = await render();
    type(element, 'Lease lifted.');
    fixture.detectChanges();
    button(element, 'Resolve').click();
    await settle();

    const comment = http.expectOne('/projects/api/work/qits-7/comments');
    expect(comment.request.body).toEqual({ body: 'Lease lifted.' });
    comment.flush({ comment: { id: 'c-1', body: 'Lease lifted.' } });
    await settle();
    await settle();

    const move = http.expectOne('/projects/api/work/qits-7/status');
    expect(move.request.body).toEqual({ target: 'RESOLVED' });
    move.flush({ status: 'RESOLVED' });
    await settle();
    TestBed.tick();
    await settle();
    // The move went through: the open issues are read again, and the issue leaves the list.
    http.expectOne(OPEN).flush({ entities: [] });
    await settle();
    fixture.detectChanges();
    expect(element.querySelectorAll('li')).toHaveLength(0);
  });

  it('shows the refusal when a comment is refused', async () => {
    const { fixture, http, element } = await render();
    type(element, 'No.');
    fixture.detectChanges();
    button(element, 'Comment').click();
    await settle();
    http
      .expectOne('/projects/api/work/qits-7/comments')
      .flush({ message: 'nope' }, { status: 403, statusText: 'Forbidden' });
    await settle();
    fixture.detectChanges();
    expect(element.querySelector('li [role=alert]')?.textContent).toContain('403');
  });

  it('lists the oldest first and says when more are open (qits-5417)', async () => {
    const { fixture, http, element } = await render();
    const hint = element.querySelector('[data-truncated]')!;
    expect(hint.classList).toContain('hidden');
    button(element, 'Resolve').click();
    await settle();
    http.expectOne('/projects/api/work/qits-7/status').flush({ status: 'RESOLVED' });
    await settle();
    TestBed.tick();
    await settle();
    const late = { ...issue, createdAt: '2026-12-02T09:00:00Z' };
    const old = { ...issue, qualifiedId: 'qits-3', createdAt: '2026-12-01T09:00:00Z' };
    http.expectOne(OPEN).flush({ truncated: true, entities: [late, old] });
    await settle();
    fixture.detectChanges();
    await settle();
    http.expectOne('/projects/api/work/qits-3').flush(old);
    await settle();
    fixture.detectChanges();
    expect(
      [...element.querySelectorAll('li > div > qits-work-ref button.qits-work-ref')].map(
        (trigger) => trigger.textContent,
      ),
    ).toEqual(['qits-3', 'qits-7']);
    expect(hint.classList).not.toContain('hidden');
    expect(hint.textContent?.trim()).toBe(
      'Only the newest 2 open issues are shown; more are open.',
    );
  });

  it('says a failed read, with Retry, not that nothing waits (qits-5417)', async () => {
    const { fixture, http, element } = await render();
    const failure = element.querySelector('ui-load-failure')!;
    const nothing = [...element.querySelectorAll('p')].find((p) =>
      p.textContent?.includes('Nothing waits on a person'),
    )!;
    expect(failure.classList).toContain('hidden');
    // Read again after a Resolve, which fails: the issues last read stay.
    button(element, 'Resolve').click();
    await settle();
    http.expectOne('/projects/api/work/qits-7/status').flush({ status: 'RESOLVED' });
    await settle();
    TestBed.tick();
    await settle();
    http.expectOne(OPEN).flush(null, { status: 503, statusText: 'Unavailable' });
    await settle();
    fixture.detectChanges();
    expect(failure.classList).not.toContain('hidden');
    expect(failure.querySelector('[role=alert]')?.textContent).toContain('could not be read');
    expect(nothing.classList).toContain('hidden');
    expect(element.querySelectorAll('li')).toHaveLength(1);

    button(element, 'Retry').click();
    TestBed.tick();
    await settle();
    http.expectOne(OPEN).flush({ entities: [] });
    await settle();
    fixture.detectChanges();
    expect(failure.classList).toContain('hidden');
    expect(nothing.classList).not.toContain('hidden');
  });
});
