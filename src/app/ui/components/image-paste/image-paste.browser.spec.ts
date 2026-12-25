import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QITS_SIGN_IN, QitsBearerFetch } from '@qits/angular';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { UPLOADING } from '$core/images/image-paste';
import { Markdown } from '$ui/components/markdown/markdown';
import { ImagePaste } from './image-paste';

/** A one-pixel PNG, as a screenshot pasted from the clipboard holds it. */
const PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const pixel = () => Uint8Array.from(atob(PIXEL), (c) => c.charCodeAt(0));
const CONTENT = 'https://projects.qits.example.test/projects/api/images/1/content';

/**
 * A comment box as the comment components draw it (a dumb component's spec: synthetic answers):
 * the box with `uiImagePaste`, Comment, and the posted comments drawn by `ui-markdown`.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ImagePaste, Markdown],
  host: { class: 'block w-[30rem] p-4' },
  template: `
    <ol aria-label="Posted">
      @for (body of posted(); track $index) {
        <li><ui-markdown [text]="body" /></li>
      }
    </ol>
    <textarea
      aria-label="Add a comment"
      [value]="text()"
      (input)="text.set(valueOf($event))"
      uiImagePaste="qits"
      (uiImagePasteText)="text.set($event)"
      (uiImagePasteFailure)="failure.set($event)"
      (uiImagePasteBusy)="busy.set($event)"
    ></textarea>
    <button type="button" [disabled]="busy() || !text().trim()" (click)="post()">Comment</button>
    @if (failure(); as failure) {
      <p role="alert">{{ failure }}</p>
    }
  `,
})
class CommentBox {
  readonly text = signal('');
  readonly posted = signal<readonly string[]>([]);
  readonly failure = signal<string | null>(null);
  readonly busy = signal(false);

  protected valueOf(event: Event): string {
    return (event.target as HTMLTextAreaElement).value;
  }

  protected post(): void {
    this.posted.update((posted) => [...posted, this.text()]);
    this.text.set('');
  }
}

describe('ImagePaste (in the browser)', () => {
  let http: HttpTestingController;
  const fetched: string[] = [];

  beforeEach(() => {
    fetched.length = 0;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        { provide: QITS_SIGN_IN, useValue: { platformDomain: 'qits.example.test' } },
        {
          // The image's bytes, as qits-projects serves them to the bearer.
          provide: QitsBearerFetch,
          useValue: {
            fetchObjectUrl: async (url: string) => {
              fetched.push(url);
              return URL.createObjectURL(new Blob([pixel()], { type: 'image/png' }));
            },
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function upload(): Promise<TestRequest> {
    for (let waited = 0; waited < 3000; waited += 20) {
      const [request] = http.match('/projects/api/projects/qits/images');
      if (request) return request;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('no upload was sent');
  }

  it('pastes a PNG, posts the comment and shows the image in it', async () => {
    const fixture = TestBed.createComponent(CommentBox);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const box = element.querySelector('textarea')!;
    const comment = element.querySelector('button')!;

    box.focus();
    const clipboard = new DataTransfer();
    clipboard.items.add(new File([pixel()], 'image.png', { type: 'image/png' }));
    const paste = new ClipboardEvent('paste', {
      clipboardData: clipboard,
      bubbles: true,
      cancelable: true,
    });
    box.dispatchEvent(paste);
    await fixture.whenStable();
    expect(paste.defaultPrevented).toBe(true);
    expect(box.value).toBe(UPLOADING);
    expect(comment.disabled).toBe(true);

    const request = await upload();
    expect(request.request.body).toEqual({ dataBase64: PIXEL, label: 'image.png' });
    request.flush({ markdown: `![image.png](${CONTENT})` }, { status: 201, statusText: 'Created' });
    // The generated client hands the answer over a few awaits later.
    await expect.poll(() => box.value).toBe(`![image.png](${CONTENT})`);
    await fixture.whenStable();
    expect(comment.disabled).toBe(false);

    comment.click();
    await fixture.whenStable();
    await expect.poll(() => element.querySelector('ol img')?.getAttribute('src')).toMatch(/^blob:/);
    const img = element.querySelector<HTMLImageElement>('ol img')!;
    await expect.poll(() => img.complete && img.naturalWidth).toBe(1);
    expect(img.alt).toBe('image.png');
    expect(fetched).toEqual([CONTENT]);
  });

  it('leaves a paste of text to the browser', async () => {
    const fixture = TestBed.createComponent(CommentBox);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const box = (fixture.nativeElement as HTMLElement).querySelector('textarea')!;
    const clipboard = new DataTransfer();
    clipboard.setData('text/plain', 'plain words');
    const paste = new ClipboardEvent('paste', {
      clipboardData: clipboard,
      bubbles: true,
      cancelable: true,
    });
    box.dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(false);
  });
});
