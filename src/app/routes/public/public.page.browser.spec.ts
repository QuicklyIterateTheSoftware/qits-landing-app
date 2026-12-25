import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { openRoute, provideAppRoute, type OpenedRoute } from '../../../testing/browser/app-route';
import { goldenMaster } from '../../../testing/browser/golden-master';
import { publicEdgeAnswer } from '../../../testing/browser/public-edge';
import { shootShellMenus } from '../../../testing/browser/shell-menus';
import { EDGE_NOW, type PublicEdgeCase } from '../../../testing/public-edge';

const EDGE = '/deployments/api/public-edge';
/** The recorded answers to an endpoint; they are for a port, whose fields read are a path's too. */
const ENDPOINT = 'a published port waiting for a person';

/**
 * Screenshots of the Public page inside the shell, with the heading's "Public" and that UI's own
 * sidebar. What the edge serves is written by the contract of `getPublicEdge` until qits-deployments
 * records it (`testing/public-edge.ts`); the answer to a refusal is its golden master.
 */
describe('PublicPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: EDGE_NOW });
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(async () => {
    http.verify();
    vi.useRealTimers();
    await page.viewport(800, 600);
  });

  async function render(name: PublicEdgeCase, height = 2400): Promise<OpenedRoute> {
    await page.viewport(1280, height);
    const opened = await openRoute('/public');
    http.expectOne(EDGE).flush(publicEdgeAnswer(name));
    await opened.settled();
    return opened;
  }

  it.each(['differing', 'shell menus'])(
    'shows the paths by host, and first where the edge differs (%s)',
    async (picture) => {
      const opened = await render('differing');
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('heading', { name: 'Differences' })).toBeVisible();
      if (picture === 'differing') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('differing', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'differing');
      }
    },
  );

  it.each([
    ['agreeing', 'The edge answers'],
    ['unreachable', 'The edge does not answer'],
    ['unsupported', 'The edge cannot say what it serves'],
    ['absent', 'No edge is deployed here'],
  ] as const)('%s: says how the edge is', async (name, title) => {
    const opened = await render(name);
    await expect
      .element(page.elementLocator(opened.page).getByRole('heading', { name: title }))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot(name, { kind: 'DATA' });
  });

  it('says that there is no path', async () => {
    const opened = await render('empty');
    await expect
      .element(page.elementLocator(opened.page).getByText('No path to show'))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('empty', { kind: 'NO_DATA' });
  });

  it('asks before it refuses a path, then says that it was refused', async () => {
    const opened = await render('agreeing');
    const view = page.elementLocator(opened.page);
    const nth = 1; // `/join`, after `/download`.
    await userEvent.click(view.getByRole('button', { name: 'Refuse…' }).nth(nth));
    await opened.settled();
    await expect.element(view.getByRole('alertdialog')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('refusing', { kind: 'DATA' });
    await userEvent.click(view.getByRole('button', { name: 'Refuse /join' }));
    await vi.waitFor(async () =>
      http
        .expectOne((request) => request.url.endsWith('/refuse'))
        .flush(await goldenMaster(ENDPOINT, 'refuseEndpoint', 'qits-deployments')),
    );
    await vi.waitFor(() => http.expectOne(EDGE).flush(publicEdgeAnswer('agreeing')));
    await opened.settled();
    await expect.element(view.getByText('Refused. The edge drops the path')).toBeVisible();
    await expect.element(view.getByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('opens a refused path again', async () => {
    const opened = await render('differing');
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('button', { name: 'Open again' }));
    await vi.waitFor(async () =>
      http
        .expectOne((request) => request.url.endsWith('/approve'))
        .flush(await goldenMaster(ENDPOINT, 'approveEndpoint', 'qits-deployments')),
    );
    await vi.waitFor(() => http.expectOne(EDGE).flush(publicEdgeAnswer('differing')));
    await opened.settled();
    await expect.element(view.getByText('Opened again.')).toBeVisible();
  });

  it('says who may read it', async () => {
    await page.viewport(1280, 900);
    const opened = await openRoute('/public');
    http.expectOne(EDGE).flush(null, { status: 403, statusText: 'Forbidden' });
    await opened.settled();
    await expect
      .element(page.elementLocator(opened.page).getByRole('alert'))
      .toMatchTextContent('Reading what is public needs');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('forbidden', { kind: 'ERROR' });
  });
});
