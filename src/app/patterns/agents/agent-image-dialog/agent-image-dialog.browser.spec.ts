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
import { QitsTerminalScreen, type ScreenFrames } from '@qits/angular/terminal';
import { TERMINAL_SCREEN_CLASS } from '$core/workspaces/terminal-socket';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import {
  AgentImageDialog,
  type AgentImageEntry,
  type AgentImagePitchEntry,
} from './agent-image-dialog';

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
  imports: [AgentImageDialog, QitsTerminalScreen],
  host: { class: 'block w-[36rem] p-4' },
  template: `
    <div #pane class="h-48">
      <qits-terminal-screen
        [frames]="frames()"
        [attached]="true"
        [screenClass]="terminalScreenClass"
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
  readonly screen = viewChild.required(QitsTerminalScreen);
  readonly terminalScreenClass = TERMINAL_SCREEN_CLASS;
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

const PITCH_V1: AgentImagePitchEntry = {
  version: 1,
  note: 'PNG-only draft',
  hasHtml: false,
  width: 1,
  height: 1,
  imageSize: 68,
  createdAt: '2026-12-31T19:06:00Z',
  imagePath: `/var/tmp/qits-agent-images/${AGENT_ID}/0195a000-0000-7000-8000-000000000002.pitches/v1.png`,
};

const PITCH_V2: AgentImagePitchEntry = {
  version: 2,
  note: 'Polished button spacing',
  hasHtml: true,
  width: 2,
  height: 1,
  imageSize: 70,
  htmlBytes: 180,
  createdAt: '2026-12-31T19:07:00Z',
  imagePath: `/var/tmp/qits-agent-images/${AGENT_ID}/0195a000-0000-7000-8000-000000000002.pitches/v2.png`,
  htmlPath: `/var/tmp/qits-agent-images/${AGENT_ID}/0195a000-0000-7000-8000-000000000002.pitches/v2.html`,
};

const ENTRY_WITH_PITCHES: AgentImageEntry = {
  ...ENTRY_NEW,
  hasHtml: true,
  htmlPath: `/var/tmp/qits-agent-images/${AGENT_ID}/0195a000-0000-7000-8000-000000000002.html`,
  cssWidth: 200,
  cssHeight: 80,
  backdropColor: '#ffffff',
  colorScheme: 'light',
  pitches: [PITCH_V1, PITCH_V2],
  latestPitchVersion: 2,
  latestPitchAt: PITCH_V2.createdAt,
};

const PITCH_HTML_V2 =
  '<!doctype html><html><body><div id="pitch">Proposed v2</div><script>window.parent.__pitchScriptRan = true;</script></body></html>';

describe('AgentImageDialog (Chromium)', () => {
  let mode: 'two-images' | 'with-pitches' | 'empty' | 'old-daemon';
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
      const images =
        mode === 'empty'
          ? []
          : mode === 'with-pitches'
            ? [ENTRY_WITH_PITCHES, ENTRY_OLD]
            : [ENTRY_NEW, ENTRY_OLD];
      return of(new HttpResponse({ status: 200, body: { images } }));
    }
    if (req.url === `${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${ENTRY_NEW.id}`) {
      return of(new HttpResponse({ status: 200, body: pngBlob(PNG_2X1_B64) }));
    }
    if (req.url === `${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${ENTRY_OLD.id}`) {
      return of(new HttpResponse({ status: 200, body: pngBlob(PNG_1X1_B64) }));
    }
    if (
      req.url === `${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${ENTRY_NEW.id}/pitches/2/image`
    ) {
      return of(new HttpResponse({ status: 200, body: pngBlob(PNG_2X1_B64) }));
    }
    if (
      req.url === `${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${ENTRY_NEW.id}/pitches/1/image`
    ) {
      return of(new HttpResponse({ status: 200, body: pngBlob(PNG_1X1_B64) }));
    }
    if (
      req.url === `${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${ENTRY_NEW.id}/pitches/2/html`
    ) {
      return of(new HttpResponse({ status: 200, body: PITCH_HTML_V2 }));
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

  it('renders Original above Proposed pitch PNG and strictly sandboxed HTML in Chromium, steps versions, refreshes on r, and revokes all URLs (qits-6095)', async () => {
    mode = 'with-pitches';
    const win = window as Window & { __pitchScriptRan?: boolean };
    delete win.__pitchScriptRan;

    const fixture = TestBed.createComponent(TerminalImageHost);
    fixture.componentInstance.previewAgentId.set(AGENT_ID);
    fixture.detectChanges();

    const dialog = page.getByRole('dialog', { name: 'Submitted agent images' });
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog).toMatchTextContent('Original');
    await expect.element(dialog).toMatchTextContent('Proposed');
    await expect.element(dialog).toMatchTextContent('v2/2');
    await expect.element(dialog).toMatchTextContent('Polished button spacing');

    const root = fixture.nativeElement as HTMLElement;
    const origImg = () => root.querySelector<HTMLImageElement>('img.preview-image');
    const pitchImg = () => root.querySelector<HTMLImageElement>('img.pitch-preview-image');
    await expect.poll(() => origImg()?.complete && origImg()?.naturalWidth).toBe(2);
    await expect.poll(() => pitchImg()?.complete && pitchImg()?.naturalWidth).toBe(2);

    // Visually stacked: Original is rendered strictly above Proposed.
    const origRect = root.querySelector('.original-section')!.getBoundingClientRect();
    const pitchRect = root.querySelector('.pitch-section')!.getBoundingClientRect();
    expect(origRect.bottom).toBeLessThanOrEqual(pitchRect.top + 1);

    const origUrl = origImg()!.src;
    const v2PitchUrl = pitchImg()!.src;

    // Switch to Sandboxed HTML: revokes v2 pitch PNG URL, renders <iframe sandbox=""> with zero script execution.
    await page.getByRole('button', { name: 'Sandboxed HTML' }).click();
    fixture.detectChanges();
    expect(revoked).toContain(v2PitchUrl);

    const frameEl = () => root.querySelector<HTMLIFrameElement>('iframe.pitch-preview-frame');
    await expect.poll(() => frameEl() !== null).toBe(true);
    expect(frameEl()!.getAttribute('sandbox')).toBe('');
    expect(frameEl()!.getAttribute('srcdoc')).toContain('Proposed v2');
    // Opaque null origin in real Chromium means contentDocument is inaccessible and scripts cannot run.
    expect(frameEl()!.contentDocument).toBeNull();
    expect(win.__pitchScriptRan).toBeUndefined();

    // ArrowUp steps to v1 (PNG-only, hasHtml: false): omits Sandboxed HTML toggle and decodes 1×1 PNG.
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();
    await expect.element(dialog).toMatchTextContent('v1/2');
    await expect.element(dialog).toMatchTextContent('PNG-only draft');
    await expect.poll(() => pitchImg()?.complete && pitchImg()?.naturalWidth).toBe(1);
    expect(root.querySelector('button.pitch-mode-html')).toBeNull();
    const v1PitchUrl = pitchImg()!.src;

    // `]` steps back to v2 and revokes v1 pitch URL.
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: ']', bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();
    await expect.element(dialog).toMatchTextContent('v2/2');
    await expect.poll(() => pitchImg()?.complete && pitchImg()?.naturalWidth).toBe(2);
    expect(revoked).toContain(v1PitchUrl);
    const v2ReloadedUrl = pitchImg()!.src;

    // `r` refreshes and revokes both active URLs.
    const callsBefore = listCalls;
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();
    await expect.poll(() => listCalls).toBe(callsBefore + 1);
    expect(revoked).toContain(origUrl);
    expect(revoked).toContain(v2ReloadedUrl);

    await expect.poll(() => origImg()?.complete && origImg()?.naturalWidth).toBe(2);
    await expect.poll(() => pitchImg()?.complete && pitchImg()?.naturalWidth).toBe(2);
    const finalOrigUrl = origImg()!.src;
    const finalPitchUrl = pitchImg()!.src;

    // Escape closes and revokes both final URLs.
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();
    expect(fixture.componentInstance.previewAgentId()).toBeNull();
    expect(revoked).toContain(finalOrigUrl);
    expect(revoked).toContain(finalPitchUrl);
  });
});
