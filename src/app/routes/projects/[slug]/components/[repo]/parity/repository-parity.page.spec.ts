import { Component } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as projectsClient } from '../../../../../../api/projects/client.gen';
import { client as releaseClient } from '../../../../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../../../../api/projects/client/client.gen';
import { goldenMaster, releaseGoldenMasters } from '../../../../../../../testing/golden-masters';
import { DomainEvents } from '$core/events/domain-events';
import { IGNORE_FORBIDDEN } from '$core/release/parity';
import { RepositoryParityPage } from './repository-parity.page';

/**
 * A repository's Feature parity page (qits-3721), answered with qits-release-service's "a project
 * whose mirrored apps released parity reports": contract-suite-app (2 unmatched, 1 ignored;
 * `getMemoryReport` with an add ticket, qits-900) and contract-suite-cli (1 unmatched, 1 ignored).
 * The actions are answered with the recordings of the same state (Add 201, qits-901; Ignore 201,
 * csc-rr-2), "a parity entry its lacking app already ignores" (Ignore 409) and a 403 with no body
 * ("a parity entry an agent asks to ignore").
 */
const REPORTS = 'a project whose mirrored apps released parity reports';
const IGNORED = 'a parity entry its lacking app already ignores';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

@Component({ template: 'stub' })
class Stub {}

describe('RepositoryParityPage', () => {
  let http: HttpTestingController;
  const list = goldenMaster('a project exists', 'listProjects');
  const project = list.entries[0].project;
  const parityUrl = `/release/api/projects/${project.slug}/parity`;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'projects/:slug/components/:repo/parity', component: RepositoryParityPage },
          { path: 'work/detail/:id', component: Stub },
          { path: 'releases/requests/:requestId', component: Stub },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(releaseClient),
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
        // No event moves what these tests show.
        { provide: DomainEvents, useValue: { on: () => NEVER } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** Lets the requests go out and the page draw. */
  async function answered(harness: RouterTestingHarness) {
    for (let i = 0; i < 3; i++) {
      await settle();
      TestBed.tick();
      harness.fixture.detectChanges();
    }
  }

  /** The page of `name`, its parity answered with the recording (or `status`, no body). */
  async function open(name = 'contract-suite-app', status = 200) {
    const harness = await RouterTestingHarness.create();
    const navigated = harness.navigateByUrl(`/projects/${project.slug}/components/${name}/parity`);
    await settle();
    http.expectOne('/projects/api/projects').flush(list);
    await navigated;
    await answered(harness);
    const read = http.expectOne(parityUrl);
    if (status === 200) read.flush(releaseGoldenMasters.body(REPORTS, 'getProjectParity'));
    else read.flush(null, { status, statusText: 'Error' });
    await answered(harness);
    const element = harness.routeNativeElement as HTMLElement;
    const entry = (operationId: string) =>
      [...element.querySelectorAll<HTMLElement>('[data-parity-entry]')].find((li) =>
        li.textContent?.includes(operationId),
      )!;
    const button = (li: HTMLElement, action: string) =>
      li.querySelector<HTMLButtonElement>(`[data-action="${action}"]`);
    return { harness, element, entry, button };
  }

  it('lists the repository’s entries, unmatched first, with who added each', async () => {
    const { element } = await open();
    const summary = element.querySelector('[data-parity-summary]')?.textContent ?? '';
    expect(summary.replace(/\s+/g, ' ')).toContain(
      'contract-suite-app at 2026.1209.104500 against contract-suite-cli at release 2026.1208.170000: 2 unmatched, 1 ignored',
    );
    const rows = [...element.querySelectorAll<HTMLElement>('[data-parity-entry]')];
    expect(rows.map((row) => row.dataset['status'])).toEqual(['unmatched', 'unmatched', 'ignored']);
    const ignored = rows[2];
    expect(ignored.textContent).toContain(
      'the qits CLI has no command for the daemon versions yet',
    );
    // Ignored entries stay listed, without actions.
    expect(ignored.querySelector('[data-parity-actions]')).toBeNull();
    rows[0].querySelector<HTMLButtonElement>('qits-work-ref button.qits-work-ref')!.click();
    TestBed.tick();
    const ticket = rows[0].querySelector<HTMLAnchorElement>('a[href*="/work/detail/"]');
    expect(ticket?.getAttribute('href')).toBe(`/work/detail/qits-3830`);
  });

  it('shows the add ticket filed already in place of Add', async () => {
    const { entry, button } = await open();
    const memory = entry('getMemoryReport');
    expect(button(memory, 'add')).toBeNull();
    expect(memory.querySelector('[data-filed="add"]')?.textContent).toContain('qits-900');
    expect(button(entry('listReleaseRequestThreads'), 'add')).not.toBeNull();
  });

  it('says so for a repository the view holds no report of', async () => {
    const { element } = await open('contract-service');
    expect(element.querySelector('[data-no-parity]')?.textContent).toContain(
      'There is no parity report for contract-service',
    );
  });

  it('says a failed read, with Retry', async () => {
    const { element } = await open('contract-suite-app', 500);
    expect(element.querySelector('ui-load-failure')?.classList).not.toContain('hidden');
  });

  it('Add files a ticket and shows it', async () => {
    const { harness, entry, button } = await open('contract-suite-cli');
    button(entry('getWorkDossierPage'), 'add')!.click();
    await settle();
    const write = http.expectOne(`${parityUrl}/tickets`);
    expect(write.request.method).toBe('POST');
    expect(write.request.body).toEqual(
      releaseGoldenMasters.operation(REPORTS, 'fileParityTicket').body,
    );
    write.flush(releaseGoldenMasters.body(REPORTS, 'fileParityTicket'), {
      status: 201,
      statusText: 'Created',
    });
    await answered(harness);
    const filed = entry('getWorkDossierPage').querySelector('[data-filed="add"]');
    expect(filed?.textContent).toContain('qits-901');
  });

  it('Ignore asks for a reason, then names the request shipping the exclusion', async () => {
    const { harness, entry, button, element } = await open();
    button(entry('getMemoryReport'), 'ignore')!.click();
    harness.fixture.detectChanges();
    const input = entry('getMemoryReport').querySelector<HTMLInputElement>('input')!;
    const recorded = releaseGoldenMasters.operation(REPORTS, 'ignoreParityEntry').body as {
      reason: string;
    };
    input.value = recorded.reason;
    input.dispatchEvent(new Event('input'));
    harness.fixture.detectChanges();
    button(entry('getMemoryReport'), 'confirm-ignore')!.click();
    await settle();
    const write = http.expectOne(`${parityUrl}/ignores`);
    expect(write.request.body).toEqual(recorded);
    write.flush(releaseGoldenMasters.body(REPORTS, 'ignoreParityEntry'), {
      status: 201,
      statusText: 'Created',
    });
    await answered(harness);
    const filed = entry('getMemoryReport').querySelector('[data-filed="ignore"]');
    expect(filed?.textContent).toContain('csc-rr-2');
    expect(element.querySelector('[data-parity-note]')?.textContent).toContain(
      'maintenance/automations/parity-ignore/',
    );
  });

  it('a refused Ignore (403) says admins only and takes Ignore off every row', async () => {
    const { harness, entry, button, element } = await open();
    button(entry('getMemoryReport'), 'ignore')!.click();
    harness.fixture.detectChanges();
    const input = entry('getMemoryReport').querySelector<HTMLInputElement>('input')!;
    input.value = 'not needed';
    input.dispatchEvent(new Event('input'));
    harness.fixture.detectChanges();
    button(entry('getMemoryReport'), 'confirm-ignore')!.click();
    await settle();
    http.expectOne(`${parityUrl}/ignores`).flush(null, { status: 403, statusText: 'Forbidden' });
    await answered(harness);
    expect(element.querySelector('[data-parity-note]')?.textContent?.trim()).toBe(IGNORE_FORBIDDEN);
    expect(element.querySelector('[data-action="ignore"]')).toBeNull();
  });

  it('a 409 says the service’s message', async () => {
    const { harness, entry, button, element } = await open();
    button(entry('listReleaseRequestThreads'), 'ignore')!.click();
    harness.fixture.detectChanges();
    const input = entry('listReleaseRequestThreads').querySelector<HTMLInputElement>('input')!;
    input.value = 'not needed';
    input.dispatchEvent(new Event('input'));
    harness.fixture.detectChanges();
    button(entry('listReleaseRequestThreads'), 'confirm-ignore')!.click();
    await settle();
    // The recorded refusal's body, on this entry: the page shows the message as it is.
    http
      .expectOne(`${parityUrl}/ignores`)
      .flush(releaseGoldenMasters.body(IGNORED, 'ignoreParityEntry'), {
        status: 409,
        statusText: 'Conflict',
      });
    await answered(harness);
    expect(element.querySelector('[data-parity-note]')?.textContent).toContain('already excludes');
  });
});
