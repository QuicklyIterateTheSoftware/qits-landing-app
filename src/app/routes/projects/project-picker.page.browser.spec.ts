import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { commands, page } from 'vitest/browser';
import { goldenMaster } from '../../../testing/browser/golden-master';
import { openRoute, provideAppRoute } from '../../../testing/browser/app-route';
import { shootShellMenus } from '../../../testing/browser/shell-menus';

/**
 * Screenshots of the start page inside the shell (`openRoute`), at `/projects`. The answers are
 * qits-projects' and qits-githost's golden masters, read on the Node side through the
 * `goldenMaster` command.
 */

describe('ProjectPickerPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /**
   * The page at `/projects`, with the project list requested, not answered: the frame's own. The
   * cards' work reads are the spec's too (no project is open, so the frame reads none).
   */
  async function render() {
    const opened = await openRoute('/projects', { projects: 'unanswered', work: 'unanswered' });
    return { opened, list: http.expectOne('/projects/api/projects') };
  }

  it('shows that the projects are loading', async () => {
    const { opened, list } = await render();
    const picker = page.elementLocator(opened.page);
    await expect.element(picker.getByRole('img', { name: 'Loading' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('loading', { kind: 'PENDING' });
    list.flush(null, { status: 500, statusText: 'Server Error' });
    await opened.settled();
  });

  /** The page with two projects, their repositories and work answered; no lines are requested. */
  async function twoProjects() {
    const { opened, list } = await render();
    const recorded = await goldenMaster('two projects exist', 'listProjects');
    list.flush(recorded);
    await opened.settled();
    const [first, second] = recorded.entries.map(
      (entry: { project: { slug: string } }) => entry.project,
    );
    // "two projects exist" records the first project's work, "a project with no work" the
    // second's; the githost's recordings of a project's repositories give their rows (qits-3387).
    http
      .expectOne(`/githost/api/projects/${first.slug}/repositories`)
      .flush(
        await goldenMaster(
          'a project with a wrapper repository, asked for by its slug',
          'listProjectRepositoryRecords',
          'qits-githost',
        ),
      );
    http
      .expectOne(`/githost/api/projects/${second.slug}/repositories`)
      .flush(
        await goldenMaster(
          'a project with repository rows, asked for by its slug',
          'listProjectRepositoryRecords',
          'qits-githost',
        ),
      );
    http
      .expectOne(`/projects/api/projects/${first.slug}/work?status=REFINED`)
      .flush(await goldenMaster('two projects exist', 'listProjectWork'));
    http
      .expectOne(`/projects/api/projects/${second.slug}/work?status=REFINED`)
      .flush(await goldenMaster('a project with no work', 'listProjectWork'));
    // The cards start collapsed, so no lines are requested.
    http.expectNone('/githost/api/loc');
    await opened.settled();
    return { opened, cards: page.elementLocator(opened.page).getByRole('listitem') };
  }

  it.each(['loaded', 'shell menus'])('shows one card per project (%s)', async (picture) => {
    const { opened, cards } = await twoProjects();
    await expect.element(cards.nth(0)).toMatchTextContent('qits');
    await expect.element(cards.nth(0)).toMatchTextContent('Work 2');
    await expect.element(cards.nth(0)).toMatchTextContent('Components 3');
    await expect.element(cards.nth(1)).toMatchTextContent('telemetry');
    await expect.element(cards.nth(1)).toMatchTextContent('Work 0');
    await expect.element(cards.nth(1)).toMatchTextContent('Components 2');
    if (picture === 'loaded') {
      await expect
        .element(page.elementLocator(opened.frame))
        .toMatchScreenshot('loaded', { kind: 'DATA' });
    }
    if (picture === 'shell menus') {
      await shootShellMenus(opened, 'loaded');
    }
  });

  it('opens a card to its lines of code', async () => {
    const { opened, cards } = await twoProjects();
    await cards.nth(1).getByRole('button', { name: 'Show more' }).click();
    // The pointer would leave the card's hover ring in the screenshot.
    await commands.parkPointer();
    await opened.idle();
    http
      .expectOne('/githost/api/loc')
      .flush(await goldenMaster('a repository with counted lines', 'listLoc', 'qits-githost'));
    await opened.settled();
    await expect.element(cards.nth(1)).toMatchTextContent('Java');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('expanded', { kind: 'DATA' });
  });

  it('says so when there are no projects', async () => {
    const { opened, list } = await render();
    list.flush(await goldenMaster('no projects exist', 'listProjects'));
    await opened.settled();
    const picker = page.elementLocator(opened.page);
    await expect.element(picker).toMatchTextContent('There are no projects yet.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('empty', { kind: 'NO_DATA' });
  });

  it('marks the list as failed to load when the projects could not be loaded', async () => {
    const { opened, list } = await render();
    list.flush(null, { status: 500, statusText: 'Server Error' });
    await opened.settled();
    const picker = page.elementLocator(opened.page);
    await expect.element(picker.getByRole('img', { name: 'Failed to load' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('error', { kind: 'ERROR' });
  });
});
