import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { UPLOADING } from '$core/images/image-paste';
import { ImagePaste } from './image-paste';

/** A box bound the way the comment components bind theirs. */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ImagePaste],
  template: `
    <textarea
      [value]="text()"
      (input)="text.set(valueOf($event))"
      [uiImagePaste]="project()"
      (uiImagePasteText)="text.set($event)"
      (uiImagePasteFailure)="failure.set($event)"
      (uiImagePasteBusy)="busy.set($event)"
    ></textarea>
  `,
})
class Box {
  readonly text = signal('');
  readonly project = signal<string | undefined>('qits');
  readonly failure = signal<string | null>(null);
  readonly busy = signal(false);

  protected valueOf(event: Event): string {
    return (event.target as HTMLTextAreaElement).value;
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A PNG's first bytes, as a pasted screenshot would hold them. */
const png = (name = 'image.png') =>
  new File([new Uint8Array([137, 80, 78, 71])], name, { type: 'image/png' });
const MARKDOWN = (n: number) =>
  `![image.png](https://projects.qits.example.test/projects/api/images/${n}/content)`;
const IMAGES = '/projects/api/projects/qits/images';

describe('ImagePaste', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function render(text = '') {
    const fixture = TestBed.createComponent(Box);
    fixture.componentInstance.text.set(text);
    fixture.detectChanges();
    const box = (fixture.nativeElement as HTMLElement).querySelector('textarea')!;
    const paste = (files: readonly File[], at = box.value.length, to = at) => {
      box.focus();
      box.setSelectionRange(at, to);
      const event = new Event('paste', { cancelable: true, bubbles: true }) as ClipboardEvent;
      Object.defineProperty(event, 'clipboardData', { value: { files, items: [] } });
      box.dispatchEvent(event);
      fixture.detectChanges();
      return event;
    };
    return { fixture, box, paste, host: fixture.componentInstance };
  }

  /** The uploads sent, once the FileReader has read their bytes (slower on a busy node). */
  async function sent(count: number): Promise<TestRequest[]> {
    let requests: TestRequest[] = [];
    for (let waited = 0; requests.length < count && waited < 2000; waited += 10) {
      await wait(10);
      requests = [...requests, ...http.match(IMAGES)];
    }
    expect(requests).toHaveLength(count);
    return requests;
  }

  const settled = async (fixture: { detectChanges(): void }) => {
    await wait(0);
    await wait(0);
    fixture.detectChanges();
  };

  it('puts a placeholder at the cursor, then the stored image’s Markdown', async () => {
    const { fixture, box, paste, host } = render('Before after');
    const event = paste([png()], 7, 7);
    expect(event.defaultPrevented).toBe(true);
    expect(host.text()).toBe(`Before ${UPLOADING}after`);
    expect(box.value).toBe(host.text());
    expect(host.busy()).toBe(true);
    expect(box.getAttribute('aria-busy')).toBe('true');

    const [upload] = await sent(1);
    expect(upload.request.method).toBe('POST');
    expect(upload.request.body).toEqual({ dataBase64: 'iVBORw==', label: 'image.png' });
    upload.flush({ markdown: MARKDOWN(1) }, { status: 201, statusText: 'Created' });
    await settled(fixture);

    expect(host.text()).toBe(`Before ${MARKDOWN(1)}after`);
    expect(box.value).toBe(host.text());
    expect(host.busy()).toBe(false);
    expect(host.failure()).toBeNull();
  });

  it('replaces the selection', async () => {
    const { fixture, paste, host } = render('Keep this, drop this');
    paste([png()], 11, 20);
    expect(host.text()).toBe(`Keep this, ${UPLOADING}`);
    const [upload] = await sent(1);
    upload.flush({ markdown: MARKDOWN(1) }, { status: 201, statusText: 'Created' });
    await settled(fixture);
    expect(host.text()).toBe(`Keep this, ${MARKDOWN(1)}`);
  });

  it('keeps what was typed meanwhile', async () => {
    const { fixture, box, paste, host } = render('');
    paste([png()]);
    box.value = `${box.value}\nand more`;
    box.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const [upload] = await sent(1);
    upload.flush({ markdown: MARKDOWN(1) }, { status: 201, statusText: 'Created' });
    await settled(fixture);
    expect(host.text()).toBe(`${MARKDOWN(1)}\nand more`);
  });

  it('takes the placeholder away on a refusal and says why, in the service’s words', async () => {
    const { fixture, box, paste, host } = render('Look: ');
    paste([png()]);
    const [upload] = await sent(1);
    upload.flush(
      { message: 'the image is larger than 5 MiB' },
      { status: 413, statusText: 'Content Too Large' },
    );
    await settled(fixture);
    expect(host.text()).toBe('Look: ');
    expect(box.value).toBe('Look: ');
    expect(host.failure()).toBe('The image was not attached: the image is larger than 5 MiB');
    expect(host.busy()).toBe(false);
  });

  it('says the status when the refusal carries no words', async () => {
    const { fixture, paste, host } = render('');
    paste([png()]);
    const [upload] = await sent(1);
    upload.flush(null, { status: 403, statusText: 'Forbidden' });
    await settled(fixture);
    expect(host.text()).toBe('');
    expect(host.failure()).toBe('The image was not attached: the service answered 403.');
  });

  it('leaves a paste without an image file to the browser', () => {
    const { paste, host } = render('Text');
    const text = paste([]);
    expect(text.defaultPrevented).toBe(false);
    const pdf = paste([new File(['%PDF'], 'a.pdf', { type: 'application/pdf' })]);
    expect(pdf.defaultPrevented).toBe(false);
    expect(host.text()).toBe('Text');
    expect(host.busy()).toBe(false);
  });

  it('leaves every paste to the browser while no project is given', () => {
    const { fixture, box, paste, host } = render('');
    host.project.set(undefined);
    fixture.detectChanges();
    expect(paste([png()]).defaultPrevented).toBe(false);
    expect(host.text()).toBe('');
    expect(box.hasAttribute('title')).toBe(false);
  });

  it('holds each of several images with its own placeholder, whichever answers first', async () => {
    const { fixture, paste, host } = render('');
    paste([png('one.png'), png('two.png')]);
    expect(host.text()).toBe(`${UPLOADING}\n![Uploading image 2…]()`);
    const uploads = await sent(2);
    const [one, two] = ['one.png', 'two.png'].map((label) =>
      uploads.find((u) => (u.request.body as { label: string }).label === label)!,
    );
    two.flush({ markdown: MARKDOWN(2) }, { status: 201, statusText: 'Created' });
    await settled(fixture);
    expect(host.text()).toBe(`${UPLOADING}\n${MARKDOWN(2)}`);
    expect(host.busy()).toBe(true);
    one.flush({ markdown: MARKDOWN(1) }, { status: 201, statusText: 'Created' });
    await settled(fixture);
    expect(host.text()).toBe(`${MARKDOWN(1)}\n${MARKDOWN(2)}`);
    expect(host.busy()).toBe(false);
  });

  it('numbers the placeholder of a second paste while the first uploads', async () => {
    const { fixture, paste, host } = render('');
    paste([png('1.png')]);
    paste([png('2.png')]);
    expect(host.text()).toBe(`${UPLOADING}![Uploading image 2…]()`);
    for (const upload of await sent(2)) {
      const n = Number.parseInt((upload.request.body as { label: string }).label, 10);
      upload.flush({ markdown: MARKDOWN(n) }, { status: 201, statusText: 'Created' });
    }
    await settled(fixture);
    expect(host.text()).toBe(`${MARKDOWN(1)}${MARKDOWN(2)}`);
  });
});
