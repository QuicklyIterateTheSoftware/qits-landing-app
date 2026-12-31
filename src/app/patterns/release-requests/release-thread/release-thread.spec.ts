import { releaseUrl } from '../../../../testing/release-url';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_SIGN_IN, QitsTokens } from '@qits/angular';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/release/client/client.gen';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient as provideProjectsClient } from '../../../api/projects/client/client.gen';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { provideHeyApiClient as provideWorkspacesClient } from '../../../api/workspaces/client/client.gen';
import { UPLOADING } from '$core/images/image-paste';
import { OPEN_RELEASE_REQUEST } from '$core/release-requests/open-release-request';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import type { ReviewThread, ReviewThreads } from '$core/release-requests/release-threads.consumes';
import { provideQitsWorkBriefs } from '$core/work/work-briefs';
import { releaseGoldenMasters, workspacesGoldenMaster } from '../../../../testing/golden-masters';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { releaseRequest } from '../../../../testing/release-request';
import { resourceStub } from '../../../../testing/resource-stub';
import { testWorkLink } from '../../../../testing/work-link';
import {
  imageUploads,
  pastedImageMarkdown,
  pasteFiles,
  pngFile,
} from '../../../../testing/image-paste';
import { ReleaseThreadView } from './release-thread';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const OPEN = 'a release request with a review thread';
const RESOLVED = 'a release request with a resolved review thread';
const { params } = releaseGoldenMasters.operation(OPEN, 'listReleaseRequestThreads');
const REQUEST = releaseRequest({ state: 'PENDING' });
const recorded = () =>
  releaseGoldenMasters.body<{ threads: ReviewThread[] }>(OPEN, 'listReleaseRequestThreads')
    .threads[0];
/** `tail` of the thread's own address. */
const url = (tail: string) => releaseUrl(REQUEST, `/threads/${params['threadId']}${tail}`);

describe('ReleaseThreadView', () => {
  let http: HttpTestingController;
  let page: { put: ReturnType<typeof vi.fn>; reload: ReturnType<typeof vi.fn> };

  function render(
    options: {
      thread?: ReviewThread;
      request?: ReleaseRequest;
      subject?: string | null;
      linked?: boolean;
    } = {},
  ) {
    page = { put: vi.fn(), reload: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
        provideProjectsClient(projectsClient),
        provideWorkspacesClient(workspacesClient),
        provideTestPlatformOrigins(),
        testWorkLink,
        provideQitsWorkBriefs(async () => []),
        { provide: OPEN_RELEASE_REQUEST, useValue: page },
        { provide: QITS_SIGN_IN, useValue: {} },
        {
          provide: QitsTokens,
          useValue: {
            subject: () => (options.subject === undefined ? 'a-person' : options.subject),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const thread = options.thread ?? recorded();
    const threads = resourceStub<ReviewThreads>({ threads: [thread] });
    const fixture = TestBed.createComponent(ReleaseThreadView);
    fixture.componentRef.setInput('thread', thread);
    fixture.componentRef.setInput('threads', threads);
    fixture.componentRef.setInput('request', options.request ?? REQUEST);
    fixture.componentRef.setInput('project', 'qits');
    fixture.componentRef.setInput('linked', options.linked ?? false);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const button = (name: string) =>
      [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === name);
    const type = (box: HTMLTextAreaElement, text: string) => {
      box.value = text;
      box.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    /** Lets a write go out or its answer land; the thread on show follows the read, as in the tab. */
    const drawn = async () => {
      await settle();
      await settle();
      fixture.componentRef.setInput('thread', threads.value()!.threads![0]);
      fixture.detectChanges();
    };
    const replyBox = () =>
      element.querySelector<HTMLTextAreaElement>('textarea[aria-label^="Reply in thread"]');
    const editBox = () =>
      element.querySelector<HTMLTextAreaElement>('textarea[aria-label="Edit the comment"]');
    const chips = () =>
      [...element.querySelectorAll('ui-chip')].map((chip) => chip.textContent?.trim());
    const alert = () => element.querySelector('[role="alert"]')?.textContent?.trim();
    return { fixture, element, threads, button, type, drawn, replyBox, editBox, chips, alert };
  }

  afterEach(() => http.verify());

  it('shows its lines, its comment with author and UTC time, and its place on the page', () => {
    const { element, chips } = render();
    expect(element.id).toBe(`thread-${params['threadId']}`);
    const anchor = element.querySelector('[data-anchor]')!;
    expect(anchor.tagName).toBe('SPAN');
    expect(anchor.textContent?.trim()).toBe('src/app.go:3-4');
    const comment = element.querySelector('[data-comment]')!;
    expect(comment.textContent).toContain('a-person');
    expect(comment.textContent).toContain('1 Jan 2026, 00:00');
    expect(comment.textContent).not.toContain('edited');
    expect(chips()).toEqual([]);
  });

  it('links the agent that commented and resolved, and offers it no Edit (qits-5274)', async () => {
    const agent = workspacesGoldenMaster('a running standing agent', 'getAgent');
    const { agentId } = agent;
    const thread = recorded();
    const stored = 'tok-project-agent-contract-developer';
    const { element, button, drawn } = render({
      thread: {
        ...thread,
        resolved: true,
        resolvedBy: stored,
        resolvedByAgentId: agentId,
        comments: [{ ...thread.comments[0], author: stored, authorAgentId: agentId }],
      },
    });
    await drawn();
    http.expectOne(`/workspaces/api/agents/${agentId}`).flush(agent);
    await drawn();
    for (const place of ['[data-author]', '[data-resolution]']) {
      const trigger = element.querySelector<HTMLButtonElement>(`${place} button`)!;
      expect(trigger.textContent).toBe('developer');
      expect(element.querySelector(`${place} a`)).toBeNull();
    }
    element.querySelector<HTMLButtonElement>('[data-author] button')!.click();
    await drawn();
    for (const detail of http.match(`/workspaces/api/agents/${agentId}`)) {
      detail.flush(agent);
    }
    await drawn();
    expect(element.querySelector('[data-author] a')?.getAttribute('href')).toBe(
      `/agents/${agentId}`,
    );
    expect(button('Edit')).toBeUndefined();
  });

  it('links its lines to the file on the Changes tab when asked to', () => {
    const { element } = render({ linked: true });
    const link = element.querySelector('a[data-anchor]')!;
    expect(link.getAttribute('href')).toBe('/?tab=changes&path=src%2Fapp.go');
  });

  it('marks an outdated thread, a resolved one with who and when, and an edited comment', () => {
    const thread = recorded();
    const { element, chips, button } = render({
      thread: {
        ...thread,
        anchor: { ...thread.anchor!, outdated: true },
        resolved: true,
        resolvedBy: 'dana',
        resolvedAt: '2026-01-02T03:04:00Z',
        comments: [{ ...thread.comments![0], editedAt: '2026-01-01T01:00:00Z' }],
      },
    });
    expect(chips()).toEqual(['outdated', 'resolved']);
    const resolution = element.querySelector('[data-resolution]')?.textContent;
    expect(resolution?.replace(/\s+/g, ' ').trim()).toBe('Resolved by dana · 2 Jan 2026, 03:04');
    expect(element.querySelector('[data-comment]')?.textContent).toContain('edited');
    expect(button('Reopen')).toBeDefined();
    expect(button('Resolve')).toBeUndefined();
  });

  it('says a thread without an anchor is about the whole request', () => {
    const { element } = render({ thread: { ...recorded(), anchor: null }, linked: true });
    expect(element.querySelector('[data-anchor]')).toBeNull();
    expect(element.textContent).toContain('On the whole request');
  });

  it('adds a reply to the read and reads the request again', async () => {
    const { button, type, drawn, replyBox, threads, element } = render();
    expect(button('Reply')!.disabled).toBe(true);
    type(replyBox()!, '   ');
    expect(button('Reply')!.disabled).toBe(true);
    type(replyBox()!, ' The router checks it before the handler runs. ');
    button('Reply')!.click();
    await drawn();
    expect(button('Replying…')!.disabled).toBe(true);
    expect(button('Resolve')!.disabled).toBe(true);
    const call = http.expectOne(url('/comments'));
    expect(call.request.method).toBe('POST');
    expect(call.request.body).toEqual({ body: 'The router checks it before the handler runs.' });
    call.flush(releaseGoldenMasters.body(OPEN, 'addReleaseRequestThreadComment'), {
      status: 201,
      statusText: 'Created',
    });
    await drawn();
    expect(threads.value()?.threads?.[0].comments).toHaveLength(2);
    expect(element.querySelectorAll('[data-comment]')).toHaveLength(2);
    expect(replyBox()!.value).toBe('');
    expect(page.reload).toHaveBeenCalledOnce();
  });

  it('says a refused reply in the service’s words and keeps the text', async () => {
    const { button, type, drawn, replyBox, alert } = render();
    type(replyBox()!, 'Too late');
    button('Reply')!.click();
    await drawn();
    http
      .expectOne(url('/comments'))
      .flush(
        { message: 'only an open request takes a reply on a review thread' },
        { status: 409, statusText: 'Conflict' },
      );
    await drawn();
    expect(alert()).toBe(
      'The reply was not added. only an open request takes a reply on a review thread',
    );
    expect(replyBox()!.value).toBe('Too late');
    expect(button('Reply')!.disabled).toBe(false);
    expect(page.reload).not.toHaveBeenCalled();
  });

  it('has no reply box on a request that takes no new comments, but Edit and Resolve', () => {
    const { replyBox, button } = render({ request: { ...REQUEST, state: 'WITHDRAWN' } });
    expect(replyBox()).toBeNull();
    expect(button('Reply')).toBeUndefined();
    expect(button('Edit')).toBeDefined();
    expect(button('Resolve')).toBeDefined();
  });

  it.each([['somebody-else'], [null]])('offers no Edit to %s', (subject) => {
    expect(render({ subject }).button('Edit')).toBeUndefined();
  });

  it('edits one’s own comment in place', async () => {
    const { button, type, drawn, editBox, fixture, threads, element } = render();
    button('Edit')!.click();
    fixture.detectChanges();
    expect(editBox()!.value).toBe('Why does the handler not check the caller?');
    expect(button('Edit')).toBeUndefined();
    type(editBox()!, '');
    expect(button('Save')!.disabled).toBe(true);
    type(editBox()!, 'Why does the handler not check the caller itself?');
    button('Save')!.click();
    await drawn();
    const call = http.expectOne(url(`/comments/${params['commentId']}`));
    expect(call.request.method).toBe('PATCH');
    expect(call.request.body).toEqual({
      body: 'Why does the handler not check the caller itself?',
    });
    call.flush(releaseGoldenMasters.body(OPEN, 'editReleaseRequestThreadComment'));
    await drawn();
    expect(editBox()).toBeNull();
    expect(threads.value()?.threads?.[0].comments?.[0].editedAt).toBeTruthy();
    expect(element.querySelector('[data-comment]')?.textContent).toContain('edited');
  });

  it('keeps the edit open when it is refused, and Cancel closes it', async () => {
    const { button, type, drawn, editBox, alert, fixture } = render();
    button('Edit')!.click();
    fixture.detectChanges();
    type(editBox()!, 'Mine now');
    button('Save')!.click();
    await drawn();
    http
      .expectOne(url(`/comments/${params['commentId']}`))
      .flush(
        { message: 'Only a-person edits this comment.' },
        { status: 403, statusText: 'Forbidden' },
      );
    await drawn();
    expect(alert()).toBe('The comment was not saved. Only a-person edits this comment.');
    expect(editBox()!.value).toBe('Mine now');
    button('Cancel')!.click();
    fixture.detectChanges();
    expect(editBox()).toBeNull();
    expect(alert()).toBeUndefined();
  });

  it('resolves the thread, and opens a resolved one again', async () => {
    const { button, drawn, chips } = render();
    button('Resolve')!.click();
    await drawn();
    const resolve = http.expectOne(url('/resolved'));
    expect(resolve.request.method).toBe('PUT');
    expect(resolve.request.body).toEqual({ resolved: true });
    resolve.flush(releaseGoldenMasters.body(OPEN, 'setReleaseRequestThreadResolved'));
    await drawn();
    expect(chips()).toEqual(['resolved']);
    expect(page.reload).toHaveBeenCalledOnce();
    button('Reopen')!.click();
    await drawn();
    const reopen = http.expectOne(url('/resolved'));
    expect(reopen.request.body).toEqual({ resolved: false });
    reopen.flush(releaseGoldenMasters.body(RESOLVED, 'setReleaseRequestThreadResolved'));
    await drawn();
    expect(chips()).toEqual([]);
    expect(page.reload).toHaveBeenCalledTimes(2);
  });

  it('says who may resolve when the service refuses it', async () => {
    const { button, drawn, alert, chips } = render({ subject: 'somebody-else' });
    button('Resolve')!.click();
    await drawn();
    http
      .expectOne(url('/resolved'))
      .flush(
        { message: 'Only a person, the delivery desk or a-person resolves this thread.' },
        { status: 403, statusText: 'Forbidden' },
      );
    await drawn();
    expect(alert()).toBe(
      'The thread was not resolved. Only a person, the delivery desk or a-person resolves this thread.',
    );
    expect(chips()).toEqual([]);
    expect(button('Resolve')!.disabled).toBe(false);
  });

  // qits-5210: an image pasted into the reply or the edit box is stored for the project.
  it('stores an image pasted into the reply, and Reply waits for its Markdown', async () => {
    const { button, type, drawn, replyBox, fixture } = render();
    type(replyBox()!, 'Here: ');
    expect(pasteFiles(replyBox()!, [pngFile()]).defaultPrevented).toBe(true);
    fixture.detectChanges();
    expect(replyBox()!.value).toBe(`Here: ${UPLOADING}`);
    expect(button('Reply')!.disabled).toBe(true);
    const [upload] = await imageUploads(http, 'qits');
    expect(upload.request.body).toEqual({ dataBase64: 'iVBORw==', label: 'image.png' });
    upload.flush({ markdown: pastedImageMarkdown() }, { status: 201, statusText: 'Created' });
    await drawn();
    expect(replyBox()!.value).toBe(`Here: ${pastedImageMarkdown()}`);
    expect(button('Reply')!.disabled).toBe(false);
  });

  it('says why an image pasted into the edit box was refused, and Save waits meanwhile', async () => {
    const { button, drawn, editBox, alert, fixture } = render();
    button('Edit')!.click();
    fixture.detectChanges();
    const before = editBox()!.value;
    pasteFiles(editBox()!, [pngFile()]);
    fixture.detectChanges();
    expect(button('Save')!.disabled).toBe(true);
    const [upload] = await imageUploads(http, 'qits');
    upload.flush(
      { message: 'the image belongs to another project' },
      { status: 403, statusText: 'Forbidden' },
    );
    await drawn();
    expect(editBox()!.value).toBe(before);
    expect(alert()).toBe('The image was not attached: the image belongs to another project');
    expect(button('Save')!.disabled).toBe(false);
  });

  it('stores a pasted image for the request’s project when no project is given', async () => {
    const { replyBox, fixture, drawn } = render({
      request: { ...REQUEST, projectSlug: 'elsewhere' },
    });
    fixture.componentRef.setInput('project', undefined);
    fixture.detectChanges();
    pasteFiles(replyBox()!, [pngFile()]);
    const [upload] = await imageUploads(http, 'elsewhere');
    expect(upload).toBeDefined();
    upload.flush({ markdown: pastedImageMarkdown() }, { status: 201, statusText: 'Created' });
    await drawn();
  });
});
