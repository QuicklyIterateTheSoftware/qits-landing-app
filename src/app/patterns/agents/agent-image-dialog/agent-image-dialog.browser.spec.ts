import {
  HttpErrorResponse,
  HttpResponse,
  provideHttpClient,
  withInterceptors,
  type HttpInterceptorFn,
} from '@angular/common/http';
import { Component, ElementRef, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { page } from 'vitest/browser';
import { TerminalScreen, type ScreenFrames } from '$ui/components/terminal-screen/terminal-screen';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { AgentImageDialog, type AgentImageEntry } from './agent-image-dialog';

/** A valid 1×1 red PNG. */
const PNG_1X1_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
/** A valid 2×1 blue PNG. */
const PNG_2X1_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==';

function pngBlob(base64: string): Blob {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: 'image/png' });
}

const ORIGIN = 'https://workspaces.test';
const AGENT_ID = 'agent-browser-1';

const ENTRY_NEW: AgentImageEntry = {
  id: '0195a000-0000-7000-8000-000000000002.png',
  filename: '0195a000-0000-7000-8000-000000000002.png',
  contentType: 'image/png',
  size: 70,
  createdAt: '2026-12-31T19:05:00Z',
  width: 2,
  height: 1,
  path: `/var/tmp/qits-agent-images/${AGENT_ID}/0195a000-0000-7000-8000-000000000002.png`,
};

const ENTRY_OLD: AgentImageEntry = {
  id: '0195a000-0000-7000-8000-000000000001.png',
  filename: '0195a000-0000-7000-8000-000000000001.png',
  contentType: 'image/png',
  size: 68,
  createdAt: '2026-12-31T19:00:00Z',
  width: 1,
  height: 1,
  path: `/var/tmp/qits-agent-images/${AGENT_ID}/0195a000-0000-7000-8000-000000000001.png`,
};

@Component({
  imports: [AgentImageDialog, TerminalScreen],
  host: { class: 'block w-[36rem] p-4' },
  template: `
    <div #pane class="h-48">
      <ui-terminal-screen
        [frames]="frames()"
        [attached]="true"
        label="Agent terminal"
        (openImages)="previewAgentId.set($event)"
      />
    </div>
    @if (previewAgentId(); as preview) {
      <app-agent-image-dialog [agentId]="preview" (closed)="closePreview()" />
    }
  `,
})
class TerminalImageHost {
  readonly screen = viewChild.required(TerminalScreen);
  readonly pane = viewChild.required<ElementRef<HTMLElement>>('pane');
  readonly previewAgentId = signal<string | null>(null);
  readonly frames = signal<ScreenFrames>({
    generation: 1,
    chunks: ['agent@workspace$ \r\n'],
  });

  closePreview(): void {
    this.previewAgentId.set(null);
    this.pane().nativeElement.querySelector<HTMLTextAreaElement>('textarea')?.focus();
  }
}

describe('AgentImageDialog (Chromium)', () => {
  let mode: 'two-images' | 'empty' | 'old-daemon';
  let listCalls: number;
  let revoked: string[];
  let originalRevoke: typeof URL.revokeObjectURL;

  const mockImagesInterceptor: HttpInterceptorFn = (req) => {
    if (req.url === `${ORIGIN}/workspaces/agent/${AGENT_ID}/images`) {
      listCalls += 1;
      if (mode === 'old-daemon') {
        return throwError(
          () =>
            new HttpErrorResponse({
              status: 405,
              statusText: 'Method Not Allowed',
              url: req.url,
              error: { message: 'Method not allowed' },
            }),
        );
      }
      const images = mode === 'empty' ? [] : [ENTRY_NEW, ENTRY_OLD];
      return of(new HttpResponse({ status: 200, body: { images } }));
    }
    if (req.url === `${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${ENTRY_NEW.id}`) {
      return of(new HttpResponse({ status: 200, body: pngBlob(PNG_2X1_B64) }));
    }
    if (req.url === `${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${ENTRY_OLD.id}`) {
      return of(new HttpResponse({ status: 200, body: pngBlob(PNG_1X1_B64) }));
    }
    return throwError(() => new HttpErrorResponse({ status: 404, url: req.url }));
  };

  beforeEach(() => {
    mode = 'two-images';
    listCalls = 0;
    revoked = [];
    originalRevoke = URL.revokeObjectURL;
    URL.revokeObjectURL = (url: string) => {
      revoked.push(url);
      originalRevoke.call(URL, url);
    };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([mockImagesInterceptor])),
        provideTestPlatformOrigins({ workspaces: ORIGIN }),
      ],
    });
  });

  afterEach(() => {
    URL.revokeObjectURL = originalRevoke;
  });

  it('opens on OSC 5113;images;<id>, renders real PNGs, cycles with ArrowRight/ArrowLeft, closes on F7/Esc, revokes URLs, and returns focus', async () => {
    const fixture = TestBed.createComponent(TerminalImageHost);
    fixture.detectChanges();
    await fixture.componentInstance.screen().drawn();

    // Emit private OSC 5113;images;<agentId> into the terminal stream.
    fixture.componentInstance.frames.set({
      generation: 1,
      chunks: [...fixture.componentInstance.frames().chunks, `\x1b]5113;images;${AGENT_ID}\x1b\\`],
    });
    fixture.detectChanges();
    await fixture.componentInstance.screen().drawn();

    const dialog = page.getByRole('dialog', { name: 'Submitted agent images' });
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog).toMatchTextContent('1 / 2');
    await expect.element(dialog).toMatchTextContent('2×1');

    // Verify real PNG decode in Chromium (2×1 image).
    const imgEl = () =>
      (fixture.nativeElement as HTMLElement).querySelector<HTMLImageElement>('img.preview-image');
    await expect.poll(() => imgEl()?.complete && imgEl()?.naturalWidth).toBe(2);
    expect(imgEl()!.naturalHeight).toBe(1);
    const firstUrl = imgEl()!.src;
    expect(firstUrl.startsWith('blob:')).toBe(true);

    // ArrowRight cycles to older 1×1 PNG and revokes firstUrl.
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();
    await expect.element(dialog).toMatchTextContent('2 / 2');
    await expect.poll(() => imgEl()?.complete && imgEl()?.naturalWidth).toBe(1);
    expect(revoked).toContain(firstUrl);
    const secondUrl = imgEl()!.src;

    // ArrowLeft cycles back to newest 2×1 PNG and revokes secondUrl.
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();
    await expect.element(dialog).toMatchTextContent('1 / 2');
    await expect.poll(() => imgEl()?.complete && imgEl()?.naturalWidth).toBe(2);
    expect(revoked).toContain(secondUrl);
    const thirdUrl = imgEl()!.src;

    // Refresh reloads the list and image.
    const callsBefore = listCalls;
    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect.poll(() => listCalls).toBe(callsBefore + 1);
    expect(revoked).toContain(thirdUrl);
    const fourthUrl = imgEl()!.src;

    // F7 closes the modal, revokes the active URL, and restores focus to xterm's textarea.
    const f7 = new KeyboardEvent('keydown', { key: 'F7', bubbles: true, cancelable: true });
    window.dispatchEvent(f7);
    expect(f7.defaultPrevented).toBe(true);
    fixture.detectChanges();

    expect(fixture.componentInstance.previewAgentId()).toBeNull();
    expect(revoked).toContain(fourthUrl);
    const textarea = (fixture.nativeElement as HTMLElement).querySelector<HTMLTextAreaElement>(
      'textarea.xterm-helper-textarea',
    );
    expect(document.activeElement).toBe(textarea);

    // Reopen and close via Escape.
    fixture.componentInstance.previewAgentId.set(AGENT_ID);
    fixture.detectChanges();
    await expect.element(dialog).toBeVisible();
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();
    expect(fixture.componentInstance.previewAgentId()).toBeNull();
    expect(document.activeElement).toBe(textarea);
  });

  it('renders empty and old-daemon error states cleanly', async () => {
    mode = 'empty';
    const fixture = TestBed.createComponent(TerminalImageHost);
    fixture.componentInstance.previewAgentId.set(AGENT_ID);
    fixture.detectChanges();

    const dialog = page.getByRole('dialog', { name: 'Submitted agent images' });
    await expect.element(dialog).toMatchTextContent('No submitted images for this agent yet.');

    mode = 'old-daemon';
    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect
      .element(dialog)
      .toMatchTextContent('This agent’s workspace is too old to preview images yet.');
  });
});
