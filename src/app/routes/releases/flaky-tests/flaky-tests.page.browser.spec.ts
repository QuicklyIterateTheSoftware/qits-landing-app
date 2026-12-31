import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page } from 'vitest/browser';
import { workLink } from '$core/work/work-briefs';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../testing/browser/app-route';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { shootProjectFilter } from '../../../../testing/browser/project-filter';
import { shootShellMenus } from '../../../../testing/browser/shell-menus';

/**
 * Screenshots of the Flaky tests page inside the shell (qits-4741), answered with
 * qits-release-service's "a project with a flaky test": one test of contract-suite-app that failed
 * twice, last in csa-rr-1, its ticket qits-900.
 */
describe('FlakyTestsPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute(), workLink] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  /** The page, its tests answered with the recording (or `status`, no body). */
  async function render(status = 200) {
    await page.viewport(1140, 900);
    const opened = await openRoute((project) => `/releases/flaky-tests?project=${project.slug}`);
    const read = http.expectOne(`/release/api/flaky-tests?project=${opened.project.slug}`);
    if (status === 200) {
      read.flush(
        await goldenMaster('a project with a flaky test', 'listFlakyTests', 'qits-release'),
      );
    } else read.flush(null, { status, statusText: 'Error' });
    await opened.settled();
    return { opened, view: page.elementLocator(opened.page) };
  }

  /** Answers every read the page it left for makes with a 404: that page is its own spec's. */
  async function leftFor(opened: OpenedRoute) {
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const pending = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of pending) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = pending.length ? 0 : quiet + 1;
    }
  }

  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  it.each(['flaky-tests', 'shell menus'])(
    'lists a flaky test with its last failure and its ticket (%s)',
    async (picture) => {
      const { opened, view } = await render();
      await expect.element(view).toMatchTextContent('failed 2 times');
      await expect.element(view.getByRole('button', { name: 'qits-900' })).toBeVisible();
      if (picture === 'flaky-tests') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('flaky-tests', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'flaky-tests');
      }
    },
  );

  it('offers the projects in the filter, all of them shown', async () => {
    await page.viewport(1140, 900);
    const opened = await openRoute('/releases/flaky-tests');
    http
      .expectOne('/release/api/flaky-tests')
      .flush(await goldenMaster('a project with a flaky test', 'listFlakyTests', 'qits-release'));
    await opened.settled();
    await shootProjectFilter(opened, 'All projects');
  });

  it('keeps the page on screen at 390px', async () => {
    const { opened } = await render();
    await page.viewport(390, 844);
    await opened.settled();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  });

  it('wraps error lines inside the pre without horizontal overflow', async () => {
    const { opened } = await render();
    const pre = opened.page.querySelector('[data-flaky-test] pre') as HTMLElement;
    expect(pre).not.toBeNull();
    const style = getComputedStyle(pre);
    expect(style.overflowX).toBe('visible');
    expect(style.whiteSpace).toBe('pre-wrap');
    expect(style.overflowWrap).toBe('anywhere');
    expect(pre.scrollWidth).toBeLessThanOrEqual(pre.clientWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);

    await page.viewport(390, 844);
    await opened.settled();
    expect(pre.scrollWidth).toBeLessThanOrEqual(pre.clientWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  });

  it('says a failed read, with Retry', async () => {
    const { opened, view } = await render(500);
    await expect.element(view.getByRole('button', { name: 'Retry' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('failed', { kind: 'ERROR' });
  });

  it('open-work-ref opened: the ticket opens its work item', async () => {
    const { opened, view } = await render();
    await view.getByRole('button', { name: 'qits-900' }).click();
    await commands.parkPointer();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('work-item-popover-open', {
        kind: 'DATA',
        viewports: ['DESKTOP'],
        reason: 'work-ref popover layout is covered in work-ref.browser.spec.ts',
      });
    await view.getByRole('tooltip').getByRole('link', { name: 'qits-900' }).click();
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(`/work/detail/qits-900`);
    expect(reached()).toEqual(['open-work-ref:opened']);
  });

  it('open-flaky-test-work request: the request it failed in opens', async () => {
    const { opened, view } = await render();
    await view.getByRole('link', { name: 'csa-rr-1' }).click();
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(`/releases/requests/csa-rr-1`);
    expect(reached()).toEqual(['open-flaky-test-work:request']);
  });
});
