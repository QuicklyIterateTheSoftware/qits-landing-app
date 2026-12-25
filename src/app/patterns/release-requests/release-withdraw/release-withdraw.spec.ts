import { releaseUrl } from '../../../../testing/release-url';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { releaseGoldenMasters } from '../../../../testing/golden-masters';
import { queuedRequest } from '../../../../testing/release-request';
import type { RepositoryReleaseRequest } from '$core/release-requests/repository-release-requests.consumes';
import { ProjectReleaseRequests } from '$core/projects/project-release-requests';
import { ReleaseWithdraw } from './release-withdraw';

/** An open request, as its repository's Release requests page lists it: csa-rr-2. */
const listed: RepositoryReleaseRequest = queuedRequest();

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('ReleaseWithdraw', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        // The shell's read of the project's requests, which a withdrawal reads again.
        { provide: ProjectReleaseRequests, useValue: { resource: { reload: vi.fn() } } },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function render(request = listed) {
    const fixture = TestBed.createComponent(ReleaseWithdraw);
    fixture.componentRef.setInput('request', request);
    const withdrawn = vi.fn();
    fixture.componentInstance.withdrawn.subscribe(withdrawn);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const press = async () => {
      element.querySelector('button')!.click();
      await settle();
      fixture.detectChanges();
    };
    return { fixture, element, withdrawn, press };
  }

  it('withdraws a listed request by its qualified id and project, after a second press', async () => {
    const { element, withdrawn, press, fixture } = render();
    await press();
    expect(element.querySelector('button')?.textContent).toContain('Confirm withdraw?');
    const reason = element.querySelector<HTMLInputElement>('input')!;
    reason.value = ' Moves to next quarter. ';
    reason.dispatchEvent(new Event('input'));
    await press();
    const call = http.expectOne(releaseUrl(listed, '/withdraw'));
    expect(call.request.body).toEqual({ reason: 'Moves to next quarter.' });
    // The recorded withdrawal of another request: what the list does with it is read the rows again.
    call.flush(
      releaseGoldenMasters.body(
        'a folded release request with two branches',
        'withdrawReleaseRequest',
      ),
    );
    await settle();
    fixture.detectChanges();
    expect(element.querySelector('[role="alert"]')?.textContent ?? '').toBe('');
    expect(withdrawn).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['QUEUED', true],
    ['SOURCE_MISSING', true],
    ['RELEASED', false],
  ] as const)('is offered on a %s request: %s', (state, offered) => {
    const { element } = render({ ...listed, state });
    expect(element.classList.contains('hidden')).toBe(!offered);
  });

  it('says why a withdrawal was refused', async () => {
    const { element, withdrawn, press, fixture } = render();
    await press();
    await press();
    http
      .expectOne(releaseUrl(listed, '/withdraw'))
      .flush({ message: 'released already' }, { status: 409, statusText: 'Conflict' });
    await settle();
    fixture.detectChanges();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('409 released already');
    expect(withdrawn).not.toHaveBeenCalled();
  });
});
