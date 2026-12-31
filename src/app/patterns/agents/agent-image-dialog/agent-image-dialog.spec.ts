import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, PLATFORM_ID, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { AgentImageDialog, agentImagesRefusal, type AgentImageEntry } from './agent-image-dialog';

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
});
