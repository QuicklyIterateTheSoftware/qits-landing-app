import { HttpTestingController, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../testing/browser/shell-menus';

const ORCHESTRATOR = 'qits-orchestrator';
const RECORDED = 'a component with recorded backups';

const LIST_URL = '/orchestrator/api/backups';
const PATH = '/system/backups';

/**
 * Screenshots of the System section's Backups overview page (qits-6000) inside the shell
 * (`openRoute`), with no project open, answered with qits-orchestrator's recording "a component
 * with recorded backups" (`backups`), loading (`loading`), unavailable (`unavailable`), and
 * navigating to a component's detail page (`open-backup-component:component`).
 */
describe('SystemBackupsPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  async function open(): Promise<OpenedRoute> {
    await page.viewport(1140, 900);
    return openRoute(PATH);
  }

  const read = (): TestRequest =>
    http.expectOne((request) => request.method === 'GET' && request.url === LIST_URL);

  async function render() {
    const opened = await open();
    read().flush(await goldenMaster(RECORDED, 'listBackups', ORCHESTRATOR));
    await opened.settled();
    return { opened, view: page.elementLocator(opened.page) };
  }

  async function leftFor(opened: OpenedRoute) {
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const pending = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of pending) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = pending.length ? 0 : quiet + 1;
    }
  }

  const frame = (opened: OpenedRoute) => page.elementLocator(opened.frame);
  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  it.each(['backups', 'shell menus'])(
    'show-backups-overview: shows shared-once repo total and components largest-first (%s)',
    async (picture) => {
      const { opened, view } = await render();
      await expect
        .element(view.getByRole('heading', { name: 'Backups', exact: true }))
        .toBeVisible();
      await expect.element(view).toMatchTextContent('512 KiB');
      await expect.element(view).toMatchTextContent('qits-release-service');
      await expect.element(view).toMatchTextContent('Backed up');
      await expect.element(view).toMatchTextContent('Declared');

      const navigation = frame(opened).getByRole('navigation', { name: 'qits' });
      await expect
        .element(navigation.getByRole('link', { name: 'System', exact: true }))
        .toHaveAttribute('aria-current', 'true');
      await expect
        .element(navigation.getByRole('link', { name: 'Backups', exact: true }))
        .toHaveAttribute('aria-current', 'page');

      if (picture === 'backups') {
        await expect.element(frame(opened)).toMatchScreenshot('backups', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'backups');
      }
    },
  );

  it('stretches all four summary stat tiles to equal height at desktop width', async () => {
    const { opened } = await render();
    const stats = Array.from(opened.page.querySelectorAll<HTMLElement>('ui-stat'));
    expect(stats).toHaveLength(4);
    const dls = stats.map((stat) => stat.querySelector<HTMLElement>('dl')!.getBoundingClientRect());
    const dts = stats.map((stat) => stat.querySelector<HTMLElement>('dt')!.getBoundingClientRect());
    const dds = stats.map((stat) => stat.querySelector<HTMLElement>('dd')!.getBoundingClientRect());

    expect(dls[0].height).toBeGreaterThan(0);
    for (let i = 0; i < stats.length; i++) {
      expect(dls[i].height).toBeCloseTo(dls[0].height, 1);
      expect(dts[i].top).toBeCloseTo(dls[i].top, 1);
      expect(dds[i].top).toBeCloseTo(dts[i].bottom, 1);
    }
  });

  it.each(['loading', 'unavailable'])(
    'marks the page as loading, then says backups could not be read, with Retry (%s)',
    async (picture) => {
      const opened = await open();
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('img', { name: 'Loading' })).toBeVisible();
      if (picture === 'loading') {
        await expect.element(frame(opened)).toMatchScreenshot('loading', { kind: 'PENDING' });
      }
      read().flush(null, { status: 503, statusText: 'Service Unavailable' });
      await opened.settled();
      await expect
        .element(view.getByRole('alert'))
        .toMatchTextContent('The platform backups could not be read.');
      if (picture === 'unavailable') {
        await expect.element(frame(opened)).toMatchScreenshot('unavailable', { kind: 'ERROR' });
      }
    },
  );

  it('open-backup-component component: clicking a component opens its component page', async () => {
    const { opened, view } = await render();
    await userEvent.click(view.getByRole('link', { name: 'qits-release-service' }));
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe('/projects/qits/components/qits-release-service');
    expect(reached()).toEqual(['open-backup-component:component']);
  });
});
