import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { goldenMaster } from '../../../../testing/golden-masters';
import { fakeRoomEvents, pastDebounce } from '../../../../testing/room-events';
import { RoomDesigns } from './room-designs';

/**
 * The room's Designs tab over qits-projects' recording "a ticket with a design": room 1 with one
 * design ("Export button", 88 B), its document, its rename to "Export button, primary" (version 0 →
 * 1), its delete and a new design ("Export dialog").
 */
const STATE = 'a ticket with a design';
const DESIGNS = '/projects/api/refinements/1/designs';
const DESIGN = `${DESIGNS}/00000000-0000-4000-8000-000000000001`;

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('RoomDesigns', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<RoomDesigns>;
  let events: ReturnType<typeof fakeRoomEvents>;

  beforeEach(async () => {
    events = fakeRoomEvents();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        events.provider,
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RoomDesigns);
    fixture.componentRef.setInput('roomId', 1);
    fixture.detectChanges();
    await settle();
    http.expectOne(DESIGNS).flush(goldenMaster(STATE, 'listRefinementDesigns'));
    await settle();
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  const element = () => fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    [...element().querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as
      HTMLButtonElement | undefined;
  /** A list read again after a write (the resource's reload runs on the next tick). */
  const reread = async () => {
    await settle();
    TestBed.tick();
    await settle();
    http.expectOne(DESIGNS).flush(goldenMaster(STATE, 'listRefinementDesigns'));
    await settle();
    fixture.detectChanges();
  };

  it('reads the designs again when the room’s designs change (DESIGNS), and only then', async () => {
    events.emit('DESIGNS', 2);
    events.emit('DRAFT', 1);
    await pastDebounce();
    http.expectNone(DESIGNS);
    events.emit('DESIGNS', 1);
    await pastDebounce();
    http.expectOne(DESIGNS).flush(goldenMaster(STATE, 'listRefinementDesigns'));
    await settle();
  });

  async function openDesign() {
    (element().querySelector('.design-tile') as HTMLButtonElement).click();
    fixture.detectChanges();
    await settle();
    http.expectOne(DESIGN).flush(goldenMaster(STATE, 'getRefinementDesign'));
    await settle();
    fixture.detectChanges();
  }

  it('lists the designs with their size', () => {
    expect(element().textContent).toContain('Export button');
    expect(element().textContent).toContain('88 B');
  });

  it('opens a design in a frame that runs no script', async () => {
    await openDesign();
    const frame = element().querySelector('iframe') as HTMLIFrameElement;
    expect(frame.getAttribute('sandbox')).toBe('allow-same-origin');
    expect(frame.getAttribute('srcdoc')).toContain('Export CSV');
  });

  it('renames the opened design from the version read', async () => {
    await openDesign();
    button('Rename')!.click();
    fixture.detectChanges();
    const field = element().querySelector('input[type="text"]') as HTMLInputElement;
    expect(field.value).toBe('Export button');
    field.value = 'Export button, primary';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    button('Save')!.click();
    await settle();
    const put = http.expectOne(DESIGN);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({
      title: 'Export button, primary',
      html: goldenMaster<{ html: string }>(STATE, 'getRefinementDesign').html,
      version: 0,
    });
    put.flush(goldenMaster(STATE, 'updateRefinementDesign'));
    await reread();
    TestBed.tick();
    await settle();
    http.expectOne(DESIGN).flush(goldenMaster(STATE, 'getRefinementDesign'));
    await settle();
  });

  it('deletes the opened design on the second press', async () => {
    await openDesign();
    button('Delete')!.click();
    fixture.detectChanges();
    http.expectNone(DESIGN);
    button('Confirm delete?')!.click();
    await settle();
    const drop = http.expectOne(DESIGN);
    expect(drop.request.method).toBe('DELETE');
    drop.flush(null, { status: 204, statusText: 'No Content' });
    await reread();
    expect(element().querySelector('iframe')).toBeNull();
  });

  it('adds a pasted HTML document as a design', async () => {
    const [title, html] = [...element().querySelectorAll('details input, details textarea')] as (
      HTMLInputElement | HTMLTextAreaElement
    )[];
    const added = goldenMaster<{ title: string }>(STATE, 'addRefinementDesign');
    title.value = added.title;
    title.dispatchEvent(new Event('input'));
    html.value = '<!doctype html><html><body><p>Export CSV</p></body></html>';
    html.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    button('Add design')!.click();
    await settle();
    const post = http.expectOne(DESIGNS);
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({
      title: 'Export dialog',
      html: '<!doctype html><html><body><p>Export CSV</p></body></html>',
    });
    post.flush(added, { status: 201, statusText: 'Created' });
    await reread();
    expect(title.value).toBe('');
  });

  it('says a refused rename in the service’s words', async () => {
    await openDesign();
    button('Rename')!.click();
    fixture.detectChanges();
    button('Save')!.click();
    await settle();
    http
      .expectOne(DESIGN)
      .flush({ message: 'The design changed meanwhile.' }, { status: 409, statusText: 'Conflict' });
    await settle();
    fixture.detectChanges();
    expect(element().textContent).toContain(
      'Could not rename the design — The design changed meanwhile.',
    );
  });
});
