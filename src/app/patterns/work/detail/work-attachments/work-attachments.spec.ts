import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QitsBearerFetch, qitsResource } from '@qits/angular';
import { client as projectsClient } from '../../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../../api/projects/client/client.gen';
import { MAX_ATTACHMENT_BYTES } from '$core/work/work-attachments';
import { WORK_ATTACHMENTS } from '$core/work/work-attachments.operations';
import { provideTestPlatformOrigins } from '../../../../../testing/platform-origins';
import { WorkAttachments } from './work-attachments';

const settle = () => new Promise((resolve) => setTimeout(resolve));

@Component({
  imports: [WorkAttachments],
  template: `<app-work-attachments [qualifiedId]="id()" [attachments]="attachments" />`,
})
class Host {
  readonly id = signal('qits-5882');
  readonly attachments = qitsResource(WORK_ATTACHMENTS, () => ({
    path: { qualifiedId: this.id() },
  }));
}

const IMAGE_ATTACHMENT = {
  id: 'att-img',
  filename: 'screenshot.png',
  mimeType: 'image/png',
  size: 2048,
  uploadedBy: 'alice',
  uploadedByName: 'Alice',
  createdAt: '2026-12-29T18:00:00Z',
  large: false,
  path: '/projects/api/work/qits-5882/attachments/att-img/content',
  url: 'https://projects.test/projects/api/work/qits-5882/attachments/att-img/content',
};

const HTML_ATTACHMENT = {
  id: 'att-html',
  filename: 'capture.html',
  mimeType: 'text/html',
  size: 86_118,
  uploadedBy: 'desk',
  uploadedByName: 'Delivery Desk',
  createdAt: '2026-12-29T18:01:00Z',
  large: true,
  path: '/projects/api/work/qits-5882/attachments/att-html/content',
  url: 'https://projects.test/projects/api/work/qits-5882/attachments/att-html/content',
};

describe('WorkAttachments', () => {
  let http: HttpTestingController;
  let fetchObjectUrl: ReturnType<typeof vi.fn>;
  let download: ReturnType<typeof vi.fn>;
  const revoked: string[] = [];
  const originalRevoke = URL.revokeObjectURL;

  beforeEach(() => {
    revoked.length = 0;
    URL.revokeObjectURL = (url: string) => {
      revoked.push(url);
    };
    fetchObjectUrl = vi.fn(async (url: string) => `blob:${url}`);
    download = vi.fn(async () => undefined);

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideTestPlatformOrigins({ projects: 'https://projects.test' }),
        { provide: QitsBearerFetch, useValue: { fetchObjectUrl, download } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    URL.revokeObjectURL = originalRevoke;
    http.verify();
  });

  async function mount(attachments: readonly unknown[] = [IMAGE_ATTACHMENT, HTML_ATTACHMENT]) {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await settle();
    http.expectOne('/projects/api/work/qits-5882/attachments').flush({ attachments });
    await settle();
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    return fixture;
  }

  it('previews raster images with bearer auth, links other files with size, and revokes object URLs on destroy', async () => {
    const fixture = await mount();
    const el: HTMLElement = fixture.nativeElement;

    expect(fetchObjectUrl).toHaveBeenCalledTimes(1);
    expect(fetchObjectUrl).toHaveBeenCalledWith(
      'https://projects.test/projects/api/work/qits-5882/attachments/att-img/content',
    );

    const img = el.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toBe(
      'blob:https://projects.test/projects/api/work/qits-5882/attachments/att-img/content',
    );
    expect(img?.getAttribute('alt')).toBe('screenshot.png');

    // Non-image file is rendered as a download button with human-readable size, never as an img/iframe.
    expect(el.querySelectorAll('img').length).toBe(1);
    expect(el.querySelector('iframe')).toBeNull();
    expect(el.textContent).toContain('capture.html');
    expect(el.textContent).toContain('84.1 KiB');
    expect(el.textContent).toContain('large');

    const htmlButton = [...el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'capture.html',
    );
    expect(htmlButton).toBeDefined();
    htmlButton?.click();
    await settle();
    expect(download).toHaveBeenCalledWith(
      'https://projects.test/projects/api/work/qits-5882/attachments/att-html/content',
      'capture.html',
    );

    fixture.destroy();
    expect(revoked).toContain(
      'blob:https://projects.test/projects/api/work/qits-5882/attachments/att-img/content',
    );
  });

  it('rejects files over 10 MiB client-side without calling the backend', async () => {
    const fixture = await mount([]);
    const el: HTMLElement = fixture.nativeElement;
    const input = el.querySelector('input[type="file"]') as HTMLInputElement;

    const oversized = {
      name: 'huge.bin',
      size: MAX_ATTACHMENT_BYTES + 1,
      type: 'application/octet-stream',
    } as File;
    Object.defineProperty(input, 'files', { value: [oversized], configurable: true });
    input.dispatchEvent(new Event('change'));
    await settle();
    fixture.detectChanges();

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('10 MiB');
  });

  it('uploads a valid file as base64 and reloads the attachments list', async () => {
    const fixture = await mount([]);
    const el: HTMLElement = fixture.nativeElement;
    const input = el.querySelector('input[type="file"]') as HTMLInputElement;

    const file = new File(['<html><body>hi</body></html>'], 'capture.html', { type: 'text/html' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    const post = await vi.waitFor(() =>
      http.expectOne(
        (req) => req.method === 'POST' && req.url === '/projects/api/work/qits-5882/attachments',
      ),
    );
    expect(post.request.body).toEqual({
      filename: 'capture.html',
      mimeType: 'text/html',
      dataBase64: 'PGh0bWw+PGJvZHk+aGk8L2JvZHk+PC9odG1sPg==',
    });
    post.flush(HTML_ATTACHMENT, { status: 201, statusText: 'Created' });
    await settle();
    TestBed.tick();

    const reload = await vi.waitFor(() =>
      http.expectOne(
        (req) => req.method === 'GET' && req.url === '/projects/api/work/qits-5882/attachments',
      ),
    );
    reload.flush({ attachments: [HTML_ATTACHMENT] });
    await settle();
    fixture.detectChanges();

    expect(el.textContent).toContain('capture.html');
  });

  it('requires a second press to delete an attachment and reloads on success', async () => {
    const fixture = await mount([HTML_ATTACHMENT]);
    const el: HTMLElement = fixture.nativeElement;

    const buttonNamed = (label: string) =>
      [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);

    buttonNamed('Delete')?.click();
    fixture.detectChanges();
    expect(buttonNamed('Confirm delete?')).toBeDefined();

    buttonNamed('Confirm delete?')?.click();
    await settle();

    const del = http.expectOne(
      (req) =>
        req.method === 'DELETE' && req.url === '/projects/api/work/qits-5882/attachments/att-html',
    );
    del.flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    TestBed.tick();

    const reload = await vi.waitFor(() =>
      http.expectOne(
        (req) => req.method === 'GET' && req.url === '/projects/api/work/qits-5882/attachments',
      ),
    );
    reload.flush({ attachments: [] });
    await settle();
    fixture.detectChanges();

    expect(el.textContent).toContain('No attachments yet');
  });

  it('renders an agent uploader via <app-agent-name [lazy]="true"> with zero eager HTTP calls while keeping humans plain text (qits-6103)', async () => {
    const agentAttachment = {
      ...HTML_ATTACHMENT,
      id: 'att-agent',
      uploadedBy: '00000000-0000-4000-8000-0000000000a7',
      uploadedByName: 'worker-7',
    };
    const fixture = await mount([IMAGE_ATTACHMENT, agentAttachment]);
    const el: HTMLElement = fixture.nativeElement;
    const rows = [...el.querySelectorAll('li')];
    expect(rows[0].querySelector('app-agent-name button.app-agent-trigger')).toBeNull();
    expect(rows[0].textContent).toContain('Alice');
    expect(
      rows[1].querySelector('app-agent-name button.app-agent-trigger')?.textContent?.trim(),
    ).toBe('worker-7');
    http.expectNone('/workspaces/api/agents/00000000-0000-4000-8000-0000000000a7');
  });
});
