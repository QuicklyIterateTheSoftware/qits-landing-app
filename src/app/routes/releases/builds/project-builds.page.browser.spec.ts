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
import { goldenMaster } from '../../../../testing/browser/golden-master';
import {
  asking,
  OTHER,
  OWN,
  mergedStepsAnswer,
  TWO_PROJECTS,
} from '../../../../testing/browser/two-projects';
import { shootProjectFilter } from '../../../../testing/browser/project-filter';
import { shootShellMenus } from '../../../../testing/browser/shell-menus';

/**
 * Screenshots of the Builds page inside the shell (qits-3953), its steps answered with
 * qits-release's "a project with steps running, next and waiting": one step running, one next
 * (`#1`, waiting until its target has memory free), one waiting for the step before it, and five
 * finished, one of them failed with exit code 1. The recorded instants are all one moment; the
 * page's clock is set a minute after it.
 *
 * Exits: a step's name opens its page (`open-release-step`), its request's id the request
 * (`open-build-request`). The page each leaves for is its own spec's (`leftFor`).
 */
const STEPS = 'a project with steps running, next and waiting';
/** Step 104 runs and counted a part of its tests (qits-5228). */
const COUNTED = 'a release request whose running build step counted a part of its tests';
const NOW = new Date('2026-01-01T00:01:00Z');

describe('ProjectBuildsPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    vi.useRealTimers();
    http.verify();
    await page.viewport(800, 600);
  });

  /** The page of the recorded project, its steps' read left open. */
  async function render(query = '') {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    await page.viewport(1140, 2000);
    const opened = await openRoute(
      (project) => `/releases/builds?project=${project.slug}${query.replace('?', '&')}`,
    );
    const read = () =>
      http.expectOne(
        (request) =>
          request.url.split('?')[0] === '/release/api/steps' &&
          request.urlWithParams.includes(`project=${opened.project.slug}`),
      );
    return { opened, read };
  }

  /** The page with the recorded steps. */
  async function shown() {
    const { opened, read } = await render();
    read().flush(await goldenMaster(STEPS, 'listReleaseSteps', 'qits-release'));
    await opened.settled();
    return opened;
  }

  it.each(['builds', 'shell menus'])(
    'shows what runs, what runs next and why, what waits, and what finished (%s)',
    async (picture) => {
      const opened = await shown();
      const view = page.elementLocator(opened.page);
      const { steps } = await goldenMaster(STEPS, 'listReleaseSteps', 'qits-release');
      await expect
        .element(view)
        .toMatchTextContent(`Waiting: target ${steps[1].targetName} has 4000 of 10000 MB free`);
      await expect.element(view).toMatchTextContent('exit 1 · the step failed');
      await expect.element(view).toMatchTextContent('1 running · 1 next · 1 waiting · 5 finished');
      if (picture === 'builds') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('builds', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'builds');
      }
    },
  );

  it('counts the tests of a running step against the expected total', async () => {
    const { opened, read } = await render();
    read().flush(await goldenMaster(COUNTED, 'listReleaseSteps', 'qits-release'));
    await opened.settled();
    const running = page.elementLocator(
      opened.page.querySelector('section[data-group="RUNNING"] [data-tests]')!,
    );
    await expect.element(running.getByText('1812 / ~4019')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('tests', { kind: 'DATA' });
  });

  it('keeps every row on screen at 390px', async () => {
    const opened = await shown();
    await page.viewport(390, 844);
    await opened.settled();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  });

  /** Answers every read the page it left for makes with a 404: that page is its own spec's. */
  async function leftFor(opened: OpenedRoute): Promise<string[]> {
    const asked: string[] = [];
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const open = http.match(() => true).filter((request) => !request.cancelled);
      asked.push(...open.map(({ request }) => request.urlWithParams));
      for (const request of open) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = open.length ? 0 : quiet + 1;
    }
    return asked;
  }

  const fired = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  it('open-release-step step: a step’s name opens its page', async () => {
    const opened = await shown();
    const next = page.elementLocator(opened.page.querySelector('section[data-group="NEXT"]')!);
    await next.getByRole('link', { name: 'build · npm test' }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-release-step:step']);
    expect(TestBed.inject(Router).url).toBe(`/releases/builds/322`);
  });

  it('open-build-request request: a step’s request id opens the request', async () => {
    const opened = await shown();
    const next = page.elementLocator(opened.page.querySelector('section[data-group="NEXT"]')!);
    await next.getByRole('link', { name: 'csa-rr-3', exact: true }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-build-request:request']);
    expect(TestBed.inject(Router).url).toBe(`/releases/requests/csa-rr-3`);
  });

  it.each(['loading', 'error'])(
    'marks the page as loading, then says it failed, with Retry (%s)',
    async (picture) => {
      const { opened, read } = await render();
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('img', { name: 'Loading' })).toBeVisible();
      if (picture === 'loading') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('loading', { kind: 'PENDING' });
      }
      read().flush(null, { status: 500, statusText: 'Server Error' });
      await opened.settled();
      await expect
        .element(view.getByRole('alert'))
        .toMatchTextContent('The builds could not be read.');
      await expect.element(view.getByRole('button', { name: 'Retry' })).toBeVisible();
      if (picture === 'error') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('error', { kind: 'ERROR' });
      }
    },
  );

  it('offers the projects in the filter, all of them shown', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    await page.viewport(1140, 900);
    const opened = await openRoute('/releases/builds', { projects: TWO_PROJECTS });
    http
      .expectOne(({ urlWithParams }) => urlWithParams.startsWith('/release/api/steps'))
      .flush(await mergedStepsAnswer([], STEPS));
    await opened.settled();
    await shootProjectFilter(opened, 'All projects');
  });

  it('shows the steps of all projects in one list, and opens the other project’s (qits-5892)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    await page.viewport(1140, 3600);
    const opened = await openRoute(`/releases/builds${asking([OWN, OTHER])}`, {
      projects: TWO_PROJECTS,
    });
    http
      .expectOne(({ urlWithParams }) => urlWithParams.startsWith('/release/api/steps?'))
      .flush(await mergedStepsAnswer([OWN, OTHER], STEPS));
    await opened.settled();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('two-projects', { kind: 'DATA' });
    const link = opened.page.querySelector<HTMLAnchorElement>('a[href="/releases/builds/1322"]')!;
    expect(link.closest('li, tr')!.textContent).toContain('telemetry');
    link.click();
    const asked = await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe('/releases/builds/1322');
    expect(asked).toContain('/release/api/steps/1322');
  });
});
