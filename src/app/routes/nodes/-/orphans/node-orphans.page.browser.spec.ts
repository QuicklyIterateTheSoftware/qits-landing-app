import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../testing/browser/app-route';

const PROVIDER = 'nodes-control';
const GIVEN_UP = 'a container that was given up, asked by an admin';
const ORPHAN = 'an orphan that nobody gave up, asked by an admin';
const DOCKER = 'a node with Docker, asked by an admin';
const API = '/nodes/api';

/**
 * Screenshots of the Orphans page inside the shell ("Nodes › Orphans"), from nodes-control's golden
 * masters: the volume of a container that was given up (removed by itself a week later), one that
 * nobody gave up (never), none at all, and a viewer without a reading role.
 */
describe('NodeOrphansPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  /** Opens the page and answers its one read with `state`'s list, or a refusal. */
  async function render(state: string | 403): Promise<OpenedRoute> {
    await page.viewport(1280, 900);
    const opened = await openRoute('/nodes/-/orphans');
    const read = http.expectOne(`${API}/orphans`);
    if (state === 403) read.flush(null, { status: 403, statusText: 'Forbidden' });
    else read.flush(await goldenMaster(state, 'listOrphans', PROVIDER));
    await opened.settled();
    return opened;
  }

  it('lists the orphans with when each goes by itself', async () => {
    const opened = await render(GIVEN_UP);
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('heading', { name: 'Orphans' })).toBeVisible();
    await expect.element(view.getByRole('link', { name: 'laptop' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('loaded', { kind: 'DATA' });
  });

  it('says “never” of an orphan nobody gave up, and asks before it removes one', async () => {
    const opened = await render(ORPHAN);
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByText('never')).toBeVisible();
    await userEvent.click(view.getByRole('button', { name: 'Remove volume work' }));
    await expect.element(view.getByText('Everything in it is lost for ever.')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('confirming', { kind: 'DATA' });
  });

  it('says so when no node has an orphan', async () => {
    const opened = await render(DOCKER);
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByText('No node has an orphan.')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('empty', { kind: 'NO_DATA' });
  });

  it('names the roles a read needs', async () => {
    const opened = await render(403);
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('alert')).toMatchTextContent('Reading the nodes needs');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('forbidden', { kind: 'ERROR' });
  });
});
