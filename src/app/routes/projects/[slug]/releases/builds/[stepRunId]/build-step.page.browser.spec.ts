import type { ReleaseStep } from '$core/release/release-steps.consumes';
import { releaseUrl } from '../../../../../../../testing/release-url';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page } from 'vitest/browser';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../../testing/browser/app-route';
import { goldenMaster } from '../../../../../../../testing/browser/golden-master';
import { shootShellMenus } from '../../../../../../../testing/browser/shell-menus';

/**
 * Screenshots of one build step's page inside the shell (qits-3953), answered with qits-release's
 * recordings: step 322 of "a project with steps running, next and waiting", next to run (`#1`)
 * and waiting until its target has memory free, and its cancel; step 104 of "a mirrored release
 * request whose build failed", killed out of memory, with its whole stored log to download,
 * a refused cancel and its rerun; and "no release request with the given id" for a step the
 * project does not have. The page's clock is set a minute after the recorded moment.
 *
 * Exits: "← Builds" (`leave-release-step`), the step's request (`open-build-step-request`),
 * Cancel (`cancel-release-step`: cancelled or refused, the page stays) and Rerun
 * (`rerun-release-step`: started, to the step the service answers, or refused).
 */
const STEPS = 'a project with steps running, next and waiting';
const FAILED = 'a mirrored release request whose build failed';
const MISSING = 'no release request with the given id';
/** Step 104 runs and counted its tests (qits-5228): two failed; or their total cannot be guessed. */
const COUNTED_FAILED = 'a release request whose running build step counted failed tests';
const COUNTED_FIRST =
  'a release request whose running build step counts the tests of its repository for the first time';
const NOW = new Date('2026-01-01T00:01:00Z');

describe('BuildStepPage (screenshots)', () => {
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

  /** The page of step `id`, its read left open. */
  async function render(id: number) {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    await page.viewport(1140, 1000);
    const opened = await openRoute((project) => `/projects/${project.slug}/releases/builds/${id}`);
    const read = () => http.expectOne(`/release/api/projects/${opened.project.slug}/steps/${id}`);
    return { opened, read };
  }

  /** The step's request, as its doors are addressed. */
  const requestOf = (step: ReleaseStep) => ({
    qualifiedId: step.requestQualifiedId,
    projectSlug: step.projectSlug,
  });

  /** The log read of the step `step`. */
  const logOf = (step: ReleaseStep) =>
    http.expectOne(
      (request) =>
        request.url.split('?')[0] ===
        releaseUrl(requestOf(step), `/steps/${step.id}/log`).split('?')[0],
    );

  /** Step 322, next to run; its log not yet answered. */
  async function next() {
    const { opened, read } = await render(322);
    const recorded = await goldenMaster(STEPS, 'getProjectReleaseStep', 'qits-release');
    read().flush(recorded);
    await opened.settled();
    return { opened, step: recorded.step };
  }

  /** Step 104, failed: as its rerun answers it, with its stored log. */
  async function failed() {
    const { opened, read } = await render(104);
    const rerun = await goldenMaster(FAILED, 'rerunReleaseRequestStep', 'qits-release');
    // The rerun's answer carries the step as a read of it does (`{ step }`): no read of a failed
    // step alone is recorded.
    read().flush(rerun);
    await opened.settled();
    logOf(rerun.step).flush(await goldenMaster(FAILED, 'getReleaseRequestStepLog', 'qits-release'));
    await opened.settled();
    return { opened, step: rerun.step };
  }

  const fired = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  /** Answers every read the page it left for makes with a 404: that page is its own spec's. */
  async function leftFor(opened: OpenedRoute) {
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const open = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of open) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = open.length ? 0 : quiet + 1;
    }
  }

  it.each(['next', 'shell menus'])(
    'shows a step next to run, why it waits, and Cancel (%s)',
    async (picture) => {
      const { opened, step } = await next();
      const view = page.elementLocator(opened.page);
      await expect
        .element(view.getByRole('status'))
        .toMatchTextContent(`Waiting: target ${step.targetName} has 4000 of 10000 MB free`);
      await expect.element(view.getByRole('button', { name: 'Cancel' })).toBeVisible();
      // The log's first read waits for its answer: the page says so.
      await expect.element(view).toMatchTextContent('Reading the log…');
      if (picture === 'next') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('next', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'next');
      }
      http
        .match(() => true)
        .forEach((request) => request.flush(null, { status: 404, statusText: 'Not Found' }));
      await opened.settled();
    },
  );

  it('shows a failed step, how it ended, its whole log to download, and Rerun', async () => {
    const { opened } = await failed();
    const view = page.elementLocator(opened.page);
    await expect.element(view).toMatchTextContent('exit 137 · killed: out of memory');
    await expect.element(view.getByLabelText('Terminal output')).toMatchTextContent('Killed');
    await expect.element(view.getByRole('button', { name: 'Download log' })).toBeVisible();
    await expect.element(view.getByRole('button', { name: 'Rerun' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('failed', { kind: 'DATA' });
  });

  /** Step 104 of `state`, running, its tests counted so far and its log not yet answered. */
  async function counted(state: string) {
    const { opened, read } = await render(104);
    const recorded = await goldenMaster(state, 'getProjectReleaseStep', 'qits-release');
    read().flush(recorded);
    await opened.settled();
    logOf(recorded.step);
    return { opened, step: recorded.step, view: page.elementLocator(opened.page) };
  }

  it('counts a running step’s tests and names the failed ones', async () => {
    const { opened, step, view } = await counted(COUNTED_FAILED);
    await expect.element(view.getByText('1812 / ~4019, 2 failed')).toBeVisible();
    const failed = view.getByRole('region', { name: 'Failed tests' });
    for (const name of step.tests!.failedTests) {
      await expect.element(failed).toMatchTextContent(name);
    }
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('tests-failed', { kind: 'DATA' });
  });

  it('counts a running step’s tests where the total cannot be guessed', async () => {
    const { opened, view } = await counted(COUNTED_FIRST);
    await expect.element(view.getByText('1812 tests', { exact: true })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('tests-first', { kind: 'DATA' });
  });

  it('cancel-release-step cancelled: Cancel, a reason, Confirm: the step ends cancelled', async () => {
    const { opened, step } = await next();
    http
      .match(() => true)
      .forEach((request) => request.flush(null, { status: 404, statusText: 'Not Found' }));
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'Cancel' }).click();
    const recorded = await goldenMaster(STEPS, 'cancelReleaseRequestStep', 'qits-release');
    await view
      .getByRole('textbox', { name: 'Reason for cancelling this step' })
      .fill('It blocks a hotfix.');
    await view.getByRole('button', { name: 'Confirm cancel?' }).click();
    await opened.idle();
    const post = http.expectOne(releaseUrl(requestOf(step), '/steps/322/cancel'));
    expect(post.request.body).toEqual({ reason: 'It blocks a hotfix.' });
    post.flush(recorded);
    await opened.idle();
    http.expectOne(`/release/api/projects/${opened.project.slug}/steps/322`).flush(recorded);
    await opened.settled();
    expect(fired()).toEqual(['cancel-release-step:cancelled']);
    await expect.element(view).toMatchTextContent('cancelled');
    await expect.element(view.getByRole('button', { name: 'Rerun' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('cancelled', { kind: 'DATA' });
    // The ended step's log, read again from its start: nothing is recorded for it.
    logOf(step).flush(null, { status: 404, statusText: 'Not Found' });
    await opened.settled();
  });

  it('cancel-release-step refused: the service’s 409 is shown', async () => {
    const { opened, step } = await next();
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'Cancel' }).click();
    await view.getByRole('button', { name: 'Confirm cancel?' }).click();
    await opened.idle();
    const refused = await goldenMaster(FAILED, 'cancelReleaseRequestStep', 'qits-release');
    http
      .expectOne(releaseUrl(requestOf(step), '/steps/322/cancel'))
      .flush(refused, { status: 409, statusText: 'Conflict' });
    await opened.idle();
    http
      .expectOne(`/release/api/projects/${opened.project.slug}/steps/322`)
      .flush(await goldenMaster(STEPS, 'getProjectReleaseStep', 'qits-release'));
    await opened.settled();
    expect(fired()).toEqual(['cancel-release-step:refused']);
    await expect
      .element(page.elementLocator(opened.page.querySelector('[data-refusal]')!))
      .toMatchTextContent(refused.message);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('cancel-refused', { kind: 'ERROR' });
    // The log's read, still open: the step has not started, so nothing is recorded for it.
    logOf(step).flush(null, { status: 404, statusText: 'Not Found' });
    await opened.settled();
  });

  it('rerun-release-step started: Rerun runs the pipeline again and says so', async () => {
    const { opened, step } = await failed();
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'Rerun' }).click();
    await opened.idle();
    const rerun = await goldenMaster(FAILED, 'rerunReleaseRequestStep', 'qits-release');
    http.expectOne(releaseUrl(requestOf(step), '/steps/104/rerun')).flush(rerun);
    await opened.idle();
    expect(fired()).toEqual(['rerun-release-step:started']);
    expect(TestBed.inject(Router).url).toBe(`/projects/${opened.project.slug}/releases/builds/104`);
    http.expectOne(`/release/api/projects/${opened.project.slug}/steps/104`).flush(rerun);
    await opened.settled();
    await expect
      .element(page.elementLocator(opened.page.querySelector('[data-note]')!))
      .toMatchTextContent('Running again: the fold’s pipeline.');
  });

  it('rerun-release-step refused: a 409 is said in words', async () => {
    const { opened, step } = await failed();
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'Rerun' }).click();
    await opened.idle();
    http
      .expectOne(releaseUrl(requestOf(step), '/steps/104/rerun'))
      .flush(null, { status: 409, statusText: 'Conflict' });
    await opened.settled();
    expect(fired()).toEqual(['rerun-release-step:refused']);
    await expect.element(view.getByRole('alert')).toMatchTextContent('This step cannot run again');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('rerun-refused', { kind: 'ERROR' });
  });

  it('leave-release-step back: “← Builds” opens the Builds page', async () => {
    const { opened } = await failed();
    await page.elementLocator(opened.page).getByRole('link', { name: '← Builds' }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['leave-release-step:back']);
    expect(TestBed.inject(Router).url).toBe(`/projects/${opened.project.slug}/releases/builds`);
  });

  it('open-build-step-request request: the request’s id opens the request', async () => {
    const { opened } = await failed();
    await page
      .elementLocator(opened.page)
      .getByRole('link', { name: 'csa-rr-1', exact: true })
      .click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-build-step-request:request']);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/releases/requests/csa-rr-1`,
    );
  });

  it('says so when the project has no such step', async () => {
    const { opened, read } = await render(1);
    read().flush(await goldenMaster(MISSING, 'getProjectReleaseStep', 'qits-release'), {
      status: 404,
      statusText: 'Not Found',
    });
    await opened.settled();
    await expect
      .element(page.elementLocator(opened.page))
      .toMatchTextContent('No step 1 in this project.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('missing', { kind: 'NO_DATA' });
  });

  it.each(['loading', 'error'])(
    'marks the page as loading, then says it failed, with Retry (%s)',
    async (picture) => {
      const { opened, read } = await render(322);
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
        .toMatchTextContent('This build step could not be read.');
      if (picture === 'error') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('error', { kind: 'ERROR' });
      }
    },
  );
});
