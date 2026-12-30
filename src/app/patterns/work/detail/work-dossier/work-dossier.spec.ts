import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client as projectsClient } from '../../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../../api/projects/client/client.gen';
import { figuresOf } from '$core/work/work-detail';
import type { DossierPages } from '$core/work/work-detail.consumes';
import { resourceStub } from '../../../../../testing/resource-stub';
import { goldenMaster, projectsGoldenMasters } from '../../../../../testing/golden-masters';
import { provideTestPlatformOrigins } from '../../../../../testing/platform-origins';
import { WorkDossier } from './work-dossier';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** A ticket with two dossier pages (reproduction, affected-invoices), and every write recorded. */
const DETAIL = 'a bug ticket in detail';

describe('WorkDossier', () => {
  let http: HttpTestingController;
  const ref = projectsGoldenMasters.operation(DETAIL, 'listWorkDossier').params['qualifiedId'];
  const recorded = (): DossierPages => goldenMaster(DETAIL, 'listWorkDossier');

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideTestPlatformOrigins(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function render(editFor: string | null = ref) {
    const pages = resourceStub<DossierPages>(recorded());
    const fixture = TestBed.createComponent(WorkDossier);
    fixture.componentRef.setInput('pages', pages);
    fixture.componentRef.setInput('editFor', editFor ?? undefined);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const buttons = (label: string) =>
      [...element.querySelectorAll('button')].filter((b) => b.textContent?.trim() === label);
    const press = (label: string, at = 0) => {
      buttons(label)[at].click();
      fixture.detectChanges();
    };
    const type = (label: string, text: string) => {
      const box = element.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
      box.value = text;
      box.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    return { fixture, element, pages, buttons, press, type };
  }

  it('says there are no pages only once they are read (qits-5076)', () => {
    const shown = (pages: DossierPages | Error | undefined) => {
      const fixture = TestBed.createComponent(WorkDossier);
      fixture.componentRef.setInput('pages', resourceStub<DossierPages>(pages));
      fixture.detectChanges();
      const text = (fixture.nativeElement as HTMLElement).querySelector('p.text-fg-muted');
      expect(text?.textContent?.trim()).toBe('No pages yet');
      return !text?.matches('.invisible, .hidden');
    };
    expect(shown(undefined)).toBe(false);
    expect(shown(new Error('refused'))).toBe(false);
    expect(shown({ pages: [] })).toBe(true);
    expect(shown(recorded())).toBe(false);
  });

  it('offers no editing for a read-only dossier', () => {
    const { buttons, element } = render(null);
    expect(buttons('Edit')).toHaveLength(0);
    expect(element.querySelector('[aria-label="New page title"]')).toBeNull();
  });

  it('adds a page, then reads the pages again', async () => {
    const { pages, press, type, buttons } = render();
    expect(buttons('Add page')[0].disabled).toBe(true);
    type('New page title', 'Rollback plan');
    type('New page body', 'Revert billing-service to the previous version; no data moves.');
    press('Add page');
    await settle();
    const call = http.expectOne(`/projects/api/work/${ref}/dossier`);
    expect(call.request.method).toBe('POST');
    expect(call.request.body).toEqual({
      title: 'Rollback plan',
      body: 'Revert billing-service to the previous version; no data moves.',
    });
    call.flush(goldenMaster(DETAIL, 'createWorkDossierPage'));
    await settle();
    expect(pages.reloads()).toBe(1);
  });

  it('saves an edited page’s body against the version read', async () => {
    const { fixture, pages, press, type } = render();
    press('Edit');
    const body = '1. Create an invoice with three lines.\n2. Read its total.';
    type('Page body', body);
    press('Save');
    await settle();
    const call = http.expectOne(`/projects/api/work/${ref}/dossier/reproduction`);
    expect(call.request.method).toBe('PUT');
    expect(call.request.body).toEqual({ body, version: 0 });
    call.flush(goldenMaster(DETAIL, 'putWorkDossierPage'));
    await settle();
    fixture.detectChanges();
    expect(pages.reloads()).toBe(1);
  });

  it('says a page changed meanwhile, and keeps the typed text', async () => {
    const { fixture, element, press, type } = render();
    press('Edit');
    type('Page body', 'Mine.');
    press('Save');
    await settle();
    http
      .expectOne((r) => r.method === 'PUT')
      .flush({ message: 'stale version' }, { status: 409, statusText: 'Conflict' });
    await settle();
    fixture.detectChanges();
    expect(element.querySelector('[role=alert]')?.textContent).toContain(
      'Could not save the page — stale version',
    );
    expect(element.querySelector<HTMLTextAreaElement>('[aria-label="Page body"]')?.value).toBe(
      'Mine.',
    );
  });

  it('moves a page up, and holds Up back on the first', async () => {
    const { pages, press, buttons } = render();
    expect(buttons('Up')[0].disabled).toBe(true);
    expect(buttons('Down').at(-1)?.disabled).toBe(true);
    press('Up', 1);
    await settle();
    const call = http.expectOne(`/projects/api/work/${ref}/dossier/affected-invoices/move`);
    expect(call.request.body).toEqual({ position: 0 });
    call.flush(goldenMaster(DETAIL, 'moveWorkDossierPage'));
    await settle();
    expect(pages.reloads()).toBe(1);
  });

  it('deletes a page after a second press', async () => {
    const { pages, press } = render();
    press('Delete', 1);
    http.expectNone(() => true);
    press('Confirm delete?');
    await settle();
    const call = http.expectOne(`/projects/api/work/${ref}/dossier/affected-invoices`);
    expect(call.request.method).toBe('DELETE');
    call.flush(goldenMaster(DETAIL, 'deleteWorkDossierPage'));
    await settle();
    expect(pages.reloads()).toBe(1);
  });

  // All three addresses are spelled out, and any may be the one qits-projects lists: stored pages
  // keep older spellings after the recorded answers move to `/attachments/{id}/content`.
  describe.each([
    ['the old address', (id: string) => `/epics/e-1/dossier-assets/${id}/content`],
    [
      'the dossier-assets address',
      (id: string) =>
        `https://projects.example.org/projects/api/work/qits-100/dossier-assets/${id}/content`,
    ],
    [
      'the attachments address',
      (id: string) =>
        `https://projects.example.org/projects/api/work/qits-100/attachments/${id}/content`,
    ],
  ])('a figure listed by %s (qits-5256, qits-5883)', (_listed, listedUrl) => {
    const ID = '3f0c1a52-7d0e-4b8e-9a53-0c1d2e3f4a5b';
    const SERVED = `https://projects.test/projects/api/work/qits-100/attachments/${ID}/content`;

    /** The `src` of the image a page names by `address`; the page is a recorded one's, its body ours. */
    async function srcOf(address: string) {
      const assets = [{ id: ID, url: listedUrl(ID), label: 'Data flow' }];
      const [first] = recorded().pages ?? [];
      const pages: DossierPages = { pages: [{ ...first, body: `![Data flow](${address})` }] };
      const fixture = TestBed.createComponent(WorkDossier);
      fixture.componentRef.setInput('pages', resourceStub<DossierPages>(pages));
      fixture.componentRef.setInput(
        'figures',
        figuresOf('https://projects.test', 'qits-100', assets),
      );
      fixture.detectChanges();
      const image = () => (fixture.nativeElement as HTMLElement).querySelector('img');
      // The Markdown parser loads on first use.
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(image()).not.toBeNull();
      });
      return image()?.getAttribute('src');
    }

    it.each([
      `/epics/e-1/dossier-assets/${ID}/content`,
      `/projects/api/work/qits-100/dossier-assets/${ID}/content`,
      `https://projects.example.org/projects/api/work/qits-100/dossier-assets/${ID}/content`,
      `/projects/api/work/qits-100/attachments/${ID}/content`,
      `https://projects.example.org/projects/api/work/qits-100/attachments/${ID}/content`,
      `https://elsewhere.example/projects/api/work/qits-100/dossier-assets/${ID}/content`,
      `https://elsewhere.example/projects/api/work/qits-100/attachments/${ID}/content`,
    ])('shows it for a page naming %s', async (address) => {
      expect(await srcOf(address)).toBe(SERVED);
    });

    it.each([
      '/epics/e-1/dossier-assets/unknown/content',
      '/projects/api/work/qits-100/dossier-assets/unknown/content',
      'https://projects.example.org/projects/api/work/qits-100/dossier-assets/unknown/content',
      '/projects/api/work/qits-100/attachments/unknown/content',
      'https://projects.example.org/projects/api/work/qits-100/attachments/unknown/content',
      'https://elsewhere.example/flow.png',
    ])('leaves %s as written', async (address) => {
      expect(await srcOf(address)).toBe(address);
    });
  });
});
