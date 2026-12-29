import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../testing/browser/shell-menus';

const PROVIDER = 'nodes-control';
const GIVEN_UP = 'a container that was given up, asked by an admin';
const ORPHAN = 'an orphan that nobody gave up, asked by an admin';
const DOCKER = 'a node with Docker, asked by an admin';
const SERVICE = 'a service that nobody requested, asked by an admin';
const API = '/nodes/api';

/**
 * Screenshots of the Orphans page inside the shell ("Nodes › Orphans"), from nodes-control's golden
 * masters: the volume of a container that was given up (removed by itself a week later), one that
 * nobody gave up (never), a swarm service that runs without a request (qits-5769), none at all, and a viewer without a reading role.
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

  it.each(['loaded', 'shell menus'])(
    'lists the orphans with when each goes by itself (%s)',
    async (picture) => {
      const opened = await render(GIVEN_UP);
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('heading', { name: 'Orphans' })).toBeVisible();
      await expect.element(view.getByRole('link', { name: 'laptop' })).toBeVisible();
      if (picture === 'loaded') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('loaded', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'loaded');
      }
    },
  );

  it('opens the page of an orphan’s node', async () => {
    const opened = await render(GIVEN_UP);
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('link', { name: 'laptop' }));
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/nodes/laptop'));
    await opened.idle();
    http.match(() => true).forEach((read) => read.flush(null, { status: 404, statusText: '' }));
  });

  it('says “never” of an orphan nobody gave up, and asks before it removes one', async () => {
    const opened = await render(ORPHAN);
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByText('never')).toBeVisible();
    await userEvent.click(view.getByRole('button', { name: 'Remove volume work' }));
    await expect.element(view.getByText('Everything in it is lost for ever.')).toBeVisible();
    await expect
      .element(view.getByRole('button', { name: 'Remove volume work' }))
      .toHaveAttribute('aria-expanded', 'true');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('confirming', { kind: 'DATA' });
  });

  it('asks inside the screen on a phone, wherever the table is scrolled to (qits-5551)', async () => {
    const opened = await render(ORPHAN);
    await page.viewport(390, 844);
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('button', { name: 'Remove volume work' }));
    const box = view.getByRole('table').element().parentElement!;
    expect(box.scrollWidth).toBeGreaterThan(box.clientWidth);
    for (const scrolled of [0, box.scrollWidth]) {
      box.scrollLeft = scrolled;
      for (const name of ['Remove it', 'Keep it']) {
        const button = view.getByRole('button', { name }).element().getBoundingClientRect();
        expect(button.left).toBeGreaterThanOrEqual(0);
        expect(button.right).toBeLessThanOrEqual(window.innerWidth);
      }
    }
  });

  it('asks to type the name of a service that runs, and says what stays (qits-5769)', async () => {
    const opened = await render(SERVICE);
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('button', { name: 'Remove service dev-example' }));
    await expect.element(view.getByText('Its volumes and networks stay.')).toBeVisible();
    const remove = view.getByRole('button', { name: 'Remove it' });
    await expect.element(remove).toBeDisabled();
    await userEvent.fill(view.getByRole('textbox'), 'dev-example');
    await expect.element(remove).toBeEnabled();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('confirming-service', { kind: 'DATA' });
  });

  it('asks about a service inside the screen on a phone (qits-5769)', async () => {
    const opened = await render(SERVICE);
    await page.viewport(390, 844);
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('button', { name: 'Remove service dev-example' }));
    const box = view.getByRole('table').element().parentElement!;
    expect(box.scrollWidth).toBeGreaterThan(box.clientWidth);
    const question = opened.page.querySelector('[data-service-question]')!;
    for (const scrolled of [0, box.scrollWidth]) {
      box.scrollLeft = scrolled;
      for (const part of [question, ...question.querySelectorAll('p, input, button')]) {
        const { left, right } = part.getBoundingClientRect();
        expect(left).toBeGreaterThanOrEqual(0);
        expect(right).toBeLessThanOrEqual(window.innerWidth);
      }
    }
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  });

  it('scrolls to the question of a row at the lower edge of the screen (qits-5551)', async () => {
    const opened = await render(ORPHAN);
    const view = page.elementLocator(opened.page);
    const ask = view.getByRole('button', { name: 'Remove volume work' }).element() as HTMLElement;
    ask.scrollIntoView({ inline: 'nearest' });
    await page.viewport(390, Math.ceil(ask.getBoundingClientRect().bottom) + 60);
    ask.scrollIntoView({ block: 'end', inline: 'nearest' });
    ask.click();
    const keep = view.getByRole('button', { name: 'Keep it' });
    await expect.element(keep).toBeVisible();
    await vi.waitFor(() =>
      expect(keep.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight),
    );
  });

  it('says that it is out of date when Refresh fails, and reads again on Retry (qits-5567)', async () => {
    const opened = await render(ORPHAN);
    const view = page.elementLocator(opened.page);
    const shell = page.elementLocator(opened.frame);
    await userEvent.click(view.getByRole('button', { name: 'Refresh' }));
    const again = () => http.expectOne(`${API}/orphans`);
    again().flush(null, { status: 500, statusText: 'Internal Server Error' });
    await opened.settled();
    await expect.element(shell.getByText('Could not refresh.')).toBeVisible();
    await expect.element(shell.getByText('(500)')).toBeVisible();
    await expect.element(view.getByRole('button', { name: 'Remove volume work' })).toBeVisible();

    await userEvent.click(shell.getByRole('button', { name: 'Retry' }));
    again().flush(await goldenMaster(ORPHAN, 'listOrphans', PROVIDER));
    await opened.settled();
    expect(shell.getByText('Could not refresh.').query()).toBeNull();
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
