import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { client as githostClient } from '../../../../../api/githost/client.gen';
import { provideHeyApiClient } from '../../../../../api/githost/client/client.gen';
import { githostGoldenMaster } from '../../../../../../testing/golden-masters';
import { OrphanedRepositoriesPage } from './orphaned-repositories.page';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** Two stored repositories, `…01` and `…02`; the rows name `…02`, so `…01` is orphaned. */
const stored = () => githostGoldenMaster('two repositories', 'listRepositories');
const rows = () => githostGoldenMaster('a project with repository rows', 'listRepositoryRecords');

/** The same with every repository `unreadable`: no recording holds one the git host cannot read. */
const unreadable = () => ({
  repositories: stored().repositories.map((repository: object) => ({
    ...repository,
    unreadable: true,
  })),
});

describe('OrphanedRepositoriesPage', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(githostClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render(repositories: object) {
    const fixture = TestBed.createComponent(OrphanedRepositoriesPage);
    fixture.detectChanges();
    await settle();
    http.expectOne('/githost/api/repositories').flush(repositories);
    http.expectOne('/githost/api/repository-records').flush(rows());
    await settle();
    TestBed.tick();
    await settle();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    return {
      damaged: element.querySelectorAll('[data-damaged]'),
      lede: element.querySelector('[data-lede]')!.textContent!.trim(),
    };
  }

  it('marks an orphan the git host cannot read as damaged, not as a leftover', async () => {
    const { damaged, lede } = await render(unreadable());
    expect(damaged).toHaveLength(1);
    expect(damaged[0].textContent).toContain('Damaged');
    expect(damaged[0].textContent).toContain('Do not delete it as a leftover');
    expect(lede).toBe('2 repositories stored, 1 of them orphaned. 1 of the orphaned is damaged.');
  });

  it('marks no readable orphan', async () => {
    const { damaged, lede } = await render(stored());
    expect(damaged).toHaveLength(0);
    expect(lede).toBe('2 repositories stored, 1 of them orphaned.');
  });
});
