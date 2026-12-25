import { HttpTestingController, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { commands, page } from 'vitest/browser';
import { SINCE_PRESETS } from '$core/events/project-events';
import { goldenMaster } from '../../../testing/browser/golden-master';
import { openRoute, provideAppRoute, type OpenedRoute } from '../../../testing/browser/app-route';
import { shootShellMenus } from '../../../testing/browser/shell-menus';

const RECENT = 'a few recent events';
const NONE = 'no events';
const NAMES = 'events of two names';
/** A few minutes after the recorded events, so "how long ago" reads the same on every run. */
const NOW = new Date('2026-01-01T00:04:00Z');

/**
 * Screenshots of the root's Events page (qits-2906, `/events`) inside the shell (`openRoute`),
 * with no project open: the Events list across every project, answered with qits-events'
 * recordings of the newest events, "a few recent events" (a deploy, a release request's state and
 * a ticket; `populated`, then a row opened to its detail) and "no events" (`empty`), and a read
 * still open (`loading`) or refused (`error`). The type filter's stored names are "events of two
 * names"'. No recording holds a filtered read across projects: the filters are the shared list's,
 * which the project's Events page spec drives.
 *
 * The rows link nothing (no Open link, no subject link): those pages are a project's, and an event
 * does not say which project's slug it is under. The root sidebar's Events is current here.
 */
describe('EventsPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    vi.useRealTimers();
    await page.viewport(800, 600);
  });

  /** The events read: the generated client writes its query into the URL. */
  const eventsRead = (): TestRequest =>
    http.expectOne((req) => req.urlWithParams.startsWith('/events/api/events?'));

  /** The page, its stored names answered and its first read checked; the read is the spec's. */
  async function opened(): Promise<{ opened: OpenedRoute; read: TestRequest }> {
    await page.viewport(1140, 900);
    const opened = await openRoute('/events');
    http
      .expectOne('/events/api/events/names')
      .flush(await goldenMaster(NAMES, 'listEventNames', 'qits-events'));
    const read = eventsRead();
    // Every project's newest: no project attribute, the twenty qits-events records.
    const query = new URLSearchParams(read.request.urlWithParams.split('?')[1]);
    expect([...query.entries()]).toEqual([['limit', '20']]);
    return { opened, read };
  }

  /** The page with its list answered with `state`. */
  async function open(state: string): Promise<OpenedRoute> {
    const { opened: route, read } = await opened();
    read.flush(await goldenMaster(state, 'listEvents', 'qits-events'));
    await route.settled();
    return route;
  }

  it.each(['populated', 'detail', 'shell menus'])(
    'lists the newest events of every project, linking none (%s)',
    async (picture) => {
      const opened = await open(RECENT);
      const view = page.elementLocator(opened.page);
      await expect
        .element(view.getByRole('heading', { name: 'Events', exact: true }))
        .toBeVisible();
      const rows = view.getByRole('listitem');
      await expect.element(rows.first()).toMatchTextContent('DeploymentActive');
      expect(
        rows.elements().map((row) => row.querySelector('button')?.textContent?.trim()),
      ).toEqual([
        expect.stringContaining('DeploymentActive'),
        expect.stringContaining('ReleaseRequestChanged'),
        expect.stringContaining('TicketReported'),
      ]);
      expect(view.getByRole('link').elements()).toHaveLength(0);
      // The root sidebar's Events is current on its page.
      const navigation = page
        .elementLocator(opened.frame)
        .getByRole('navigation', { name: 'qits' });
      await expect
        .element(navigation.getByRole('link', { name: 'Events', exact: true }))
        .toHaveAttribute('aria-current', 'page');
      if (picture === 'populated') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('populated', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'populated');
      }

      await rows.first().getByRole('button').click();
      await opened.settled();
      await expect.element(view.getByRole('heading', { name: 'Event', exact: true })).toBeVisible();
      await expect
        .element(view)
        .toMatchTextContent('"publisher": "eu.wohlben.qits:qits-deployments-service"');
      if (picture === 'detail') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('detail', { kind: 'DATA' });
      }
    },
  );

  it('offers the stored types to filter by', async () => {
    const opened = await open(RECENT);
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'All types' }).click();
    await commands.parkPointer();
    await expect.element(view.getByRole('checkbox', { name: 'GoldenMasterAlpha' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('types-open', { kind: 'DATA' });
  });

  it.each(SINCE_PRESETS.filter((preset) => preset.value !== 'any'))(
    'reads the events since $label',
    async ({ label, value }) => {
      const opened = await open(RECENT);
      const view = page.elementLocator(opened.page);
      await view.getByRole('button', { name: label, exact: true }).click();
      await commands.parkPointer();
      await opened.settled();
      const read = eventsRead();
      expect(
        new URLSearchParams(read.request.urlWithParams.split('?')[1]).get('since'),
      ).not.toBeNull();
      read.flush(await goldenMaster(RECENT, 'listEvents', 'qits-events'));
      await opened.settled();
      await expect
        .element(page.elementLocator(opened.frame))
        .toMatchScreenshot(`since-${value}`, { kind: 'DATA' });
    },
  );

  it('pauses the live updates', async () => {
    const opened = await open(RECENT);
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'Pause live' }).click();
    await commands.parkPointer();
    await expect.element(view.getByRole('button', { name: 'Resume live' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('paused', { kind: 'DATA' });
  });

  it('says so when no event matches', async () => {
    const opened = await open(NONE);
    await expect.element(page.elementLocator(opened.page)).toMatchTextContent('No events match.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('empty', { kind: 'NO_DATA' });
  });

  it.each(['loading', 'error'])(
    'marks the page as loading, then says it failed, with Retry (%s)',
    async (picture) => {
      const { opened: route, read } = await opened();
      const view = page.elementLocator(route.page);
      await expect.element(view.getByRole('img', { name: 'Loading' })).toBeVisible();
      if (picture === 'loading') {
        await expect
          .element(page.elementLocator(route.frame))
          .toMatchScreenshot('loading', { kind: 'PENDING' });
      }
      read.flush(null, { status: 500, statusText: 'Server Error' });
      await route.settled();
      await expect.element(view).toMatchTextContent('The events could not be read.');
      await expect.element(view.getByRole('button', { name: 'Retry' })).toBeVisible();
      if (picture === 'error') {
        await expect
          .element(page.elementLocator(route.frame))
          .toMatchScreenshot('error', { kind: 'ERROR' });
      }
    },
  );
});
