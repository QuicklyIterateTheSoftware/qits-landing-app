import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page } from 'vitest/browser';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../testing/browser/shell-menus';

/**
 * The page of an address below a project that no page has (qits-5892), inside the shell: the old
 * address of a project's work and releases, which redirect nowhere. Its two links are followed once
 * each; the page they open is its own spec's (`leftFor`).
 */
describe('ProjectNotFoundPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    await page.viewport(1040, 600);
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  const old = (path: string) => openRoute((project) => `/projects/${project.slug}/${path}`);

  /** Answers every read the page it left for makes with a 404. */
  async function leftFor(opened: OpenedRoute) {
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const open = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of open) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = open.length ? 0 : quiet + 1;
    }
  }

  it.each(['work', 'work/detail/qits-112', 'ideas', 'ideas/detail/qits-i-1', 'releases/requests'])(
    'says that the old address %s does not exist, and stays there',
    async (path) => {
      const opened = await old(path);
      const address = `/projects/${opened.project.slug}/${path}`;
      const view = page.elementLocator(opened.page);
      await expect
        .element(view.getByRole('heading', { level: 1 }))
        .toMatchTextContent('This page does not exist');
      await expect.element(view).toMatchTextContent(address);
      expect(TestBed.inject(Router).url).toBe(address);
      if (path === 'work') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('missing', { kind: 'NO_DATA' });
      }
    },
  );

  it('shows the shell’s menus at an address that does not exist', async () => {
    const opened = await old('work');
    await expect
      .element(page.elementLocator(opened.page).getByRole('heading', { level: 1 }))
      .toMatchTextContent('This page does not exist');
    await shootShellMenus(opened, 'missing', 'NO_DATA');
  });

  it.each([
    { outcome: 'work', name: 'Work', to: '/work/in-progress' },
    { outcome: 'releases', name: 'Releases', to: '/releases/requests' },
  ])('leave-missing-page $outcome: opens $to', async ({ outcome, name, to }) => {
    const opened = await old('work');
    await page.elementLocator(opened.page).getByRole('link', { name, exact: true }).click();
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(to);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      `leave-missing-page:${outcome}`,
    ]);
  });
});
