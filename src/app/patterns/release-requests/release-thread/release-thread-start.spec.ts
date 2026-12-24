import { releaseUrl } from '../../../../testing/release-url';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/release/client/client.gen';
import { OPEN_RELEASE_REQUEST } from '$core/release-requests/open-release-request';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import type { AskedAnchor, StartedThread } from '$core/release-requests/release-threads';
import type { ReviewThread, ReviewThreads } from '$core/release-requests/release-threads.consumes';
import { releaseGoldenMasters } from '../../../../testing/golden-masters';
import { releaseRequest } from '../../../../testing/release-request';
import { resourceStub } from '../../../../testing/resource-stub';
import { ReleaseThreadStart, threadDraft } from './release-thread-start';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const FOLDED = 'a folded release request with two branches';
const UNFOLDED = 'a mirrored release request waiting for its volume';
const { params } = releaseGoldenMasters.operation(FOLDED, 'startReleaseRequestThread');
const started = () => releaseGoldenMasters.body<ReviewThread>(FOLDED, 'startReleaseRequestThread');
const ANCHOR: AskedAnchor = { path: 'src/app.go', lineStart: 3, lineEnd: 4 };
const REQUEST = releaseRequest({ state: 'FOLDED', mergedSha: started().anchor!.sha });
const URL = releaseUrl(REQUEST, '/threads');

describe('ReleaseThreadStart', () => {
  let http: HttpTestingController;
  const reload = vi.fn();

  beforeEach(() => {
    reload.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
        { provide: OPEN_RELEASE_REQUEST, useValue: { put: vi.fn(), reload } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function render(anchor?: AskedAnchor, request = REQUEST) {
    const threads = resourceStub<ReviewThreads>({ threads: [] });
    const fixture = TestBed.createComponent(ReleaseThreadStart);
    fixture.componentRef.setInput('request', request);
    fixture.componentRef.setInput('threads', threads);
    fixture.componentRef.setInput('anchor', anchor);
    const answered: StartedThread[] = [];
    const cancelled = vi.fn();
    fixture.componentInstance.started.subscribe((thread) => answered.push(thread));
    fixture.componentInstance.cancelled.subscribe(cancelled);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const box = element.querySelector('textarea')!;
    const button = (name: string) =>
      [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === name);
    const type = (text: string) => {
      box.value = text;
      box.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const drawn = async () => {
      await settle();
      await settle();
      fixture.detectChanges();
    };
    return { fixture, threads, answered, cancelled, element, box, button, type, drawn };
  }

  it('starts a thread about the whole request, sending no anchor', async () => {
    const { button, type, drawn, box, element } = render();
    expect(button('Cancel')).toBeUndefined();
    expect(element.textContent).not.toContain('Comment on');
    expect(button('Comment')!.disabled).toBe(true);
    type('  Looks right to me. ');
    button('Comment')!.click();
    await drawn();
    expect(button('Commenting…')!.disabled).toBe(true);
    const call = http.expectOne(URL);
    expect(call.request.body).toEqual({ body: 'Looks right to me.' });
    call.flush({ ...started(), anchor: null }, { status: 201, statusText: 'Created' });
    await drawn();
    expect(box.value).toBe('');
  });

  it('starts one on the chosen lines: into the read, the request read again, the parent told', async () => {
    const { button, type, drawn, threads, answered, element } = render(ANCHOR);
    expect(element.textContent).toContain('Comment on src/app.go:3-4');
    type('Why does the handler not check the caller?');
    button('Comment')!.click();
    await drawn();
    const call = http.expectOne(URL);
    expect(call.request.body).toEqual(
      releaseGoldenMasters.operation(FOLDED, 'startReleaseRequestThread').body,
    );
    call.flush(started(), { status: 201, statusText: 'Created' });
    await drawn();
    expect(threads.value()?.threads?.map((t) => t.id)).toEqual([started().id]);
    expect(reload).toHaveBeenCalledOnce();
    expect(answered.map((a) => [a.thread.id, a.refolded])).toEqual([[started().id, false]]);
  });

  it('tells the parent when the service anchored it on another fold', async () => {
    const { button, type, drawn, answered } = render(ANCHOR, {
      ...REQUEST,
      mergedSha: 'f01d000000000000000000000000000000000009',
    });
    type('Why?');
    button('Comment')!.click();
    await drawn();
    http.expectOne(URL).flush(started(), { status: 201, statusText: 'Created' });
    await drawn();
    expect(answered.map((a) => a.refolded)).toEqual([true]);
  });

  it('says a refusal in the service’s words and keeps the text', async () => {
    const { button, type, drawn, box, element, answered } = render({
      path: 'src/app.go',
      lineStart: 3,
    });
    const refusal = releaseGoldenMasters.body<{ message: string }>(
      UNFOLDED,
      'startReleaseRequestThread',
    );
    type('Why?');
    button('Comment')!.click();
    await drawn();
    http.expectOne(URL).flush(refusal, { status: 409, statusText: 'Conflict' });
    await drawn();
    expect(element.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      `The comment was not added. ${refusal.message}`,
    );
    expect(box.value).toBe('Why?');
    expect(answered).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
  });

  it('keeps the text in the parent’s draft, and settles it after the box is gone', async () => {
    const draft = threadDraft();
    draft.body.set('Half a thought');
    const { fixture, box, button, type, drawn, answered, threads } = render(ANCHOR, {
      ...REQUEST,
      mergedSha: 'f01d000000000000000000000000000000000009',
    });
    fixture.componentRef.setInput('draft', draft);
    fixture.detectChanges();
    expect(box.value).toBe('Half a thought');
    type('A whole one');
    expect(draft.body()).toBe('A whole one');
    button('Comment')!.click();
    await settle();
    expect(draft.writing()).toBe(true);
    fixture.destroy();
    http.expectOne(URL).flush(started(), { status: 201, statusText: 'Created' });
    await drawn();
    expect([draft.body(), draft.writing(), draft.refolded()]).toEqual(['', false, true]);
    expect(threads.value()?.threads).toHaveLength(1);
    expect(reload).toHaveBeenCalledOnce();
    expect(answered).toEqual([]);
  });

  it('is called off with Cancel when it is anchored', () => {
    const { button, cancelled } = render(ANCHOR);
    button('Cancel')!.click();
    expect(cancelled).toHaveBeenCalledOnce();
  });
});
