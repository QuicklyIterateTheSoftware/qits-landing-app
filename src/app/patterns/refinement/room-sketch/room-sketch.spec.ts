import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, PLATFORM_ID } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { qitsResource } from '@qits/angular';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { REFINEMENT_ATTACHMENTS } from '$core/refinement/refinement.operations';
import { goldenMaster } from '../../../../testing/golden-masters';
import { RoomSketch } from './room-sketch';

/**
 * The room's Sketch tab over qits-projects' recording "an epic with a sketch to inline": room 1
 * holding one sketch ("Export data flow"), saved again in place and deleted. jsdom draws nothing
 * (no canvas), so a saved drawing's bytes are what its canvas gives there; the requests are what
 * the spec checks.
 */
const STATE = 'an epic with a sketch to inline';
const IMAGES = '/projects/api/refinements/1/prompt-attachments';
const SKETCH = `${IMAGES}/00000000-0000-4000-8000-000000000003`;

@Component({
  imports: [RoomSketch],
  template: `<app-room-sketch [roomId]="1" [images]="images" />`,
})
class Host {
  readonly images = qitsResource(REFINEMENT_ATTACHMENTS, () => ({ path: { id: '1' } }));
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('RoomSketch', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<Host>;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
      ],
    });
    // jsdom has no canvas: a 2D context is null, and a drawing's data URL is a stand-in PNG.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,AAAA',
    );
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await settle();
    http.expectOne(IMAGES).flush(goldenMaster(STATE, 'listRefinementPromptAttachments'));
    await settle();
    fixture.detectChanges();
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    [...element().querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as
      HTMLButtonElement | undefined;
  const reread = async () => {
    await settle();
    TestBed.tick();
    await settle();
    http.expectOne(IMAGES).flush(goldenMaster(STATE, 'listRefinementPromptAttachments'));
    await settle();
    fixture.detectChanges();
  };

  it('lists the room’s sketches', () => {
    expect(element().textContent).toContain('Export data flow');
    expect(element().querySelectorAll('.open-sketch')).toHaveLength(1);
  });

  it('saves the drawing as a new sketch', async () => {
    button('Save as new')!.click();
    await settle();
    const add = http.expectOne(IMAGES);
    expect(add.request.method).toBe('POST');
    expect(add.request.body).toEqual({
      label: 'Sketch',
      source: 'SKETCH',
      mimeType: 'image/png',
      dataBase64: 'AAAA',
    });
    add.flush(null, { status: 201, statusText: 'Created' });
    await reread();
  });

  it('saves an opened sketch again in place', async () => {
    button('Open')!.click();
    fixture.detectChanges();
    button('Save')!.click();
    await settle();
    const put = http.expectOne(SKETCH);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toMatchObject({ label: 'Export data flow', source: 'SKETCH' });
    put.flush(goldenMaster(STATE, 'replaceRefinementPromptAttachment'));
    await reread();
  });

  it('deletes a sketch', async () => {
    button('Delete')!.click();
    await settle();
    const drop = http.expectOne(SKETCH);
    expect(drop.request.method).toBe('DELETE');
    drop.flush(null, { status: 204, statusText: 'No Content' });
    await reread();
  });
});
