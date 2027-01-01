import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, PLATFORM_ID, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import {
  AgentImageDialog,
  agentImagesRefusal,
  type AgentImageEntry,
  type AgentImagePitchEntry,
} from './agent-image-dialog';

const ORIGIN = 'https://workspaces.qits.example';
const AGENT_ID = 'agent-42';

const IMAGE_NEW: AgentImageEntry = {
  id: '0195a000-0000-7000-8000-000000000002.png',
  filename: '0195a000-0000-7000-8000-000000000002.png',
  contentType: 'image/png',
  size: 12_345,
  createdAt: '2026-12-31T19:05:00Z',
  width: 800,
  height: 120,
  path: `/var/tmp/qits-agent-images/${AGENT_ID}/0195a000-0000-7000-8000-000000000002.png`,
};

const PITCH_V1: AgentImagePitchEntry = {
  version: 1,
  note: 'PNG-only quick sketch',
  hasHtml: false,
  width: 800,
  height: 120,
  imageSize: 4096,
  createdAt: '2026-12-31T19:06:00Z',
  imagePath: `/var/tmp/qits-agent-images/${AGENT_ID}/0195a000-0000-7000-8000-000000000002.pitches/v1.png`,
};

const PITCH_V2: AgentImagePitchEntry = {
  version: 2,
  note: 'Aligned primary action button with rounded pill style',
  hasHtml: true,
  width: 800,
  height: 140,
  imageSize: 6144,
  htmlBytes: 512,
  createdAt: '2026-12-31T19:08:00Z',
  imagePath: `/var/tmp/qits-agent-images/${AGENT_ID}/0195a000-0000-7000-8000-000000000002.pitches/v2.png`,
  htmlPath: `/var/tmp/qits-agent-images/${AGENT_ID}/0195a000-0000-7000-8000-000000000002.pitches/v2.html`,
};

const IMAGE_WITH_PITCHES: AgentImageEntry = {
  ...IMAGE_NEW,
  hasHtml: true,
  htmlPath: `/var/tmp/qits-agent-images/${AGENT_ID}/0195a000-0000-7000-8000-000000000002.html`,
  cssWidth: 400,
  cssHeight: 60,
  backdropColor: '#ffffff',
  colorScheme: 'light',
  pitches: [PITCH_V1, PITCH_V2],
  latestPitchVersion: 2,
  latestPitchAt: PITCH_V2.createdAt,
};

const IMAGE_OLD: AgentImageEntry = {
  id: '0195a000-0000-7000-8000-000000000001.jpg',
  filename: '0195a000-0000-7000-8000-000000000001.jpg',
  contentType: 'image/jpeg',
  size: 512,
  createdAt: '2026-12-31T19:00:00Z',
  path: `/var/tmp/qits-agent-images/${AGENT_ID}/0195a000-0000-7000-8000-000000000001.jpg`,
};

@Component({
  imports: [AgentImageDialog],
  template: `@if (open()) {
    <app-agent-image-dialog [agentId]="agentId()" (closed)="onClosed()" />
  }`,
})
class Host {
  readonly open = signal(true);
  readonly agentId = signal(AGENT_ID);
  closed = 0;

  onClosed(): void {
    this.closed += 1;
    this.open.set(false);
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('agentImagesRefusal', () => {
  it('formats old-daemon 404/405, server messages, statuses, and unreachable errors', () => {
    expect(agentImagesRefusal(new HttpErrorResponse({ status: 405 }))).toBe(
      'This agent’s workspace is too old to preview images yet.',
    );
    expect(
      agentImagesRefusal(
        new HttpErrorResponse({ status: 404, error: { message: 'No such endpoint' } }),
      ),
    ).toBe('This agent’s workspace is too old to preview images yet.');
    expect(
      agentImagesRefusal(
        new HttpErrorResponse({ status: 404, error: { message: 'No such image' } }),
      ),
    ).toBe('No such image.');
    expect(
      agentImagesRefusal(
        new HttpErrorResponse({
          status: 409,
          error: { message: 'The agent is waiting for a workspace' },
        }),
      ),
    ).toBe('The agent is waiting for a workspace.');
    expect(agentImagesRefusal(new HttpErrorResponse({ status: 503 }))).toBe(
      'Could not load images (503).',
    );
    expect(agentImagesRefusal(new HttpErrorResponse({ status: 0 }))).toBe(
      'Could not load images: the service is unreachable.',
    );
    expect(agentImagesRefusal(new Error('Decode failed'))).toBe('Decode failed.');
  });
});

describe('AgentImageDialog', () => {
  let http: HttpTestingController;
  let createdUrls: string[];
  let revokedUrls: string[];
  let originalCreateObjectURL: typeof URL.createObjectURL;
  let originalRevokeObjectURL: typeof URL.revokeObjectURL;

  beforeEach(() => {
    createdUrls = [];
    revokedUrls = [];
    originalCreateObjectURL = URL.createObjectURL;
    originalRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => {
      const next = `blob:agent-image-${createdUrls.length + 1}`;
      createdUrls.push(next);
      return next;
    });
    URL.revokeObjectURL = vi.fn((url: string) => {
      revokedUrls.push(url);
    });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideTestPlatformOrigins({ workspaces: ORIGIN }),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  async function flush(fixture: ComponentFixture<Host>) {
    TestBed.tick();
    await settle();
    fixture.detectChanges();
  }

  it('lists images, renders the newest blob with metadata, cycles with Left/Right, refreshes, and revokes object URLs', async () => {
    const fixture = TestBed.createComponent(Host);
    await flush(fixture);
    const element = fixture.nativeElement as HTMLElement;
    const dialog = element.querySelector<HTMLDialogElement>('dialog');
    expect(dialog).not.toBeNull();
    expect(dialog!.getAttribute('role')).toBe('dialog');
    expect(dialog!.getAttribute('aria-label')).toBe('Submitted agent images');
    expect(dialog!.hasAttribute('open')).toBe(true);
    expect(element.querySelector('.loading-list')?.textContent).toContain(
      'Loading submitted images',
    );

    const listReq = http.expectOne(`${ORIGIN}/workspaces/agent/${AGENT_ID}/images`);
    expect(listReq.request.method).toBe('GET');
    listReq.flush({ images: [IMAGE_NEW, IMAGE_OLD] });
    await flush(fixture);

    const imgReq1 = http.expectOne(`${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${IMAGE_NEW.id}`);
    expect(imgReq1.request.method).toBe('GET');
    expect(imgReq1.request.responseType).toBe('blob');
    imgReq1.flush(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
    await flush(fixture);

    expect(element.querySelector('.image-position')?.textContent?.trim()).toBe('1 / 2');
    expect(element.querySelector('.image-meta')?.textContent).toContain('800×120');
    expect(element.querySelector('.image-meta')?.textContent).toContain('12.1 KiB');
    expect(element.querySelector('.image-path')?.textContent?.trim()).toBe(IMAGE_NEW.path);
    const img = element.querySelector<HTMLImageElement>('img.preview-image');
    expect(img?.getAttribute('src')).toBe('blob:agent-image-1');
    expect(img?.getAttribute('alt')).toBe(IMAGE_NEW.filename);
    expect(element.querySelector<HTMLButtonElement>('button.prev-image')!.disabled).toBe(true);
    expect(element.querySelector<HTMLButtonElement>('button.next-image')!.disabled).toBe(false);

    // ArrowRight cycles to older image and revokes the previous object URL.
    const rightEvent = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true,
    });
    dialog!.dispatchEvent(rightEvent);
    expect(rightEvent.defaultPrevented).toBe(true);
    await flush(fixture);
    expect(revokedUrls).toEqual(['blob:agent-image-1']);

    const imgReq2 = http.expectOne(`${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${IMAGE_OLD.id}`);
    expect(imgReq2.request.responseType).toBe('blob');
    imgReq2.flush(new Blob([new Uint8Array([255, 216, 255])], { type: 'image/jpeg' }));
    await flush(fixture);

    expect(element.querySelector('.image-position')?.textContent?.trim()).toBe('2 / 2');
    expect(element.querySelector<HTMLImageElement>('img.preview-image')?.getAttribute('src')).toBe(
      'blob:agent-image-2',
    );
    expect(element.querySelector<HTMLButtonElement>('button.prev-image')!.disabled).toBe(false);
    expect(element.querySelector<HTMLButtonElement>('button.next-image')!.disabled).toBe(true);

    // ArrowLeft cycles back to newer image and revokes blob:agent-image-2.
    dialog!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }),
    );
    await flush(fixture);
    expect(revokedUrls).toEqual(['blob:agent-image-1', 'blob:agent-image-2']);
    http
      .expectOne(`${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${IMAGE_NEW.id}`)
      .flush(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
    await flush(fixture);
    expect(element.querySelector('.image-position')?.textContent?.trim()).toBe('1 / 2');
    expect(element.querySelector<HTMLImageElement>('img.preview-image')?.getAttribute('src')).toBe(
      'blob:agent-image-3',
    );

    // Refresh re-fetches the list and newest image, revoking the prior object URL.
    element.querySelector<HTMLButtonElement>('button.refresh-images')!.click();
    await flush(fixture);
    expect(revokedUrls).toEqual(['blob:agent-image-1', 'blob:agent-image-2', 'blob:agent-image-3']);
    http.expectOne(`${ORIGIN}/workspaces/agent/${AGENT_ID}/images`).flush({ images: [IMAGE_NEW] });
    await flush(fixture);
    http
      .expectOne(`${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${IMAGE_NEW.id}`)
      .flush(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
    await flush(fixture);
    expect(element.querySelector('.image-position')?.textContent?.trim()).toBe('1 / 1');

    // Close button revokes active object URL and emits closed once.
    element.querySelector<HTMLButtonElement>('button.close-images')!.click();
    await flush(fixture);
    expect(fixture.componentInstance.closed).toBe(1);
    expect(revokedUrls).toEqual([
      'blob:agent-image-1',
      'blob:agent-image-2',
      'blob:agent-image-3',
      'blob:agent-image-4',
    ]);
    expect(element.querySelector('dialog')).toBeNull();
  });

  it('closes on F7, Escape, and backdrop click', async () => {
    const fixture = TestBed.createComponent(Host);
    await flush(fixture);
    http.expectOne(`${ORIGIN}/workspaces/agent/${AGENT_ID}/images`).flush({ images: [] });
    await flush(fixture);

    const f7 = new KeyboardEvent('keydown', { key: 'F7', bubbles: true, cancelable: true });
    fixture.nativeElement.querySelector('dialog')!.dispatchEvent(f7);
    expect(f7.defaultPrevented).toBe(true);
    await flush(fixture);
    expect(fixture.componentInstance.closed).toBe(1);

    // Reopen and close via Escape.
    fixture.componentInstance.open.set(true);
    await flush(fixture);
    http.expectOne(`${ORIGIN}/workspaces/agent/${AGENT_ID}/images`).flush({ images: [] });
    await flush(fixture);
    fixture.nativeElement
      .querySelector('dialog')!
      .dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
    await flush(fixture);
    expect(fixture.componentInstance.closed).toBe(2);

    // Reopen and close via backdrop click.
    fixture.componentInstance.open.set(true);
    await flush(fixture);
    http.expectOne(`${ORIGIN}/workspaces/agent/${AGENT_ID}/images`).flush({ images: [] });
    await flush(fixture);
    fixture.nativeElement
      .querySelector('dialog')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush(fixture);
    expect(fixture.componentInstance.closed).toBe(3);
  });

  it('shows empty state when no images have been submitted', async () => {
    const fixture = TestBed.createComponent(Host);
    await flush(fixture);
    http.expectOne(`${ORIGIN}/workspaces/agent/${AGENT_ID}/images`).flush({ images: [] });
    await flush(fixture);

    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('.empty-images')?.textContent).toContain(
      'No submitted images for this agent yet.',
    );
    expect(element.querySelector('img.preview-image')).toBeNull();
    expect(element.querySelector('.image-position')).toBeNull();
  });

  it('shows list errors (including old-daemon 405) and image content errors cleanly', async () => {
    const fixture = TestBed.createComponent(Host);
    await flush(fixture);
    http
      .expectOne(`${ORIGIN}/workspaces/agent/${AGENT_ID}/images`)
      .flush({ message: 'Method not allowed' }, { status: 405, statusText: 'Method Not Allowed' });
    await flush(fixture);

    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('.list-error')?.textContent?.trim()).toBe(
      'This agent’s workspace is too old to preview images yet.',
    );

    // Refresh succeeds for list, but fetching the image bytes fails with 404.
    element.querySelector<HTMLButtonElement>('button.refresh-images')!.click();
    await flush(fixture);
    http.expectOne(`${ORIGIN}/workspaces/agent/${AGENT_ID}/images`).flush({ images: [IMAGE_NEW] });
    await flush(fixture);
    http
      .expectOne(`${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${IMAGE_NEW.id}`)
      .flush(new Blob(), { status: 404, statusText: 'Not Found' });
    await flush(fixture);

    expect(element.querySelector('.image-error')?.textContent?.trim()).toBe(
      'Could not load images (404).',
    );
    expect(element.querySelector('img.preview-image')).toBeNull();
  });

  it('revokes object URL if destroyed while open and discards stale in-flight blobs', async () => {
    const fixture = TestBed.createComponent(Host);
    await flush(fixture);
    http.expectOne(`${ORIGIN}/workspaces/agent/${AGENT_ID}/images`).flush({ images: [IMAGE_NEW] });
    await flush(fixture);
    const pendingBlob = http.expectOne(
      `${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${IMAGE_NEW.id}`,
    );

    // Destroy before the blob responds -> no leaked object URL.
    fixture.destroy();
    pendingBlob.flush(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
    await settle();
    expect(createdUrls).toEqual([]);
    expect(revokedUrls).toEqual([]);
  });

  it('renders Original above Proposed pitch, steps versions via buttons and ArrowUp/ArrowDown/[/], toggles Sandboxed HTML with sandbox="", and revokes all object URLs (qits-6095)', async () => {
    const fixture = TestBed.createComponent(Host);
    await flush(fixture);
    const element = fixture.nativeElement as HTMLElement;
    const dialog = element.querySelector<HTMLDialogElement>('dialog')!;

    http
      .expectOne(`${ORIGIN}/workspaces/agent/${AGENT_ID}/images`)
      .flush({ images: [IMAGE_WITH_PITCHES, IMAGE_OLD] });
    await flush(fixture);

    // Fetches both original PNG and latest pitch (v2) PNG.
    const origReq = http.expectOne(
      `${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${IMAGE_WITH_PITCHES.id}`,
    );
    const pitchReqV2 = http.expectOne(
      `${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${IMAGE_WITH_PITCHES.id}/pitches/2/image`,
    );
    expect(pitchReqV2.request.responseType).toBe('blob');
    origReq.flush(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
    pitchReqV2.flush(new Blob([new Uint8Array([137, 80, 78, 71, 2])], { type: 'image/png' }));
    await flush(fixture);

    const origSection = element.querySelector('.original-section');
    const pitchSection = element.querySelector('.pitch-section');
    expect(origSection).not.toBeNull();
    expect(pitchSection).not.toBeNull();
    // Original section precedes Proposed section in DOM order.
    expect(
      origSection!.compareDocumentPosition(pitchSection!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    expect(element.querySelector('.pitch-version')?.textContent?.trim()).toBe('v2/2');
    expect(element.querySelector('.pitch-note')?.textContent?.trim()).toBe(PITCH_V2.note);
    expect(element.querySelector<HTMLImageElement>('img.preview-image')?.getAttribute('src')).toBe(
      'blob:agent-image-1',
    );
    expect(
      element.querySelector<HTMLImageElement>('img.pitch-preview-image')?.getAttribute('src'),
    ).toBe('blob:agent-image-2');
    expect(element.querySelector<HTMLButtonElement>('button.prev-pitch')!.disabled).toBe(false);
    expect(element.querySelector<HTMLButtonElement>('button.next-pitch')!.disabled).toBe(true);

    // Both Image and Sandboxed HTML toggle buttons are shown when hasHtml is true.
    const imgModeBtn = element.querySelector<HTMLButtonElement>('button.pitch-mode-image')!;
    const htmlModeBtn = element.querySelector<HTMLButtonElement>('button.pitch-mode-html')!;
    expect(imgModeBtn.getAttribute('aria-pressed')).toBe('true');
    expect(htmlModeBtn.getAttribute('aria-pressed')).toBe('false');

    // Switch to Sandboxed HTML: revokes pitch PNG object URL and renders <iframe sandbox="" srcdoc>.
    htmlModeBtn.click();
    await flush(fixture);
    expect(revokedUrls).toEqual(['blob:agent-image-2']);
    const htmlReq = http.expectOne(
      `${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${IMAGE_WITH_PITCHES.id}/pitches/2/html`,
    );
    expect(htmlReq.request.responseType).toBe('text');
    htmlReq.flush('<!doctype html><html><body><button>Proposed v2</button></body></html>');
    await flush(fixture);

    expect(htmlModeBtn.getAttribute('aria-pressed')).toBe('true');
    expect(imgModeBtn.getAttribute('aria-pressed')).toBe('false');
    const iframe = element.querySelector<HTMLIFrameElement>('iframe.pitch-preview-frame');
    expect(iframe).not.toBeNull();
    expect(iframe!.getAttribute('sandbox')).toBe('');
    expect(iframe!.getAttribute('srcdoc')).toContain('Proposed v2');
    expect(element.querySelector('img.pitch-preview-image')).toBeNull();

    // Step to v1 (PNG-only, hasHtml: false) via ArrowUp: hides HTML toggle and loads v1 PNG.
    const upEvent = new KeyboardEvent('keydown', {
      key: 'ArrowUp',
      bubbles: true,
      cancelable: true,
    });
    dialog.dispatchEvent(upEvent);
    expect(upEvent.defaultPrevented).toBe(true);
    await flush(fixture);

    const pitchReqV1 = http.expectOne(
      `${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${IMAGE_WITH_PITCHES.id}/pitches/1/image`,
    );
    pitchReqV1.flush(new Blob([new Uint8Array([137, 80, 78, 71, 1])], { type: 'image/png' }));
    await flush(fixture);

    expect(element.querySelector('.pitch-version')?.textContent?.trim()).toBe('v1/2');
    expect(element.querySelector('.pitch-note')?.textContent?.trim()).toBe(PITCH_V1.note);
    expect(element.querySelector('button.pitch-mode-html')).toBeNull();
    expect(element.querySelector('iframe.pitch-preview-frame')).toBeNull();
    expect(
      element.querySelector<HTMLImageElement>('img.pitch-preview-image')?.getAttribute('src'),
    ).toBe('blob:agent-image-3');
    expect(element.querySelector<HTMLButtonElement>('button.prev-pitch')!.disabled).toBe(true);
    expect(element.querySelector<HTMLButtonElement>('button.next-pitch')!.disabled).toBe(false);

    // Step back to v2 via `]` key: revokes v1 pitch URL and fetches v2 PNG.
    dialog.dispatchEvent(
      new KeyboardEvent('keydown', { key: ']', bubbles: true, cancelable: true }),
    );
    await flush(fixture);
    expect(revokedUrls).toEqual(['blob:agent-image-2', 'blob:agent-image-3']);
    http
      .expectOne(
        `${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${IMAGE_WITH_PITCHES.id}/pitches/2/image`,
      )
      .flush(new Blob([new Uint8Array([137, 80, 78, 71, 2])], { type: 'image/png' }));
    await flush(fixture);
    expect(element.querySelector('.pitch-version')?.textContent?.trim()).toBe('v2/2');

    // Step back to v1 via `[` key, then forward via ArrowDown.
    dialog.dispatchEvent(
      new KeyboardEvent('keydown', { key: '[', bubbles: true, cancelable: true }),
    );
    await flush(fixture);
    expect(revokedUrls).toEqual(['blob:agent-image-2', 'blob:agent-image-3', 'blob:agent-image-4']);
    http
      .expectOne(
        `${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${IMAGE_WITH_PITCHES.id}/pitches/1/image`,
      )
      .flush(new Blob([new Uint8Array([137, 80, 78, 71, 1])], { type: 'image/png' }));
    await flush(fixture);
    expect(element.querySelector('.pitch-version')?.textContent?.trim()).toBe('v1/2');

    dialog.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
    );
    await flush(fixture);
    http
      .expectOne(
        `${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${IMAGE_WITH_PITCHES.id}/pitches/2/image`,
      )
      .flush(new Blob([new Uint8Array([137, 80, 78, 71, 2])], { type: 'image/png' }));
    await flush(fixture);
    expect(element.querySelector('.pitch-version')?.textContent?.trim()).toBe('v2/2');

    // ArrowRight to older unpitched image revokes BOTH original and pitch object URLs and shows single-image view.
    dialog.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
    );
    await flush(fixture);
    expect(revokedUrls).toContain('blob:agent-image-1');
    expect(revokedUrls).toContain('blob:agent-image-6');
    http
      .expectOne(`${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${IMAGE_OLD.id}`)
      .flush(new Blob([new Uint8Array([255, 216, 255])], { type: 'image/jpeg' }));
    await flush(fixture);

    expect(element.querySelector('.pitch-section')).toBeNull();
    expect(element.querySelector('.original-section')).toBeNull();
    expect(element.querySelector<HTMLImageElement>('img.preview-image')?.getAttribute('src')).toBe(
      'blob:agent-image-7',
    );

    // `r` refreshes list and revokes prior object URL.
    const rEvent = new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true });
    dialog.dispatchEvent(rEvent);
    expect(rEvent.defaultPrevented).toBe(true);
    await flush(fixture);
    expect(revokedUrls).toContain('blob:agent-image-7');
    http
      .expectOne(`${ORIGIN}/workspaces/agent/${AGENT_ID}/images`)
      .flush({ images: [IMAGE_WITH_PITCHES] });
    await flush(fixture);
    http
      .expectOne(`${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${IMAGE_WITH_PITCHES.id}`)
      .flush(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
    http
      .expectOne(
        `${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${IMAGE_WITH_PITCHES.id}/pitches/2/image`,
      )
      .flush(new Blob([new Uint8Array([137, 80, 78, 71, 2])], { type: 'image/png' }));
    await flush(fixture);

    // Closing revokes BOTH active object URLs (original + pitch).
    element.querySelector<HTMLButtonElement>('button.close-images')!.click();
    await flush(fixture);
    expect(revokedUrls).toContain('blob:agent-image-8');
    expect(revokedUrls).toContain('blob:agent-image-9');
    expect(revokedUrls.length).toBe(createdUrls.length);
  });

  it('shows pitch fetch errors without breaking the Original image and discards stale in-flight pitch blobs on destroy', async () => {
    const fixture = TestBed.createComponent(Host);
    await flush(fixture);
    http
      .expectOne(`${ORIGIN}/workspaces/agent/${AGENT_ID}/images`)
      .flush({ images: [IMAGE_WITH_PITCHES] });
    await flush(fixture);

    http
      .expectOne(`${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${IMAGE_WITH_PITCHES.id}`)
      .flush(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
    http
      .expectOne(
        `${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${IMAGE_WITH_PITCHES.id}/pitches/2/image`,
      )
      .flush(new Blob(), { status: 500, statusText: 'Server Error' });
    await flush(fixture);

    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector<HTMLImageElement>('img.preview-image')?.getAttribute('src')).toBe(
      'blob:agent-image-1',
    );
    expect(element.querySelector('.pitch-error')?.textContent?.trim()).toBe(
      'Could not load images (500).',
    );

    // Step to v1, then destroy before v1 pitch blob resolves: original revoked, no leaked pitch URL.
    element.querySelector<HTMLButtonElement>('button.prev-pitch')!.click();
    await flush(fixture);
    const pendingPitch = http.expectOne(
      `${ORIGIN}/workspaces/agent/${AGENT_ID}/images/${IMAGE_WITH_PITCHES.id}/pitches/1/image`,
    );
    fixture.destroy();
    pendingPitch.flush(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
    await settle();

    expect(createdUrls).toEqual(['blob:agent-image-1']);
    expect(revokedUrls).toEqual(['blob:agent-image-1']);
  });
});
