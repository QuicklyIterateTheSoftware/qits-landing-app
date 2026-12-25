import type { HttpTestingController, TestRequest } from '@angular/common/http/testing';

/**
 * Pasting an image into a comment box in a jsdom spec (qits-5210, `uiImagePaste`): jsdom has no
 * `ClipboardEvent` or `DataTransfer`, so the paste is an `Event` carrying the files.
 */

/** A PNG's first bytes, as a pasted screenshot holds them; its base64 is `iVBORw==`. */
export function pngFile(name = 'image.png'): File {
  return new File([new Uint8Array([137, 80, 78, 71])], name, { type: 'image/png' });
}

/** Pastes `files` into `box` at its end; the event, to ask whether it was taken over. */
export function pasteFiles(box: HTMLTextAreaElement, files: readonly File[]): ClipboardEvent {
  box.focus();
  box.setSelectionRange(box.value.length, box.value.length);
  const event = new Event('paste', { cancelable: true, bubbles: true }) as ClipboardEvent;
  Object.defineProperty(event, 'clipboardData', { value: { files, items: [] } });
  box.dispatchEvent(event);
  return event;
}

/**
 * The uploads to `/projects/api/projects/<project>/images`, once the FileReader has read the bytes
 * (slower on a busy CI node): waits up to two seconds for `count` of them.
 */
export async function imageUploads(
  http: HttpTestingController,
  project: string,
  count = 1,
): Promise<TestRequest[]> {
  const url = `/projects/api/projects/${project}/images`;
  let requests: TestRequest[] = [];
  for (let waited = 0; requests.length < count && waited < 2000; waited += 10) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    requests = [...requests, ...http.match(url)];
  }
  return requests;
}

/** The Markdown an upload is answered with, for image `n`. */
export const pastedImageMarkdown = (n = 1) =>
  `![image.png](https://projects.qits.example.test/projects/api/images/${n}/content)`;
