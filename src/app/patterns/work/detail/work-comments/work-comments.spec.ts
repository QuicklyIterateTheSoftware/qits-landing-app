import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { provideQitsWorkBriefs } from '$core/work/work-briefs';
import { ActiveAgents } from '$core/workspaces/active-agents';
import { NEVER, of } from 'rxjs';
import { client as projectsClient } from '../../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../../api/projects/client/client.gen';
import { client as workspacesClient } from '../../../../api/workspaces/client.gen';
import { FakeLiveStreams } from '../../../../../testing/live-release';
import type { CommentEntry, WorkThread } from '$core/work/work-detail.consumes';
import { resourceStub } from '../../../../../testing/resource-stub';
import { goldenMaster, projectsGoldenMasters } from '../../../../../testing/golden-masters';
import { provideTestPlatformOrigins } from '../../../../../testing/platform-origins';
import { WorkComments } from './work-comments';
import { testWorkLink } from '../../../../../testing/work-link';
import {
  imageUploads,
  pastedImageMarkdown,
  pasteFiles,
  pngFile,
} from '../../../../../testing/image-paste';
import { UPLOADING } from '$core/images/image-paste';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const COMMENTED = 'a ticket with a comment';

describe('WorkComments', () => {
  let http: HttpTestingController;
  const ref = projectsGoldenMasters.operation(COMMENTED, 'listWorkComments').params['qualifiedId'];
  // The recorded fixture predates `editable`/`authorAgentOf` (qits-1452): the installed
  // `@qits/projects-golden-masters` is bumped only on qits-projects-service's release, which has
  // not happened for this field yet. Its thread is the caller's own, so `editable: true` is what
  // the provider now records for it (its own golden-masters/a-ticket-with-a-comment already does);
  // make that explicit here until the devDependency catches up.
  const thread = (): CommentEntry[] =>
    goldenMaster(COMMENTED, 'listWorkComments').entries.map((e: { comment: CommentEntry }) => ({
      ...e.comment,
      editable: true,
    }));

  /** The briefs the comments' work ids ask for, by project. */
  let asked: [string, readonly string[]][];

  beforeEach(() => {
    asked = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(workspacesClient),
        provideTestPlatformOrigins(),
        testWorkLink,
        provideQitsWorkBriefs(async (project, ids) => {
          asked.push([project, ids]);
          return [];
        }),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** The slug the recorded thread's ticket is in: its qualified id less its number. */
  const slug = ref.replace(/-\d+$/, '');

  function render(comments: readonly CommentEntry[] = thread()) {
    const fixture = TestBed.createComponent(WorkComments);
    fixture.componentRef.setInput(
      'comments',
      resourceStub<WorkThread>({ entries: comments.map((comment) => ({ comment })) }),
    );
    fixture.componentRef.setInput('entry', { qualifiedId: ref, archetype: 'TICKET' });
    fixture.componentRef.setInput('project', slug);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const box = element.querySelector<HTMLTextAreaElement>('textarea[aria-label="Add a comment"]')!;
    const button = () =>
      [...element.querySelectorAll('button')].find((b) =>
        b.textContent?.trim().startsWith('Comment'),
      )!;
    const type = (text: string) => {
      box.value = text;
      box.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    return { fixture, element, box, button, type };
  }

  it('says there are no comments only once the thread is read (qits-5076)', () => {
    const shown = (comments: WorkThread | Error | undefined) => {
      const { fixture, element } = render();
      fixture.componentRef.setInput('comments', resourceStub<WorkThread>(comments));
      fixture.detectChanges();
      const text = [...element.querySelectorAll('p')].find(
        (p) => p.textContent.trim() === 'No comments yet',
      );
      return !text?.matches('.invisible, .hidden');
    };
    expect(shown(undefined)).toBe(false);
    expect(shown(new Error('refused'))).toBe(false);
    expect(shown({ entries: [] })).toBe(true);
  });

  it('draws the thread, and a box that names the archetype', () => {
    const { element, box } = render();
    expect(element.querySelectorAll('li').length).toBe(thread().length);
    expect(box.placeholder).toBe('Say something about this ticket.');
  });

  it("draws the project's work ids in a comment as references (qits-1898)", async () => {
    const first = thread()[0];
    const { fixture, element } = render([
      { ...first, body: `Same cause as ${ref}, see \`${slug}-2\`.` },
    ]);
    // The Markdown parser loads on first use; let the import settle.
    await new Promise((resolve) => setTimeout(resolve, 50));
    await fixture.whenStable();
    fixture.detectChanges();
    await settle();
    const refs = [...element.querySelectorAll('li qits-work-ref')];
    expect(refs.map((r) => r.textContent?.trim())).toEqual([ref, `${slug}-2`]);
    expect(asked).toEqual([[slug, [ref, `${slug}-2`]]]);
  });

  it("names a person's comment by its author's name, not by an id", () => {
    const first = { ...thread()[0], authorAgentOf: null, author: 'an-id', authorName: 'wohlben' };
    const { element } = render([first]);
    const byline = element.querySelector('li p')!;
    expect(byline.textContent).toContain('wohlben');
    expect(byline.textContent).not.toContain('an-id');
  });

  it('shows the author of a comment without a name', () => {
    const first = { ...thread()[0], authorAgentOf: null, author: 'an-id', authorName: null };
    const { element } = render([first]);
    expect(element.querySelector('li p')!.textContent).toContain('an-id');
  });

  it("names an agent's comment by the work item whose agent wrote it", () => {
    const first = thread()[0];
    const { element } = render([{ ...first, authorAgentOf: 'qits-1402' }]);
    const byline = element.querySelector('li p')!;
    expect(byline.textContent).toContain("qits-1402's agent");
    expect(byline.textContent).not.toContain(first.author!);
  });

  it('renders interactive <app-agent-name> for agent comments with zero eager HTTP calls while keeping humans plain text (qits-6103)', async () => {
    const agentUuid = '00000000-0000-4000-8000-0000000000a1';
    const workerUuid = '00000000-0000-4000-8000-0000000000a2';
    const humanUuid = '00000000-0000-4000-8000-000000000099';
    const base = thread()[0];
    const { element } = render([
      { ...base, id: 'c1', author: agentUuid, authorName: null, authorAgentOf: 'qits-1402' },
      { ...base, id: 'c2', author: workerUuid, authorName: 'worker-40', authorAgentOf: null },
      { ...base, id: 'c3', author: humanUuid, authorName: 'wohlben', authorAgentOf: null },
      {
        ...base,
        id: 'c4',
        author: 'qits-projects',
        authorName: 'qits-projects',
        authorAgentOf: null,
      },
    ]);
    await settle();
    // Zero eager agent detail requests on mount.
    http.expectNone(`/workspaces/api/agents/${agentUuid}`);
    http.expectNone(`/workspaces/api/agents/${workerUuid}`);

    const rows = [...element.querySelectorAll('li')];
    expect(
      rows[0].querySelector('app-agent-name button.app-agent-trigger')?.textContent?.trim(),
    ).toBe("qits-1402's agent");
    expect(
      rows[1].querySelector('app-agent-name button.app-agent-trigger')?.textContent?.trim(),
    ).toBe('worker-40');
    expect(rows[2].querySelector('app-agent-name')).toBeNull();
    expect(rows[2].textContent).toContain('wohlben');
    expect(rows[3].querySelector('app-agent-name')).toBeNull();
    expect(rows[3].textContent).toContain('qits-projects');
  });

  it('resolves active named agents (such as desk) in comments from ActiveAgents with zero extra HTTP calls (qits-6103)', async () => {
    const live = new FakeLiveStreams();
    live.exist = false;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(workspacesClient),
        provideTestPlatformOrigins(),
        live.provider,
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
        testWorkLink,
        provideQitsWorkBriefs(async () => []),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(ActiveAgents);
    TestBed.tick();
    await settle();
    http.expectOne('/workspaces/api/agents?state=ACTIVE').flush({
      agents: [{ agentId: 'a-desk', name: 'desk', state: 'ACTIVE', runState: 'RUNNING' }],
    });
    await settle();
    TestBed.tick();

    const base = thread()[0];
    const { element } = render([
      { ...base, id: 'c-desk', author: 'tok-desk-1', authorName: 'desk', authorAgentOf: null },
    ]);
    await settle();
    expect(
      element.querySelector('app-agent-name button.app-agent-trigger')?.textContent?.trim(),
    ).toBe('desk');
    http.expectNone('/workspaces/api/agents/a-desk');
  });

  it('shows Edit only on a comment the caller may edit', () => {
    const first = thread()[0];
    const editable = render([{ ...first, editable: true }]);
    expect(
      [...editable.element.querySelectorAll('button')].some(
        (b) => b.textContent?.trim() === 'Edit',
      ),
    ).toBe(true);
    const notEditable = render([{ ...first, editable: false }]);
    expect(
      [...notEditable.element.querySelectorAll('button')].some(
        (b) => b.textContent?.trim() === 'Edit',
      ),
    ).toBe(false);
  });

  it('keeps Comment disabled while the box is blank', () => {
    const { button, type } = render();
    expect(button().disabled).toBe(true);
    type('   ');
    expect(button().disabled).toBe(true);
    type('Seen it too.');
    expect(button().disabled).toBe(false);
  });

  it('posts the body only, and empties the box once it went through', async () => {
    const { fixture, box, button, type } = render();
    type('Seen it too.');
    button().click();
    fixture.detectChanges();
    expect(button().disabled).toBe(true);
    await settle();
    const request = http.expectOne(`/projects/api/work/${ref}/comments`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ body: 'Seen it too.' });
    request.flush(goldenMaster(COMMENTED, 'addWorkComment'));
    await settle();
    fixture.detectChanges();
    expect(box.value).toBe('');
  });

  it('says a refusal plainly and keeps the typed text', async () => {
    const { fixture, element, box, button, type } = render();
    type('Not mine to say.');
    button().click();
    await settle();
    http
      .expectOne(`/projects/api/work/${ref}/comments`)
      .flush(null, { status: 403, statusText: 'Forbidden' });
    await settle();
    fixture.detectChanges();
    expect(element.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      'Could not add the comment — 403.',
    );
    expect(box.value).toBe('Not mine to say.');
  });

  it('opens a comment for editing and saves its new text', async () => {
    const { fixture, element } = render();
    const first = thread()[0];
    const edit = [...element.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Edit',
    )!;
    edit.click();
    fixture.detectChanges();
    const draft = element.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Edit the comment"]',
    )!;
    expect(draft.value).toBe(first.body);
    draft.value = 'Better words.';
    draft.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Save')!.click();
    await settle();
    const request = http.expectOne(`/projects/api/work/${ref}/comments/${first.id}`);
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({ body: 'Better words.' });
    request.flush(goldenMaster(COMMENTED, 'editWorkComment'));
    await settle();
    fixture.detectChanges();
    expect(element.querySelector('textarea[aria-label="Edit the comment"]')).toBeNull();
  });

  // qits-3087: Delete asks twice, then the comment leaves the thread.
  it('deletes a comment after a second press, and drops it from the thread', async () => {
    const { fixture, element } = render();
    const comment = thread()[0];
    const press = (label: string) =>
      [...element.querySelectorAll('li button')]
        .find((b) => b.textContent?.trim() === label)!
        .dispatchEvent(new Event('click'));
    press('Delete');
    fixture.detectChanges();
    http.expectNone(() => true);
    press('Confirm delete?');
    await settle();
    const request = http.expectOne(`/projects/api/work/${ref}/comments/${comment.id}`);
    expect(request.request.method).toBe('DELETE');
    request.flush(goldenMaster(COMMENTED, 'deleteWorkComment'));
    await settle();
    fixture.detectChanges();
    expect(element.querySelectorAll('li').length).toBe(thread().length - 1);
  });

  it('says why a delete was refused, and keeps the comment', async () => {
    const { fixture, element } = render();
    const press = (label: string) =>
      [...element.querySelectorAll('li button')]
        .find((b) => b.textContent?.trim() === label)!
        .dispatchEvent(new Event('click'));
    press('Delete');
    fixture.detectChanges();
    press('Confirm delete?');
    await settle();
    http
      .expectOne((r) => r.method === 'DELETE')
      .flush(null, { status: 403, statusText: 'Forbidden' });
    await settle();
    fixture.detectChanges();
    expect(element.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      'Could not delete the comment — 403.',
    );
    expect(element.querySelectorAll('li').length).toBe(thread().length);
  });

  // qits-5210: an image pasted into either box is stored for the project, its Markdown put in.
  it('stores a pasted image for the project, and Comment waits for its Markdown', async () => {
    const { fixture, box, button, type } = render();
    type('Look: ');
    expect(pasteFiles(box, [pngFile()]).defaultPrevented).toBe(true);
    fixture.detectChanges();
    expect(box.value).toBe(`Look: ${UPLOADING}`);
    expect(button().disabled).toBe(true);
    const [upload] = await imageUploads(http, slug);
    expect(upload.request.body).toEqual({ dataBase64: 'iVBORw==', label: 'image.png' });
    upload.flush({ markdown: pastedImageMarkdown() }, { status: 201, statusText: 'Created' });
    await settle();
    fixture.detectChanges();
    expect(box.value).toBe(`Look: ${pastedImageMarkdown()}`);
    expect(button().disabled).toBe(false);
    button().click();
    await settle();
    const post = http.expectOne(`/projects/api/work/${ref}/comments`);
    expect(post.request.body).toEqual({ body: `Look: ${pastedImageMarkdown()}` });
    post.flush(goldenMaster(COMMENTED, 'addWorkComment'));
    await settle();
  });

  it('says why a pasted image was refused, and takes its placeholder away', async () => {
    const { fixture, element, box } = render();
    pasteFiles(box, [pngFile()]);
    const [upload] = await imageUploads(http, slug);
    upload.flush({ message: 'not an image' }, { status: 400, statusText: 'Bad Request' });
    await settle();
    fixture.detectChanges();
    expect(box.value).toBe('');
    expect(element.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      'The image was not attached: not an image',
    );
  });

  it('stores an image pasted into an edited comment, and Save waits for it', async () => {
    const { fixture, element } = render();
    const first = thread()[0];
    [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Edit')!.click();
    fixture.detectChanges();
    const draft = element.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Edit the comment"]',
    )!;
    pasteFiles(draft, [pngFile()]);
    fixture.detectChanges();
    const save = () =>
      [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Save')!;
    expect(save().disabled).toBe(true);
    const [upload] = await imageUploads(http, slug);
    upload.flush({ markdown: pastedImageMarkdown() }, { status: 201, statusText: 'Created' });
    await settle();
    fixture.detectChanges();
    expect(draft.value).toBe(`${first.body}${pastedImageMarkdown()}`);
    expect(save().disabled).toBe(false);
  });

  it('stores a pasted image for the item’s own project when no project is given', async () => {
    const { fixture, box } = render();
    fixture.componentRef.setInput('project', undefined);
    fixture.detectChanges();
    pasteFiles(box, [pngFile()]);
    const [upload] = await imageUploads(http, slug);
    expect(upload).toBeDefined();
    upload.flush({ markdown: pastedImageMarkdown() }, { status: 201, statusText: 'Created' });
    await settle();
  });

  it('leaves a paste of text to the browser', () => {
    const { box } = render();
    expect(pasteFiles(box, []).defaultPrevented).toBe(false);
    expect(box.value).toBe('');
  });
});

describe('WorkComments, opened at a comment (qits-1660)', () => {
  const thread = (): CommentEntry[] =>
    goldenMaster(COMMENTED, 'listWorkComments').entries.map(
      (e: { comment: CommentEntry }) => e.comment,
    );
  const ref = projectsGoldenMasters.operation(COMMENTED, 'listWorkComments').params['qualifiedId'];
  let scrolled: Element[];

  beforeEach(() => {
    scrolled = [];
    // jsdom draws nothing, so it has no scrollIntoView: record which element was asked to scroll.
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
  });

  afterEach(() => {
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  function render(fragment: string | null, comments: readonly CommentEntry[] = thread()) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideTestPlatformOrigins(),
        { provide: ActivatedRoute, useValue: { fragment: of(fragment) } },
      ],
    });
    const fixture = TestBed.createComponent(WorkComments);
    fixture.componentRef.setInput(
      'comments',
      resourceStub<WorkThread>({ entries: comments.map((comment) => ({ comment })) }),
    );
    fixture.componentRef.setInput('entry', { qualifiedId: ref, archetype: 'TICKET' });
    fixture.detectChanges();
    TestBed.tick();
    return fixture.nativeElement as HTMLElement;
  }

  it('gives each comment a stable anchor', () => {
    const element = render(null);
    const first = thread()[0];
    expect(element.querySelector('li')?.id).toBe(`comment-${first.id}`);
    expect(scrolled).toHaveLength(0);
  });

  it('scrolls to the comment the fragment names, and outlines it', () => {
    const first = thread()[0];
    const second: CommentEntry = { ...first, id: 'second-comment', body: 'the second' };
    const element = render('comment-second-comment', [first, second]);
    const target = element.querySelector('#comment-second-comment')!;
    expect(scrolled).toEqual([target]);
    expect(target.classList.contains('ring-2')).toBe(true);
    expect(element.querySelector(`#comment-${first.id}`)?.classList.contains('ring-2')).toBe(false);
  });
});
