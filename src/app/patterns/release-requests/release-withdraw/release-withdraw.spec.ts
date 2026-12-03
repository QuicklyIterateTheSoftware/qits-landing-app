import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { goldenMaster } from '../../../../testing/golden-masters';
import type { RepositoryReleaseRequest } from '$core/release-requests/repository-release-requests.consumes';
import { ProjectReleaseRequests } from '$core/projects/project-release-requests';
import { ReleaseWithdraw } from './release-withdraw';

/** contract-service's open requests, as its Release requests page lists them: rr-2 and rr-1. */
const OPEN = 'a frozen release request with a queued next request';
const listed: RepositoryReleaseRequest = goldenMaster(OPEN, 'listRepositoryReleaseRequests')
  .requests[0];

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
        provideHeyApiClient(projectsClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function render(repoId?: string) {
    const fixture = TestBed.createComponent(ReleaseWithdraw);
    fixture.componentRef.setInput('request', listed);
    fixture.componentRef.setInput('repoId', repoId);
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

  it('withdraws a listed request under the repository it is given, after a second press', async () => {
    const { element, withdrawn, press, fixture } = render('repo-1');
    await press();
    expect(element.querySelector('button')?.textContent).toContain('Confirm withdraw?');
    const reason = element.querySelector<HTMLInputElement>('input')!;
    reason.value = ' Moves to next quarter. ';
    reason.dispatchEvent(new Event('input'));
    await press();
    const call = http.expectOne(
      `/projects/api/repositories/repo-1/release-requests/${listed.id}/withdraw`,
    );
    expect(call.request.body).toEqual({ reason: 'Moves to next quarter.' });
    // The recorded withdrawal of another request: what the list does with it is read the rows again.
    call.flush(goldenMaster('a release request awaiting approval', 'withdrawReleaseRequest'));
    await settle();
    fixture.detectChanges();
    expect(element.querySelector('[role="alert"]')?.textContent ?? '').toBe('');
    expect(withdrawn).toHaveBeenCalledTimes(1);
  });

  it('says why a withdrawal was refused', async () => {
    const { element, withdrawn, press, fixture } = render('repo-1');
    await press();
    await press();
    http
      .expectOne(`/projects/api/repositories/repo-1/release-requests/${listed.id}/withdraw`)
      .flush({ message: 'released already' }, { status: 409, statusText: 'Conflict' });
    await settle();
    fixture.detectChanges();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('409 released already');
    expect(withdrawn).not.toHaveBeenCalled();
  });
});
