import { releaseUrl } from '../../../../testing/release-url';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { releaseGoldenMasters } from '../../../../testing/golden-masters';
import { answerWithGaps, recordedRequest } from '../../../../testing/release-request';
import { OPEN_RELEASE_REQUEST } from '$core/release-requests/open-release-request';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import { ReleaseDeployHold } from './release-deploy-hold';

/** The recorded switch: a-person held the deploy of the FOLDED request, saying why. */
const switched = () =>
  releaseGoldenMasters.body<{ request: ReleaseRequest }>(
    'a folded release request with two branches',
    'setReleaseRequestDeployHold',
  );

/** A pending request nobody held yet. */
const pending = recordedRequest('a release request named by its readable ids');
/** The same request once its deploy is held. */
const held = switched().request;
/** The held request let go, which qits-release does not record. */
const released = { request: { ...held, deployHold: false, deployHoldReason: null } };

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('ReleaseDeployHold', () => {
  let http: HttpTestingController;
  let open: { put: ReturnType<typeof vi.fn>; reload: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    open = { put: vi.fn(), reload: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: OPEN_RELEASE_REQUEST, useValue: open },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function render(request: ReleaseRequest) {
    const fixture = TestBed.createComponent(ReleaseDeployHold);
    fixture.componentRef.setInput('request', request);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const box = element.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    const reason = element.querySelector<HTMLInputElement>('input[type="text"]');
    return { fixture, element, box, reason };
  }

  const holdUrl = (request: ReleaseRequest) => releaseUrl(request, '/deploy-hold');

  it('offers the switch, off, with a reason box, on a pending request', () => {
    const { box, reason } = render(pending);
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(false);
    expect(reason).not.toBeNull();
  });

  it.each(['QUEUED', 'SOURCE_MISSING'] as const)(
    'offers the switch on a %s request too',
    (state) => {
      const { box, reason } = render({ ...pending, state });
      expect(box.disabled).toBe(false);
      expect(reason).not.toBeNull();
    },
  );

  it('says who held the deploy, when and why', () => {
    const { box, element } = render(held);
    expect(box.checked).toBe(true);
    expect(element.querySelector('[data-deploy-hold-byline]')?.textContent).toContain(
      'switched on by a-person',
    );
    expect(element.querySelector('[data-deploy-hold-byline]')?.textContent).toContain(
      'Hold it for the maintenance window.',
    );
  });

  it('holds the deploy with the typed reason and shows the answered request', async () => {
    const { box, reason, fixture } = render(pending);
    reason!.value = '  Waiting for a person to try the export first. ';
    reason!.dispatchEvent(new Event('input'));
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await settle();
    const call = http.expectOne(holdUrl(pending));
    expect(call.request.method).toBe('PUT');
    expect(call.request.body).toEqual({
      hold: true,
      reason: 'Waiting for a person to try the export first.',
    });
    call.flush(switched());
    await settle();
    fixture.detectChanges();
    expect(open.put).toHaveBeenCalledWith(expect.objectContaining({ deployHold: true }));
  });

  it('lets a held deploy go without a reason', async () => {
    const { box } = render(held);
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    await settle();
    const call = http.expectOne(holdUrl(held));
    expect(call.request.body).toEqual({ hold: false });
    call.flush(released);
    await settle();
    expect(open.put).toHaveBeenCalledWith(expect.objectContaining({ deployHold: false }));
  });

  it('says why a switch was refused and puts the box back', async () => {
    const { box, element, fixture } = render(pending);
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await settle();
    http
      .expectOne(holdUrl(pending))
      .flush({ message: 'released already' }, { status: 409, statusText: 'Conflict' });
    await settle();
    fixture.detectChanges();
    expect(box.checked).toBe(false);
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('409 released already');
    expect(open.put).not.toHaveBeenCalled();
  });

  it('shows the switch disabled once the request released', () => {
    const { box, reason } = render(
      recordedRequest('a released request whose deploy is held for a ticket'),
    );
    expect(box.disabled).toBe(true);
    expect(reason).toBeNull();
  });

  it('shows nothing for an answer without a hold', () => {
    // Derived from the pending recording: an older service, which answers no `deployHold`.
    const older = answerWithGaps(pending, { deployHold: undefined });
    const { element } = render(older);
    expect(element.classList.contains('hidden')).toBe(true);
    expect(element.querySelector('[data-deploy-hold-byline]')).toBeNull();
  });

  it('writes the byline of a hold switched off', () => {
    const { element } = render({ ...released.request, deployHoldAt: null });
    expect(
      element.querySelector('[data-deploy-hold-byline]')?.textContent?.replace(/\s+/g, ' ').trim(),
    ).toBe('switched off by a-person');
  });
});
