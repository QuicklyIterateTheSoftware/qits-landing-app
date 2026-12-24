import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { EMPTY } from 'rxjs';
import { client as githostClient } from '../../../api/githost/client.gen';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { githostGoldenMaster, goldenMaster } from '../../../../testing/golden-masters';
import { ProjectCard } from './project-card';
import { flushProjectWork } from '../../../../testing/project-work';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const MIXED = 'two named repositories, one counted';

/**
 * The lines of a project with a repository the git host cannot read (qits-4766). No recording holds
 * one, so the answers are derived from {@link MIXED}'s: rows of a status become `UNREADABLE`.
 */
describe('ProjectCard lines of code', () => {
  let http: HttpTestingController;
  const project = goldenMaster('a project exists', 'getProject').project;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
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

  /** The opened card's language table, the rows in one of `statuses` never counted and unreadable. */
  async function table(...statuses: string[]) {
    const fixture = TestBed.createComponent(ProjectCard);
    const answered = async () => {
      for (let i = 0; i < 3; i++) {
        await settle();
        TestBed.tick();
      }
      fixture.detectChanges();
    };
    fixture.componentRef.setInput('project', project);
    fixture.detectChanges();
    await answered();
    flushProjectWork(
      http,
      project.slug,
      goldenMaster('a project with refined work', 'listProjectWork'),
    );
    http
      .expectOne(`/githost/api/projects/${project.slug}/repositories`)
      .flush(
        githostGoldenMaster(
          'a project with a wrapper repository, asked for by its slug',
          'listProjectRepositoryRecords',
        ),
      );
    await answered();
    const element = fixture.nativeElement as HTMLElement;
    element.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click();
    await answered();
    const body = githostGoldenMaster(MIXED, 'listLoc');
    http.expectOne('/githost/api/loc').flush({
      ...body,
      entries: body.entries.map((entry: { status: string }) =>
        statuses.includes(entry.status)
          ? { ...entry, commitSha: null, status: 'UNREADABLE', languages: [] }
          : entry,
      ),
    });
    await answered();
    return element.querySelector('app-language-lines')!.textContent!;
  }

  it('says that a sum without an unreadable repository is not complete', async () => {
    const text = await table('PENDING');
    expect(text).toContain('Java');
    expect(text).toContain('Not complete: the git host cannot read 1 repository');
  });

  it('says that none can be read, not that there are no lines', async () => {
    const text = await table('PENDING', 'COUNTED');
    expect(text).toContain('The git host cannot read 2 repositories.');
    expect(text).not.toContain('No lines yet');
  });

  it('says nothing of repositories the git host can read', async () => {
    const text = await table();
    expect(text).toContain('Java');
    expect(text).not.toContain('cannot read');
  });
});
