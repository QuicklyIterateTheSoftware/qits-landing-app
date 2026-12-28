import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { EMPTY } from 'rxjs';
import { client as projectsClient } from '../../../../api/projects/client.gen';
import { client as githostClient } from '../../../../api/githost/client.gen';
import { provideHeyApiClient } from '../../../../api/projects/client/client.gen';
import { githostGoldenMaster, goldenMaster } from '../../../../../testing/golden-masters';
import { ProjectSetupPage, scheduledSentence } from './project-setup.page';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** The wrapper of this state names every repository but `contract-old-service`. */
const RECORDED = 'a project with a wrapper repository, asked for by its slug';

/** The recording as it is: `contract-old-service` is the one repository the wrapper does not name. */
const withUndeclaredRepository = () =>
  githostGoldenMaster(RECORDED, 'listProjectRepositoryRecords');

/**
 * The same answer with every repository named: no recording holds a project whose wrapper names
 * all of them, so this one is derived from {@link RECORDED}'s, `declared` set on every row.
 */
function allDeclared() {
  const recorded = githostGoldenMaster(RECORDED, 'listProjectRepositoryRecords');
  return {
    ...recorded,
    entries: recorded.entries.map((entry: object) => ({ ...entry, declared: true })),
  };
}

describe('ProjectSetupPage', () => {
  let http: HttpTestingController;
  const list = goldenMaster('a project exists', 'listProjects');
  const project = list.entries[0].project;
  const repositoriesUrl = `/githost/api/projects/${project.slug}/repositories`;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'projects/:slug/setup', component: ProjectSetupPage }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(githostClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => EMPTY } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** The page of the recorded project, its project read; the repositories' read left open. */
  async function render() {
    const harness = await RouterTestingHarness.create();
    const navigated = harness.navigateByUrl(`/projects/${project.slug}/setup`);
    await settle();
    http.expectOne('/projects/api/projects').flush(list);
    await navigated;
    const refresh = async () => {
      harness.fixture.detectChanges();
      await settle();
      TestBed.tick();
      await settle();
      harness.fixture.detectChanges();
    };
    await refresh();
    http
      .expectOne(`/projects/api/projects/${project.slug}`)
      .flush(goldenMaster('a project exists', 'getProject'));
    await refresh();
    http
      .expectOne(`/githost/api/projects/${project.slug}/backup-address`)
      .flush(
        githostGoldenMaster('a project whose wrapper can get a copy', 'getProjectBackupAddress'),
      );
    await refresh();
    const element = harness.routeNativeElement as HTMLElement;
    const button = (label: string) =>
      Array.from(element.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === label,
      ) as HTMLButtonElement | undefined;
    return { element, refresh, button };
  }

  it('says when the wrapper names every repository', async () => {
    const { element, refresh } = await render();
    http.expectOne(repositoriesUrl).flush(allDeclared());
    await refresh();
    const undeclared = element.querySelector('ul[aria-labelledby="setup-undeclared"]')!;
    expect(undeclared.querySelectorAll('li')).toHaveLength(0);
    expect(element.querySelector('[data-all-declared]')?.classList.contains('hidden')).toBe(false);
  });

  it('deletes a repository the wrapper does not name after a second press, then reads again', async () => {
    const { element, refresh, button } = await render();
    http.expectOne(repositoriesUrl).flush(withUndeclaredRepository());
    await refresh();
    const rows = element.querySelectorAll('ul[aria-labelledby="setup-undeclared"] li');
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain('contract-old-service');
    expect(element.querySelector('[data-all-declared]')?.classList.contains('hidden')).toBe(true);

    button('Delete')!.click();
    await refresh();
    // The first press only warns: the git host's bare repository goes too.
    expect(element.querySelector('[data-delete-warning]')?.textContent).toContain(
      'with its bare repository on the git host',
    );
    http.expectNone((r) => r.method === 'DELETE');

    button('Confirm delete?')!.click();
    await refresh();
    // By the project's slug and the repository's name (qits-4946).
    const call = http.expectOne(
      `/githost/api/repositories/contract-old-service?project=${project.slug}`,
    );
    expect(call.request.method).toBe('DELETE');
    call.flush(githostGoldenMaster(RECORDED, 'deleteProjectRepository'));
    await refresh();
    http.expectOne(repositoriesUrl).flush(allDeclared());
    await refresh();
    expect(element.querySelectorAll('ul[aria-labelledby="setup-undeclared"] li')).toHaveLength(0);
  });

  it('says why a delete was refused, on the row', async () => {
    const { element, refresh, button } = await render();
    http.expectOne(repositoriesUrl).flush(withUndeclaredRepository());
    await refresh();
    button('Delete')!.click();
    await refresh();
    button('Confirm delete?')!.click();
    await refresh();
    http
      .expectOne((r) => r.method === 'DELETE')
      .flush(
        { error: 'still-declared', detail: 'the git host refused' },
        { status: 409, statusText: 'Conflict' },
      );
    await refresh();
    expect(element.querySelector('li [role="alert"]')?.textContent).toContain(
      'Could not delete this repository — 409 the git host refused.',
    );
  });

  it('Sync backups schedules the backups and says how many', async () => {
    const { element, refresh, button } = await render();
    http.expectOne(repositoriesUrl).flush(allDeclared());
    await refresh();
    button('Sync backups')!.click();
    await refresh();
    const call = http.expectOne(`/githost/api/projects/${project.slug}/repositories/backup-sync`);
    expect(call.request.method).toBe('POST');
    const answer = githostGoldenMaster(
      "a repository with a backup twin, asked for by its project's slug",
      'backupSyncProjectRepositories',
    );
    call.flush(answer);
    await refresh();
    expect(element.querySelector('[data-backups-scheduled]')?.textContent?.trim()).toBe(
      scheduledSentence(answer),
    );
  });

  it('says why Sync backups failed', async () => {
    const { element, refresh, button } = await render();
    http.expectOne(repositoriesUrl).flush(allDeclared());
    await refresh();
    button('Sync backups')!.click();
    await refresh();
    http
      .expectOne((r) => r.url.endsWith('/backup-sync'))
      .flush(null, { status: 404, statusText: 'Not Found' });
    await refresh();
    expect(
      element.querySelector('section[aria-labelledby="setup-backups"] [role="alert"]')?.textContent,
    ).toContain('Could not schedule the backups — 404.');
  });

  it('words the count of scheduled backups', () => {
    expect(scheduledSentence({ scheduled: 1 })).toBe('Scheduled 1 backup.');
    expect(scheduledSentence({ scheduled: 3 })).toBe('Scheduled 3 backups.');
    expect(scheduledSentence({ scheduled: 0 })).toContain('nothing to push');
  });
});
