import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { EMPTY } from 'rxjs';
import { commands, page, userEvent } from 'vitest/browser';
import { client as githostClient } from '../../../api/githost/client.gen';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import type { Project } from '$core/projects/selected-project';
import { ProjectCard } from './project-card';
import { goldenMaster } from '../../../../testing/browser/golden-master';

/**
 * Screenshots of the project card in a real browser. qits-projects' and qits-githost's golden
 * masters are the backends' answers, read on the Node side through the `goldenMaster` command.
 *
 * The repositories are qits-githost's "a project with repository rows" (qits-3387), whose
 * `contract-service` "a repository with counted lines" counts. The other states of the lines name
 * the repositories of "a project with a wrapper repository" (`NAMED`), so those cards show that
 * project's three. Both are recordings as they are: the card matches the lines to its repositories
 * by the project's slug and the name (qits-4946), as it matches the live answers.
 *
 * The card's name and its two tiles are the declared exits of `open-project-card` (epic qits-2000,
 * qits-4747), shown by `collapsed` and each followed once, to a stub of its page.
 */

/** The state whose repositories the named states of the lines count (qits-4946). */
const NAMED = 'a project with a wrapper repository, asked for by its slug';
const ROWS = 'a project with repository rows, asked for by its slug';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('ProjectCard (screenshots)', () => {
  let http: HttpTestingController;
  let project: Project;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'projects/:slug', children: [] },
          { path: 'projects/:slug/work', children: [] },
          { path: 'projects/:slug/components', children: [] },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(githostClient),
        // The repositories' `refreshOn` (qits-2146): a stream that never delivers.
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => EMPTY } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    project = (await goldenMaster('a project exists', 'getProject')).project;
  });

  afterEach(() => http.verify());

  /** The card in a fixed-width frame, with its repositories and lines requested, not answered. */
  async function render() {
    const fixture = TestBed.createComponent(ProjectCard);
    fixture.componentRef.setInput('project', project);
    (fixture.nativeElement as HTMLElement).style.width = '320px';
    // Room below the card for the expand button, which sits half outside it.
    (fixture.nativeElement as HTMLElement).style.paddingBottom = '1.25rem';
    fixture.detectChanges();
    await settle();
    TestBed.tick();
    // Only its REFINED work, the count it shows (qits-5108).
    const work = http.expectOne(`/projects/api/projects/${project.slug}/work?status=REFINED`);
    const repositories = http.expectOne(`/githost/api/projects/${project.slug}/repositories`);
    // The lines are not requested until the languages section opens.
    http.expectNone('/githost/api/loc');
    return { fixture, work, repositories };
  }

  /**
   * Lets the answers land and draws them. Not `whenStable()`: a `qitsResource` still loading is a
   * pending task (qits-2146), and the lines are requested but not answered yet when it is called.
   */
  async function answered(fixture: { detectChanges(): void }) {
    for (let i = 0; i < 3; i++) {
      await settle();
      TestBed.tick();
    }
    fixture.detectChanges();
  }

  /** Opens the card's expandable section (the languages table), which requests the lines. */
  async function expand(fixture: { detectChanges(): void }) {
    await page.getByRole('button', { name: 'Show more' }).click();
    // The click leaves the pointer on the card, whose hover ring would land in the screenshot.
    await commands.parkPointer();
    await answered(fixture);
    return http.expectOne('/githost/api/loc');
  }

  /**
   * The card, opened, with its work and repositories as recorded and its lines answered by `state`'s
   * recording. Work is "a project with refined work" (3 REFINED) unless `workState` says otherwise.
   */
  async function shown(state: string, workState = 'a project with refined work', open = true) {
    const { fixture, work, repositories } = await render();
    work.flush(await goldenMaster(workState, 'listProjectWork'));
    repositories.flush(
      await goldenMaster(
        state === 'a repository with counted lines' ? ROWS : NAMED,
        'listProjectRepositoryRecords',
        'qits-githost',
      ),
    );
    await answered(fixture);
    if (open) {
      (await expand(fixture)).flush(await goldenMaster(state, 'listLoc', 'qits-githost'));
      await answered(fixture);
    }
    return page.elementLocator(fixture.nativeElement);
  }

  it('starts collapsed, with a button to show the languages', async () => {
    const card = await shown('a repository with counted lines', undefined, false);
    await expect.element(card.getByRole('button', { name: 'Show more' })).toBeVisible();
    await expect
      .element(card.getByRole('button', { name: 'Show more' }))
      .toHaveAttribute('aria-expanded', 'false');
    await expect.element(card).toMatchScreenshot('collapsed', { kind: 'DATA' });
  });

  it('shows the component count and the lines of counted repositories', async () => {
    const card = await shown('a repository with counted lines');
    await expect.element(card).toMatchTextContent('Work 3');
    await expect.element(card).toMatchTextContent('Components 2');
    await expect.element(card).toMatchTextContent('Java');
    await expect.element(card).toMatchScreenshot('loaded', { kind: 'DATA' });
  });

  it('shows the counted repositories of a list where some were never counted', async () => {
    const card = await shown('two named repositories, one counted');
    await expect.element(card).toMatchTextContent('Java');
    await expect.element(card).not.toMatchTextContent('Counting lines');
    await expect.element(card).toMatchScreenshot('lines-partial', { kind: 'DATA' });
  });

  it('shows the older count of a repository whose tip is not counted yet', async () => {
    const card = await shown('a named repository counted at an older commit');
    await expect.element(card).toMatchTextContent('Java');
    await expect.element(card).toMatchScreenshot('lines-stale', { kind: 'DATA' });
  });

  it('says that the sums miss a repository the git host cannot read', async (context) => {
    // qits-githost records the state from a later release than the pinned one: until the pin
    // reaches it (and the pact holds it), the reader refuses it and the test skips itself.
    const state = 'two named repositories, one counted and one unreadable';
    const recorded = await goldenMaster(state, 'listLoc', 'qits-githost').catch(() => undefined);
    if (!recorded) context.skip();
    const card = await shown(state);
    await expect.element(card).toMatchTextContent('Java');
    await expect
      .element(card)
      .toMatchTextContent('Not complete: the git host cannot read 1 repository');
    await expect.element(card).toMatchScreenshot('lines-unreadable', { kind: 'DATA' });
  });

  it('shows that lines are being counted when none is counted yet', async () => {
    const card = await shown('a named repository not counted yet');
    await expect.element(card.getByRole('img', { name: 'Loading' })).toBeVisible();
    await expect.element(card).toMatchScreenshot('lines-counting', { kind: 'DATA' });
  });

  it('shows no lines for repositories without a commit, and no work', async () => {
    const card = await shown('a named repository with no commit', 'a project with no work');
    await expect.element(card).toMatchTextContent('Work 0');
    await expect.element(card).toMatchTextContent('No lines yet');
    await expect.element(card).toMatchScreenshot('lines-empty', { kind: 'NO_DATA' });
  });

  it('open-project-card project: the card’s name opens the project', async () => {
    const card = await shown('a repository with counted lines', undefined, false);
    await userEvent.click(card.getByRole('link', { name: project.name, exact: true }));
    await settle();
    expect(TestBed.inject(Router).url).toBe(`/projects/${project.slug}`);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-project-card:project',
    ]);
  });

  it('open-project-card work: the Work tile opens the project’s work', async () => {
    const card = await shown('a repository with counted lines', undefined, false);
    await userEvent.click(card.getByRole('link', { name: /^Work/ }).getByText('3'));
    await settle();
    expect(TestBed.inject(Router).url).toBe(`/projects/${project.slug}/work`);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-project-card:work',
    ]);
  });

  it('open-project-card components: the Components tile opens the project’s components', async () => {
    const card = await shown('a repository with counted lines', undefined, false);
    await userEvent.click(card.getByRole('link', { name: /^Components/ }).getByText('2'));
    await settle();
    expect(TestBed.inject(Router).url).toBe(`/projects/${project.slug}/components`);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-project-card:components',
    ]);
  });

  it('shows that it is loading', async () => {
    const { fixture, work, repositories } = await render();
    const lines = await expand(fixture);
    const card = page.elementLocator(fixture.nativeElement);
    // One spinner each on the work tile, the components tile and the languages table.
    expect(card.getByRole('img', { name: 'Loading' }).elements()).toHaveLength(3);
    await expect.element(card).toMatchScreenshot('loading', { kind: 'PENDING' });
    work.flush(null, { status: 500, statusText: 'Server Error' });
    repositories.flush(null, { status: 500, statusText: 'Server Error' });
    lines.flush(null, { status: 500, statusText: 'Server Error' });
    await answered(fixture);
  });

  it('marks the work, components and lines as failed to load', async () => {
    const { fixture, work, repositories } = await render();
    const lines = await expand(fixture);
    // Error answers: the stores read no body from them (they consume nothing), only the status.
    work.flush(null, { status: 500, statusText: 'Server Error' });
    repositories.flush(null, { status: 500, statusText: 'Server Error' });
    lines.flush(null, { status: 500, statusText: 'Server Error' });
    await answered(fixture);
    const card = page.elementLocator(fixture.nativeElement);
    // One error icon each on the work tile, the components tile and the languages table.
    expect(card.getByRole('img', { name: 'Failed to load' }).elements()).toHaveLength(3);
    await expect.element(card).not.toMatchTextContent(/unavailable/i);
    await expect.element(card).toMatchScreenshot('unavailable', { kind: 'ERROR' });
  });
});
