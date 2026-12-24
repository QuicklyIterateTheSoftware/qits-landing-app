import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { releaseGoldenMasters } from '../../../../testing/golden-masters';
import { ReleaseRelocate, relocationSentence } from './release-relocate';

/** The request that waits for release memory on a full node (qits-3964). */
const WAITING = 'a mirrored release request waiting for release memory';
const request = { qualifiedId: 'qits-rr-1', projectSlug: 'qits', state: 'READY' };
const RELOCATE = '/release/api/repositories/-/release-requests/qits-rr-1/relocate?project=qits';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('ReleaseRelocate', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function render(state = 'READY') {
    const fixture = TestBed.createComponent(ReleaseRelocate);
    fixture.componentRef.setInput('request', { ...request, state });
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const press = async () => {
      element.querySelector('button')!.click();
      await settle();
      fixture.detectChanges();
    };
    return { fixture, element, press };
  }

  it('moves the request to the node named, waiting for the running step, after a second press', async () => {
    const { element, press, fixture } = render();
    await press();
    expect(element.querySelector('button')?.textContent).toContain('Confirm move?');
    const node = element.querySelector<HTMLInputElement>('input[type="text"]')!;
    node.value = ' laptop ';
    node.dispatchEvent(new Event('input'));
    const wait = element.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    wait.checked = true;
    wait.dispatchEvent(new Event('change'));
    await press();
    const call = http.expectOne(RELOCATE);
    expect(call.request.body).toEqual({ target: 'laptop', force: true });
    const moved = releaseGoldenMasters.body<{ from: string }>(WAITING, 'relocateReleaseRequest');
    call.flush(moved, {
      status: 202,
      statusText: 'Accepted',
    });
    await settle();
    fixture.detectChanges();
    expect(element.querySelector('[data-relocation]')?.textContent).toContain(
      `Moves from ${moved.from} to laptop now.`,
    );
    expect(element.querySelector('[role="alert"]')).toBeNull();
  });

  it('sends no target when none is typed, for the node with the most room', async () => {
    const { press } = render();
    await press();
    await press();
    const call = http.expectOne(RELOCATE);
    expect(call.request.body).toEqual({});
    call.flush(releaseGoldenMasters.body(WAITING, 'relocateReleaseRequest'), {
      status: 202,
      statusText: 'Accepted',
    });
    await settle();
  });

  it('says why a move was refused', async () => {
    const { element, press, fixture } = render();
    await press();
    await press();
    http
      .expectOne(RELOCATE)
      .flush(
        { message: 'build/test runs; ask with force' },
        { status: 409, statusText: 'Conflict' },
      );
    await settle();
    fixture.detectChanges();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain(
      '409 build/test runs; ask with force',
    );
  });

  it('is not drawn for a request that can no longer change', () => {
    const { fixture } = render('FINALIZED');
    expect((fixture.nativeElement as HTMLElement).classList).toContain('hidden');
  });

  it('says a move that waits for the running step', () => {
    expect(relocationSentence({ from: 'a', to: 'b', waitsForStep: true, detail: ' Soon. ' })).toBe(
      'Moves from a to b once the running step ended. Soon.',
    );
  });
});
