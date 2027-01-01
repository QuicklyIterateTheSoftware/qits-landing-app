import { isOpenRequest } from '$core/projects/release-request-states';
import { NO_FOLD_NOTE, THREADS_NOTE } from '$core/release-requests/approval-requirements';
import { releaseUrl } from '../../../../../testing/release-url';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { onTestFinished, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { workLink } from '$core/work/work-briefs';
import { provideTestPlatformOrigins } from '../../../../../testing/platform-origins';
import { answerActingAgents } from '../../../../../testing/browser/acting-agents';
import {
  changedScreenshotsAnswer,
  pageSidesAnswer,
  screenshotSidesAnswer,
} from '../../../../../testing/browser/changed-screenshots';
import { goldenMaster } from '../../../../../testing/browser/golden-master';
import {
  answerNamedRepositories,
  answerProjectRepositories,
} from '../../../../../testing/browser/named-repositories';
import {
  openRoute,
  provideAppRoute,
  type FrameReads,
  type OpenedRoute,
} from '../../../../../testing/browser/app-route';
import {
  failedAutomationAnswer,
  movedSourceAnswer,
  noFoldCommitsAnswer,
  releaseArtifactsAnswer,
  releaseRequestAnswer,
  threadOnEarlierFoldAnswer,
  threadsByAgentsAnswer,
  type ReleaseRequestCase,
} from '../../../../../testing/browser/release-requests';
import {
  databaseChangesAnswer,
  databaseDescriptionAnswer,
  databaseTreeAnswer,
  generatedCoverageAnswer,
  manyContractChangesAnswer,
  type DatabaseCase,
} from '../../../../../testing/browser/release-reports';
import { shootShellMenus } from '../../../../../testing/browser/shell-menus';
import { shootWidth, WIDTHS } from '../../../../../testing/browser/shoot-width';
import {
  failedTestFileAnswer,
  failedTestTreeAnswer,
  passedReportAnswer,
  passedTestsAnswer,
} from '../../../../../testing/browser/test-report';
import { usageAnswer } from '../../../../../testing/browser/usage';
import { signedInAs, signOut } from '../../../../../testing/browser/signed-in-as';

/**
 * Screenshots of one release request's page inside the shell (`openRoute`). The open project is the
 * recorded one ("a project exists"); the page reads the one request through it
 * (getProjectReleaseRequest), by the reference its URL names, and every read after it by the
 * repository that answer names.
 *
 * The requests are the cases of `release-requests.ts`: qits-release's recordings, or a recorded one
 * with the fields that make a case qits-release does not record. What the page reads beside the
 * request is qits-release's recording of that read: the commits of a fold of two branches
 * ({@link FOLDED}), what the viewer may approve ({@link APPROVAL}: the recorded viewer may satisfy
 * `manual-review`, so Approve and Decline show), review threads and builds.
 *
 * The page's links are declared exits (epic qits-2000), each followed once, its trigger shown in a
 * screenshot first: on the `obsolete` case (qits-2039), the head's work item via `<qits-work-ref lazy>`
 * (`open-work-ref:opened`), "← Release requests" (`leave-release-request` `list`) and
 * the superseding request (`open-related-release-request` `supersededBy`); csa-rr-1's `next:`
 * (`queuedNext`, `frozen`), csa-rr-2's `queued behind` (`queuedBehind`, `queued`), and after Move
 * on csa-rr-1's `ticket/qits-13` the moved source's two requests (`movedFrom`, `movedTo`). Those
 * pages' other reads answer with an error ({@link shownBare}). On {@link FAILED_BUILD}, the failed
 * step's "Open step 104" (`open-request-step` `step`, qits-4008); on the Builds tab, a step chip
 * (`open-fold-step` `step`, qits-4009). The page each exit leaves for is its own spec's: its reads
 * are answered with an error (`leftFor`).
 *
 * Where a request runs and what it does there (qits-3961) is qits-release's own recording of the
 * page's read in {@link BUILDING} and {@link WAITING_FOR_MEMORY}, flushed as it is ({@link placed}).
 */

/** qits-release's request whose fold changes `package.json`, a dependency bump (qits-4848). */
const BUMPED_MANIFEST = 'a release request carrying a dependency bump';

/** qits-release's fold on a released version, cut to pages of two files, and its last page. */
const RELEASED = 'a folded release request on a released version';
const FURTHER_PAGE = 'a folded release request whose changes are read past the first page';

/** qits-release's request whose build went red at step 104, with that step's stored log. */
const FAILED_BUILD = 'a mirrored release request whose build failed';

/** qits-release's request running step 104 (build/npm test) on a node (qits-3961). */
const BUILDING = 'a mirrored release request building on release memory';

/** Its step 104 runs and counted its tests (qits-5228). */
const COUNTED = 'a release request whose running build step counted a part of its tests';
const COUNTED_FAILED = 'a release request whose running build step counted failed tests';
const COUNTED_FIRST =
  'a release request whose running build step counts the tests of its repository for the first time';
/** qits-release's request whose step 104 waits for release memory on its node (qits-3961). */
const WAITING_FOR_MEMORY = 'a mirrored release request waiting for release memory';

/** qits-release's builds of a request folded twice: two folds, a worktree's steps at each. */
const REFOLDED = 'a release request folded again after its release failed';

/** qits-release's builds of a finalized request whose release kept its fold's preparation (qits-4253). */
const KEPT = 'a finalized release request that kept the preparation of its fold';

/** qits-githost's commits, whose first one's changed files answer an opened commit. */
const COMMITS = 'a repository with a branch off main, asked for by its name';

/** qits-release's review threads of a request: one open, on lines of `src/app.go` (qits-3668). */
const THREADED = 'a release request with a review thread';

/** qits-release's empty list of review threads. */
const NO_THREADS = 'a release request named by its readable ids';

/** qits-release's fold of two branches: its commits, and the thread started on it. */
const FOLDED = 'a folded release request with two branches';

/** Branches of 3, 5 and 1 commits, the last merged into the second, under a dependency bump. */
const NESTED = 'a folded release request with a branch merged into another';

/** qits-release's request a person must approve: what the viewer may satisfy. */
const APPROVAL = 'a release request waiting for approval by a person';

/** qits-release's test reports of a request (qits-5226): newest, of an earlier commit, pruned, none. */
const REPORTED = 'a release request with a test report';
const REPORT_OUTDATED = 'a release request whose newer test report is outdated';
const REPORT_PRUNED = 'a release request whose test report was pruned';
const REPORT_NONE = 'a release request without a test report';

/** qits-release's contract changes of a request (qits-5227): one file not read, and none committed. */
const CONTRACTS_IN_PART = 'a release request whose contract changes are compared in part';
const NO_CONTRACTS = RELEASED;

/** A report in which every test passed or was skipped (`test-report.ts`): none is recorded. */
const PASSED = 'passed';

/** The recorded test that failed at `src/app/clock.spec.ts:12:5`, as the Tests tab's address. */
const FAILED_TEST = 'tests&suite=src/app/clock.spec.ts&test=shows%20%3Cb%3E12:00%3C/b%3E';

/** What the `released` case published, and the `releasedImage` case. */
const PACKAGES = ['maven', 'npm'] as const;
const IMAGE_AND_PACKAGES = ['docker', ...PACKAGES] as const;

/** The page's clock: two hours after the recordings' instants, so "2 hours ago" stays put. */
const NOW = new Date('2026-01-01T02:00:00Z');

describe('ReleaseRequestPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      // The author of the recorded review comment, who may edit it.
      providers: [
        signedInAs('a-person'),
        provideAppRoute(),
        workLink,
        provideTestPlatformOrigins(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    vi.useRealTimers();
    signOut();
    http.verify();
    await page.viewport(800, 600);
  });

  /**
   * The page of the request `name` on `tab`, with every read answered: the request, its fold's
   * commits, its automations (none recorded for these folds, so the page shows the request's
   * `automations` gate) and, once released, what it published. Comments and Changes
   * also read the review threads (qits-3668), answered as `threads` records them: none, unless named.
   */
  async function shown(
    name: ReleaseRequestCase,
    tab?: string,
    width = 1140,
    threads: string | object = NO_THREADS,
    reads: FrameReads = {},
  ) {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    const recorded = await releaseRequestAnswer(name);
    const { opened, read } = await render(recorded.request.qualifiedId, width, tab, reads);
    read.flush(recorded);
    await opened.settled();
    const at = (tail: string, query?: Record<string, string>) =>
      releaseUrl(recorded.request, tail, query);
    // Every open unreleased request reads what the viewer may approve (epic qits-1038, qits-6100).
    if (isOpenRequest(recorded.request)) {
      const eligibilityState = recorded.request.approvalRequirements.length ? APPROVAL : FOLDED;
      http
        .expectOne(at('/approval-eligibility'))
        .flush(
          await goldenMaster(
            eligibilityState,
            'getReleaseRequestApprovalEligibility',
            'qits-release',
          ),
        );
    }
    http
      .expectOne(at('/commits'))
      .flush(
        recorded.request.mergedSha
          ? await goldenMaster(FOLDED, 'listReleaseRequestCommits', 'qits-release')
          : await noFoldCommitsAnswer(),
      );
    // A build red at a step: the page opens that step's stored log.
    for (const call of http.match(at('/steps/104/log'))) {
      call.flush(await goldenMaster(FAILED_BUILD, 'getReleaseRequestStepLog', 'qits-release'));
    }
    // The Overview reads the fold's automations (qits-5158).
    for (const call of http.match(at('/automations'))) {
      call.flush(null, { status: 404, statusText: 'Not Found' });
    }
    if (tab === 'comments' || tab?.startsWith('changes')) {
      http
        .expectOne(at('/threads', { includeRead: 'true' }))
        .flush(
          typeof threads === 'string'
            ? await goldenMaster(threads, 'listReleaseRequestThreads', 'qits-release')
            : threads,
        );
    }
    if (recorded.request.version) {
      http
        .expectOne(at('/artifacts'))
        .flush(
          await releaseArtifactsAnswer(name === 'releasedImage' ? IMAGE_AND_PACKAGES : PACKAGES),
        );
    }
    await opened.settled();
    await answerNamedRepositories(http);
    await opened.settled();
    // Tall enough for the whole page, so the screenshot holds all of it.
    await page.viewport(width, 2400);
    return { opened, element: opened.page, view: page.elementLocator(opened.page) };
  }

  /**
   * The page for `ref` (a logical id: an old link's uuid is replaced before the page opens,
   * `releaseRequestIdToQualifiedId`) inside the shell, `width` wide (the page's 900px plus the
   * sidebar); `settled()` also answers the repositories of the request's project; `read` is its read of the request, still
   * open.
   */
  async function render(ref: string, width = 1140, tab?: string, reads: FrameReads = {}) {
    await page.viewport(width, 700);
    const route = await openRoute(
      `/releases/requests/${encodeURIComponent(ref)}` + (tab ? `?tab=${tab}` : ''),
      reads,
    );
    // The page reads the repositories of the request's project once the request names it.
    const opened: OpenedRoute = Object.create(route, {
      settled: {
        value: async () => {
          await route.settled();
          if (await answerProjectRepositories(http)) await route.settled();
        },
      },
    });
    const read = http.expectOne(`/release/api/release-requests/${ref}`);
    return { opened, element: opened.page, read };
  }

  /**
   * The page of the request `name`, the reads that follow its own (the fold's commits, its
   * automations, …) answered with a 404.
   */
  async function shownBare(name: ReleaseRequestCase, tab?: string) {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    const answer = await releaseRequestAnswer(name);
    const { opened, read } = await render(answer.request.qualifiedId, 1140, tab);
    read.flush(answer);
    for (let round = 0; round < 3; round++) {
      await opened.settled();
      for (const call of http.match(
        (r) =>
          r.url.startsWith('/projects/api/repositories/') ||
          r.url.startsWith('/release/api/repositories/'),
      )) {
        call.flush(null, { status: 404, statusText: 'Not Found' });
      }
    }
    await opened.settled();
    await page.viewport(1140, 1600);
    return { opened, view: page.elementLocator(opened.page) };
  }

  /**
   * Lets the navigation an exit started finish, and answers every read the page it left for makes
   * with a 404 (an error answer is only a status): that page is its own spec's (`idle()`, not
   * `settled()`, qits-2056). Answers in rounds, until a round leaves nothing open.
   */
  async function leftFor(opened: OpenedRoute) {
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const open = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of open) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = open.length ? 0 : quiet + 1;
    }
  }

  /** The outcomes recorded so far, as `interaction:outcome`. */
  const fired = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  /** The router's URL once the exit's navigation is done. */
  const url = () => TestBed.inject(Router).url;

  it('shows an obsolete request: its work item and the request that superseded it', async () => {
    const { opened, view } = await shownBare('obsolete');
    await expect.element(view.getByRole('button', { name: 'qits-12', exact: true })).toBeVisible();
    await expect
      .element(view.getByRole('link', { name: 'Open the request that superseded it' }))
      .toBeVisible();
    await expect.element(view.getByRole('link', { name: '← Release requests' })).toBeVisible();
    await expect
      .element(view.getByRole('link', { name: '← Release requests' }))
      .not.toHaveAttribute('aria-current');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('obsolete', { kind: 'DATA' });
  });

  it('opens each shell menu over an obsolete request', async () => {
    const { opened } = await shownBare('obsolete');
    await shootShellMenus(opened, 'obsolete');
  });

  it('open-work-ref opened: the head’s work item opens its page via the popover', async () => {
    const { opened, view } = await shownBare('obsolete');
    await view.getByRole('button', { name: 'qits-12', exact: true }).click();
    await commands.parkPointer();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('work-item-popover-open', {
        kind: 'DATA',
        viewports: ['DESKTOP'],
        reason: 'work-ref popover layout is covered in work-ref.browser.spec.ts',
      });
    await view.getByRole('tooltip').getByRole('link', { name: 'qits-12', exact: true }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-work-ref:opened']);
    expect(url()).toBe('/work/detail/qits-12');
  });

  it('leave-release-request list: “← Release requests” opens the list', async () => {
    const { opened, view } = await shownBare('obsolete');
    await view.getByRole('link', { name: '← Release requests' }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['leave-release-request:list']);
    expect(url()).toBe('/releases/requests');
  });

  it('open-request-builds request: “Builds page” opens the project’s builds of this request', async () => {
    const recorded = await releaseRequestAnswer('obsolete');
    const { opened, view } = await shownBare('obsolete');
    await view.getByRole('link', { name: 'Builds page', exact: true }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-request-builds:request']);
    expect(url()).toBe(`/releases/builds?request=${recorded.request.qualifiedId}`);
  });

  it('open-related-release-request supersededBy: opens the request that took it over', async () => {
    const recorded = await releaseRequestAnswer('obsolete');
    const { opened, view } = await shownBare('obsolete');
    await view.getByRole('link', { name: 'Open the request that superseded it' }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-related-release-request:supersededBy']);
    expect(url()).toBe(`/releases/requests/${recorded.request.supersededByQualifiedId}`);
  });

  /**
   * The request {@link FAILED_BUILD} records (qits-4008): its build red at step 104, whose
   * stored log the page reads and opens. The reads it does not record answer with a 404.
   */
  async function failedBuild() {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    const recorded = await releaseRequestAnswer('rejected');
    const { qualifiedId } = recorded.request;
    const { opened, read } = await render(qualifiedId);
    read.flush(recorded);
    const log = releaseUrl(recorded.request, '/steps/104/log');
    for (let round = 0; round < 3; round++) {
      await opened.settled();
      for (const call of http.match(() => true)) {
        if (call.request.url === log) {
          call.flush(await goldenMaster(FAILED_BUILD, 'getReleaseRequestStepLog', 'qits-release'));
        } else call.flush(null, { status: 404, statusText: 'Not Found' });
      }
    }
    await opened.settled();
    await page.viewport(1140, 1600);
    return { opened, view: page.elementLocator(opened.page) };
  }

  it('opens the failed step’s terminal output on a red build, the step a link', async () => {
    const { opened, view } = await failedBuild();
    await expect.element(view.getByText('Output of the failed step')).toBeVisible();
    await expect.element(view.getByLabelText('Terminal output')).toMatchTextContent('Killed');
    await expect.element(view.getByRole('link', { name: 'Open step 104' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('failed-step', { kind: 'DATA' });
  });

  it('open-request-step step: “Open step 104” opens the step’s page', async () => {
    const { opened, view } = await failedBuild();
    await view.getByRole('link', { name: 'Open step 104' }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-request-step:step']);
    expect(url()).toBe(`/releases/builds/104`);
  });

  /**
   * Where the request runs and what it does there (qits-3961, its `placement`): `state`'s own
   * recording of the page's read (getProjectReleaseRequest, by the logical id), as it is. The reads
   * it does not record answer with a 404.
   */
  async function placed(state: string) {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    const recorded = await goldenMaster(state, 'getReleaseRequestByRef', 'qits-release');
    const { opened, read } = await render(recorded.request.qualifiedId);
    read.flush(recorded);
    for (let round = 0; round < 3; round++) {
      await opened.settled();
      for (const call of http.match(() => true)) {
        call.flush(null, { status: 404, statusText: 'Not Found' });
      }
    }
    await opened.settled();
    await page.viewport(1140, 1600);
    const { node } = recorded.request.placement;
    expect(node).toBeTruthy();
    return { opened, node, view: page.elementLocator(opened.page), element: opened.page };
  }

  it('shows the node a request runs on and the step it runs, a link to that step', async () => {
    const { opened, node, view, element } = await placed(BUILDING);
    expect(element.querySelector('[data-node]')?.textContent?.trim()).toBe(node);
    const now = element.querySelector<HTMLAnchorElement>('a[data-now]');
    expect(now?.textContent?.trim()).toMatch(/^runs build\/npm test/);
    expect(now?.getAttribute('href')).toBe(`/releases/builds/104`);
    await expect.element(view.getByRole('link', { name: /^runs build\/npm test/ })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('placement-running', { kind: 'DATA' });
  });

  // The tests that step ran so far (qits-5228): against a guess, with failures, without a guess.
  it.each([
    ['tests', COUNTED, '1812 / ~4019'],
    ['tests-failed', COUNTED_FAILED, '1812 / ~4019, 2 failed'],
    ['tests-first', COUNTED_FIRST, '1812 tests'],
  ])('counts the tests of the step a request runs (%s)', async (picture, state, count) => {
    const { opened, element } = await placed(state);
    const placement = page.elementLocator(element.querySelector('[data-placement]')!);
    await expect.element(placement.getByText(count, { exact: true })).toBeVisible();
    if (picture === 'tests') {
      await expect
        .element(page.elementLocator(opened.frame))
        .toMatchScreenshot('placement-tests', { kind: 'DATA' });
    }
    if (picture === 'tests-failed') {
      await expect
        .element(page.elementLocator(opened.frame))
        .toMatchScreenshot('placement-tests-failed', { kind: 'DATA' });
    }
    if (picture === 'tests-first') {
      await expect
        .element(page.elementLocator(opened.frame))
        .toMatchScreenshot('placement-tests-first', { kind: 'DATA' });
    }
  });

  it('shows the node a request waits on and what it waits for', async () => {
    const { opened, node, view, element } = await placed(WAITING_FOR_MEMORY);
    expect(element.querySelector('[data-node]')?.textContent?.trim()).toBe(node);
    // Waiting, it is no link: no step runs.
    expect(element.querySelector('a[data-now]')).toBeNull();
    expect(element.querySelector('[data-now]')?.textContent?.trim()).toBe(
      `waits for memory on ${node}`,
    );
    await expect.element(view.getByText(`waits for memory on ${node}`)).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('placement-waiting', { kind: 'DATA' });
  });

  /** The Builds tab of the request awaiting approval, its builds qits-release's in `builds`. */
  async function buildsTab(builds = REFOLDED) {
    const recorded = await releaseRequestAnswer('awaitingApproval');
    const { opened, view } = await shown('awaitingApproval', 'builds');
    http
      .expectOne(releaseUrl(recorded.request, '/builds'))
      .flush(await goldenMaster(builds, 'getReleaseRequestBuilds', 'qits-release'));
    await opened.settled();
    return { opened, view };
  }

  it('lists each fold’s worktrees by purpose on the Builds tab, each step a link', async () => {
    const { opened, view } = await buildsTab();
    await expect.element(view.getByText('1 worktree').first()).toBeVisible();
    await expect.element(view.getByTitle('Step 102: its terminal output')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('builds-worktrees', { kind: 'DATA' });
  });

  it('says a release kept its fold’s preparation, the kept step behind its line', async () => {
    const { opened, view } = await buildsTab(KEPT);
    await expect
      .element(view.getByText('Works in the fold build’s folder, so nothing is prepared twice.'))
      .toBeVisible();
    const kept = view.getByText('1 step kept from the fold build');
    await expect.element(kept).toBeVisible();
    await kept.click();
    await expect.element(view.getByText('Kept: prepared at fold')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('builds-kept', { kind: 'DATA' });
  });

  it('open-fold-step step: a step chip on the Builds tab opens the step’s page', async () => {
    const { opened, view } = await buildsTab();
    await view.getByTitle('Step 102: its terminal output').click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-fold-step:step']);
    expect(url()).toBe(`/releases/builds/102`);
  });

  it('shows a request rejected by its build, the Build gate saying why', async () => {
    const { opened, view } = await shown('rejected');
    await expect
      .element(view)
      .toMatchTextContent(
        /Build.*failed \(MEMORY\): build\/npm test failed: The kernel stopped the step: it used more than 2048 MB\./,
      );
    await expect.element(view).not.toMatchTextContent('[object Object]');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('rejected', { kind: 'DATA' });
  });

  it('links the request queued behind a frozen one', async () => {
    const { opened, view } = await shownBare('frozen');
    await expect.element(view).toMatchTextContent('next: csa-rr-2');
    await expect.element(view.getByRole('button', { name: 'csa-rr-2', exact: true })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('frozen', { kind: 'DATA' });
  });

  it('open-related-release-request queuedNext: “next:” opens the request queued behind', async () => {
    const { opened, view } = await shownBare('frozen');
    const preview = await releaseRequestAnswer('queued');
    await view.getByRole('button', { name: 'csa-rr-2', exact: true }).click();
    await expect
      .poll(() =>
        http.match('/release/api/release-requests/csa-rr-2').map((call) => call.flush(preview)),
      )
      .toHaveLength(1);
    await opened.settled();
    const tooltip = view.getByRole('tooltip');
    await expect.element(tooltip).toBeVisible();
    await expect.element(page.elementLocator(opened.frame)).toMatchScreenshot('queued-next-open', {
      kind: 'DATA',
      viewports: ['DESKTOP'],
      reason: "the popover's widths are release-request-ref.browser.spec.ts's",
    });
    await tooltip.getByRole('link', { name: 'csa-rr-2', exact: true }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-related-release-request:queuedNext']);
    expect(url()).toBe(`/releases/requests/csa-rr-2`);
  });

  it('links the request a queued one waits behind', async () => {
    const { opened, view } = await shownBare('queued');
    await expect.element(view).toMatchTextContent('queued behind csa-rr-1');
    await expect.element(view.getByRole('button', { name: 'csa-rr-1', exact: true })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('queued', { kind: 'DATA' });
  });

  it('open-related-release-request queuedBehind: “queued behind” opens the request ahead', async () => {
    const { opened, view } = await shownBare('queued');
    const preview = await releaseRequestAnswer('frozen');
    await view.getByRole('button', { name: 'csa-rr-1', exact: true }).click();
    await expect
      .poll(() =>
        http.match('/release/api/release-requests/csa-rr-1').map((call) => call.flush(preview)),
      )
      .toHaveLength(1);
    await opened.settled();
    const tooltip = view.getByRole('tooltip');
    await expect.element(tooltip).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('queued-behind-open', {
        kind: 'DATA',
        viewports: ['DESKTOP'],
        reason: "the popover's widths are release-request-ref.browser.spec.ts's",
      });
    await tooltip.getByRole('link', { name: 'csa-rr-1', exact: true }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-related-release-request:queuedBehind']);
    expect(url()).toBe(`/releases/requests/csa-rr-1`);
  });

  it('ask-move-release-source asked: Move to next request asks for the reason', async () => {
    const { opened, view } = await shown('folded', 'commits');
    const move = view.getByRole('button', { name: 'Move to next request', exact: true }).first();
    (move.element() as HTMLElement).click();
    await commands.parkPointer();
    await opened.settled();
    expect(fired()).toEqual(['ask-move-release-source:asked']);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('move-asked', { kind: 'DATA' });
  });

  /**
   * csa-rr-1 on its Commits tab, `ticket/qits-13` moved to the next request (its recorded move
   * csa-rr-1 → csa-rr-2), then its Overview, where
   * the moved source lists both requests. The fold's reads answer with an error, so the Commits
   * tab's veil lies over the sources: the buttons are pressed on the element itself.
   */
  async function moved() {
    const { opened, view } = await shownBare('frozen', 'commits');
    const request = (await releaseRequestAnswer('frozen')).request;
    const press = (name: string) =>
      (view.getByRole('button', { name, exact: true }).first().element() as HTMLElement).click();
    press('Move to next request');
    await opened.settled();
    await view
      .getByRole('textbox', { name: 'Reason for moving ticket/qits-13 to the next request' })
      .fill('It waits for its migration to be reviewed.');
    await opened.settled();
    // The lane's own Move: the page's actions hold another, the request's (qits-3964).
    const lane = view
      .element()
      .querySelector<HTMLElement>(
        'app-release-lane-header:has([aria-label^="Reason for moving"])',
      )!;
    (
      page
        .elementLocator(lane)
        .getByRole('button', { name: 'Move', exact: true })
        .element() as HTMLElement
    ).click();
    await opened.settled();
    http.expectOne(releaseUrl(request, '/sources/move')).flush(await movedSourceAnswer());
    for (let round = 0; round < 3; round++) {
      await opened.settled();
      for (const call of http.match(
        (r) =>
          r.url.startsWith('/projects/api/repositories/') ||
          r.url.startsWith('/release/api/repositories/'),
      )) {
        call.flush(null, { status: 404, statusText: 'Not Found' });
      }
    }
    await view
      .getByRole('navigation', { name: 'Release request views' })
      .getByRole('link', { name: /Overview/ })
      .click();
    await opened.settled();
    http
      .expectOne(releaseUrl(request, '/automations'))
      .flush(null, { status: 404, statusText: 'Not Found' });
    await opened.settled();
    const moves = view.getByRole('region', { name: 'Moved sources' });
    return { opened, view, moves };
  }

  it('lists a moved source with the request it left and the one it joined', async () => {
    const { opened, moves } = await moved();
    await expect.element(moves).toMatchTextContent('ticket/qits-13');
    await expect
      .element(moves.getByRole('button', { name: 'csa-rr-1', exact: true }))
      .toBeVisible();
    await expect
      .element(moves.getByRole('button', { name: 'csa-rr-2', exact: true }))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('moved', { kind: 'DATA' });
  });

  it('open-related-release-request movedFrom: a move’s first request opens', async () => {
    const { opened, moves } = await moved();
    const preview = await releaseRequestAnswer('frozen');
    await moves.getByRole('button', { name: 'csa-rr-1', exact: true }).click();
    await expect
      .poll(() =>
        http.match('/release/api/release-requests/csa-rr-1').map((call) => call.flush(preview)),
      )
      .toHaveLength(1);
    await opened.settled();
    const tooltip = moves.getByRole('tooltip');
    await expect.element(tooltip).toBeVisible();
    await expect.element(page.elementLocator(opened.frame)).toMatchScreenshot('moved-from-open', {
      kind: 'DATA',
      viewports: ['DESKTOP'],
      reason: "the popover's widths are release-request-ref.browser.spec.ts's",
    });
    await tooltip.getByRole('link', { name: 'csa-rr-1', exact: true }).click();
    await leftFor(opened);
    expect(fired()).toEqual([
      'ask-move-release-source:asked',
      'open-related-release-request:movedFrom',
    ]);
    expect(url()).toBe(`/releases/requests/csa-rr-1`);
  });

  it('open-related-release-request movedTo: a move’s second request opens', async () => {
    const { opened, moves } = await moved();
    const preview = await releaseRequestAnswer('queued');
    await moves.getByRole('button', { name: 'csa-rr-2', exact: true }).click();
    await expect
      .poll(() =>
        http.match('/release/api/release-requests/csa-rr-2').map((call) => call.flush(preview)),
      )
      .toHaveLength(1);
    await opened.settled();
    const tooltip = moves.getByRole('tooltip');
    await expect.element(tooltip).toBeVisible();
    await expect.element(page.elementLocator(opened.frame)).toMatchScreenshot('moved-to-open', {
      kind: 'DATA',
      viewports: ['DESKTOP'],
      reason: "the popover's widths are release-request-ref.browser.spec.ts's",
    });
    await tooltip.getByRole('link', { name: 'csa-rr-2', exact: true }).click();
    await leftFor(opened);
    expect(fired()).toEqual([
      'ask-move-release-source:asked',
      'open-related-release-request:movedTo',
    ]);
    expect(url()).toBe(`/releases/requests/csa-rr-2`);
  });

  it.each(['loading', 'error'])(
    'marks the request as loading, then says it could not be read, with Retry (%s)',
    async (picture) => {
      const recorded = await releaseRequestAnswer('awaitingApproval');
      const { opened, element, read } = await render(recorded.request.qualifiedId);
      const view = page.elementLocator(element);
      await expect.element(view.getByRole('img', { name: 'Loading' })).toBeVisible();
      if (picture === 'loading') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('loading', { kind: 'PENDING' });
      }
      read.flush(null, { status: 500, statusText: 'Server Error' });
      await opened.settled();
      await expect
        .element(view.getByRole('alert'))
        .toMatchTextContent('This release request could not be read.');
      await expect.element(view.getByRole('button', { name: 'Retry' })).toBeVisible();
      if (picture === 'error') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('error', { kind: 'ERROR' });
      }
    },
  );

  it('reads the request again on Retry', async () => {
    const recorded = await releaseRequestAnswer('awaitingApproval');
    const ref = recorded.request.qualifiedId;
    const { opened, element, read } = await render(ref);
    read.flush(null, { status: 500, statusText: 'Server Error' });
    await opened.settled();
    const view = page.elementLocator(element);
    await view.getByRole('button', { name: 'Retry' }).click();
    await opened.settled();
    http.expectOne((r) => r.url.endsWith(`/release-requests/${ref}`)).flush(recorded);
    await opened.settled();
    await expect.element(view.getByRole('heading', { level: 1 })).toMatchTextContent('qits-12');
    expect(element.querySelector('ui-load-failure')?.classList.contains('hidden')).toBe(true);
    // The reads after it answer with errors: only the request is this spec's subject.
    for (let round = 0; round < 3; round++) {
      for (const call of http.match(() => true)) {
        call.flush(null, { status: 500, statusText: 'Server Error' });
      }
      await opened.settled();
    }
  });

  it('says so when the project has no such request', async () => {
    const { opened, element, read } = await render('no-such-request');
    read.flush(null, { status: 404, statusText: 'Not Found' });
    await opened.settled();
    const view = page.elementLocator(element);
    await expect.element(view).toMatchTextContent('There is no release request no-such-request.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('not-found', { kind: 'ERROR' });
  });

  it('draws a request’s fold as a branch graph under its sources', async () => {
    const { opened, element } = await shown('folded', 'commits');
    const graph = page.elementLocator(element).getByRole('region', {
      name: 'What this release folds in',
    });
    await expect.element(graph).toMatchTextContent('ticket/qits-13');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('refolded-graph', { kind: 'DATA' });
  });

  /** The Commits tab of a request with a branch merged into another. */
  async function nested() {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    const recorded = await goldenMaster(NESTED, 'getReleaseRequestByRef', 'qits-release');
    const { opened, element, read } = await render(recorded.request.qualifiedId, 1140, 'commits');
    read.flush(recorded);
    await opened.settled();
    const at = (tail: string) => releaseUrl(recorded.request, tail);
    if (isOpenRequest(recorded.request)) {
      http
        .expectOne(at('/approval-eligibility'))
        .flush(await goldenMaster(FOLDED, 'getReleaseRequestApprovalEligibility', 'qits-release'));
    }
    http
      .expectOne(at('/commits'))
      .flush(await goldenMaster(NESTED, 'listReleaseRequestCommits', 'qits-release'));
    for (const call of http.match(at('/automations'))) {
      call.flush(await goldenMaster(NESTED, 'listReleaseRequestAutomations', 'qits-release'));
    }
    await opened.settled();
    await answerNamedRepositories(http);
    await opened.settled();
    await page.viewport(1140, 2400);
    const graph = page.elementLocator(element).getByRole('region', {
      name: 'What this release folds in',
    });
    for (const branch of ['ticket/qits-12', 'ticket/qits-13', 'ticket/qits-14']) {
      await expect.element(graph).toMatchTextContent(branch);
    }
    return { opened, graph };
  }

  it.each(WIDTHS)(
    'draws a branch merged into another under that one, each with its own commits (%s)',
    async (width) => {
      const { opened } = await nested();
      await shootWidth(opened.frame, 'nested-branches', width);
    },
  );

  it.each(WIDTHS)(
    'opens the rest of a branch with more commits than its box shows at first (%s)',
    async (width) => {
      const { opened, graph } = await nested();
      const older = graph.getByRole('button', { name: '1 older commit' });
      await older.click();
      await commands.parkPointer();
      await opened.settled();
      await expect.element(graph).toMatchTextContent('feat(qits-13): add the table of bookings');
      await shootWidth(opened.frame, 'nested-branches-whole', width);
    },
  );

  it.each(WIDTHS)('opens a commit of the fold to the files it changed (%s)', async (width) => {
    const { opened, view } = await shown('folded', 'commits');
    const commit = view.getByRole('button', { name: /a commit on ticket\/qits-13/ });
    await commit.click();
    await commands.parkPointer();
    await opened.idle();
    http
      .expectOne((r) => /\/commits\/[0-9a-f]+\/changes/.test(r.url))
      .flush(await goldenMaster(COMMITS, 'listCommitChanges', 'qits-githost'));
    await opened.idle();
    http
      .expectOne((r) => /\/commits\/[0-9a-f]+\/diff/.test(r.url))
      .flush(await goldenMaster(COMMITS, 'getCommitFileDiff', 'qits-githost'));
    await opened.settled();
    await expect.element(commit).toHaveAttribute('aria-expanded', 'true');
    await shootWidth(opened.frame, 'commit-open', width);
  });

  it('shows a pending request: head, facts and its lifecycle', async () => {
    const { opened, view } = await shown('awaitingApproval');
    // The head names what the request carries (qits-1673), its sources but `main`, and who asked
    // for it, its participants.
    await expect.element(view.getByRole('heading', { level: 1 })).toMatchTextContent('qits-12');
    await expect.element(view).toMatchTextContent('asked by a-person');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('pending', { kind: 'DATA' });
  });

  it('offers top-right Approve group (Commit / Request) toggles and lifecycle Decline while a person must approve', async () => {
    const { view } = await shown('awaitingApproval');
    const approveGroup = view.getByRole('group', { name: 'Approve' });
    // The requirement line, lifecycle Decline without radios, and header Approve action group.
    await expect.element(view).toMatchTextContent('asks a person to review every release');
    await expect.element(approveGroup).toBeVisible();
    await expect
      .element(approveGroup.getByRole('button', { name: 'Commit' }))
      .toHaveAttribute('aria-pressed', 'false');
    await expect
      .element(approveGroup.getByRole('button', { name: 'Request' }))
      .toHaveAttribute('aria-pressed', 'false');
    await expect.element(view.getByRole('button', { name: 'Decline release' })).toBeVisible();
    expect(view.getByRole('button', { name: 'Approve release' }).elements()).toHaveLength(0);
    expect(view.getByRole('radio').elements()).toHaveLength(0);
  });

  it('pre-approves a folded request without open requirements from the header', async () => {
    const { request } = await releaseRequestAnswer('folded');
    const { opened, view } = await shown('folded');
    const approveGroup = view.getByRole('group', { name: 'Approve' });
    const foldBtn = approveGroup.getByRole('button', { name: 'Commit' });
    const reqBtn = approveGroup.getByRole('button', { name: 'Request' });
    await expect.element(foldBtn).toHaveAttribute('aria-pressed', 'false');
    await foldBtn.click();
    await commands.parkPointer();
    const call = http.expectOne(releaseUrl(request, '/approve'));
    expect(call.request.method).toBe('POST');
    expect(call.request.body).toEqual({ mergedSha: request.mergedSha, kind: 'SHA' });
    call.flush(await releaseRequestAnswer('preApproved', 'approveReleaseRequest'));
    await opened.settled();
    await expect.element(foldBtn).toHaveAttribute('aria-pressed', 'true');
    expect(reqBtn.elements()).toHaveLength(0);
  });

  it('toggles fold approval hiding Request and revokes to restore both', async () => {
    const { request } = await releaseRequestAnswer('awaitingApproval');
    const { opened, view } = await shown('awaitingApproval');
    const approveGroup = view.getByRole('group', { name: 'Approve' });
    const foldBtn = approveGroup.getByRole('button', { name: 'Commit' });
    const reqBtn = approveGroup.getByRole('button', { name: 'Request' });

    // Approve commit: hides Request
    await foldBtn.click();
    await commands.parkPointer();
    const shaCall = http.expectOne(releaseUrl(request, '/approve'));
    expect(shaCall.request.method).toBe('POST');
    expect(shaCall.request.body).toEqual({ mergedSha: request.mergedSha, kind: 'SHA' });
    shaCall.flush(await releaseRequestAnswer('foldApproved', 'approveReleaseRequest'));
    await opened.settled();
    await expect.element(foldBtn).toHaveAttribute('aria-pressed', 'true');
    expect(reqBtn.elements()).toHaveLength(0);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('fold-approved', { kind: 'DATA' });

    // Single-click revoke Commit restores both buttons unapproved
    await foldBtn.click();
    await commands.parkPointer();
    const revokeFoldCall = http.expectOne(releaseUrl(request, '/approve'));
    expect(revokeFoldCall.request.method).toBe('DELETE');
    revokeFoldCall.flush(
      await releaseRequestAnswer('approvalRevoked', 'revokeReleaseRequestApproval'),
    );
    await opened.settled();
    await expect.element(foldBtn).toHaveAttribute('aria-pressed', 'false');
    await expect.element(reqBtn).toHaveAttribute('aria-pressed', 'false');
  });

  it('approves whole request hiding Commit and revokes to restore both', async () => {
    const { request } = await releaseRequestAnswer('awaitingApproval');
    const { opened, view } = await shown('awaitingApproval');
    const approveGroup = view.getByRole('group', { name: 'Approve' });
    const foldBtn = approveGroup.getByRole('button', { name: 'Commit' });
    const reqBtn = approveGroup.getByRole('button', { name: 'Request' });

    // Approve whole request: hides Commit
    await reqBtn.click();
    await commands.parkPointer();
    const reqCall = http.expectOne(releaseUrl(request, '/approve'));
    expect(reqCall.request.method).toBe('POST');
    expect(reqCall.request.body).toEqual({ mergedSha: request.mergedSha, kind: 'REQUEST' });
    reqCall.flush(await releaseRequestAnswer('requestApproved', 'approveReleaseRequest'));
    await opened.settled();
    expect(foldBtn.elements()).toHaveLength(0);
    await expect.element(reqBtn).toHaveAttribute('aria-pressed', 'true');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('request-approved', { kind: 'DATA' });

    // Single-click revoke Request restores both buttons unapproved
    await reqBtn.click();
    await commands.parkPointer();
    const revokeReqCall = http.expectOne(releaseUrl(request, '/approve'));
    expect(revokeReqCall.request.method).toBe('DELETE');
    revokeReqCall.flush(
      await releaseRequestAnswer('approvalRevoked', 'revokeReleaseRequestApproval'),
    );
    await opened.settled();
    await expect.element(foldBtn).toHaveAttribute('aria-pressed', 'false');
    await expect.element(reqBtn).toHaveAttribute('aria-pressed', 'false');
  });

  it('disables header approve buttons with reason when fold SHA is absent or threads are unresolved', async () => {
    const { view: conflictedView } = await shown('conflicted');
    const approveGroup = conflictedView.getByRole('group', { name: 'Approve' });
    await expect.element(approveGroup.getByRole('button', { name: 'Commit' })).toBeDisabled();
    await expect
      .element(approveGroup.getByRole('button', { name: 'Commit' }))
      .toHaveAttribute('title', NO_FOLD_NOTE);
    await expect.element(approveGroup.getByRole('button', { name: 'Request' })).toBeDisabled();
  });

  it('disables header approve buttons with reason while a review thread is unresolved', async () => {
    const { view } = await shown('unresolvedThread');
    const approveGroup = view.getByRole('group', { name: 'Approve' });
    await expect.element(approveGroup.getByRole('button', { name: 'Commit' })).toBeDisabled();
    await expect
      .element(approveGroup.getByRole('button', { name: 'Commit' }))
      .toHaveAttribute('title', THREADS_NOTE);
    await expect.element(approveGroup.getByRole('button', { name: 'Request' })).toBeDisabled();
  });

  // qits-3087: the deploy hold, switched on with a reason before the request releases.
  it.each(WIDTHS)(
    'set-release-deploy-hold: holds a pending request’s deploy, saying why (%s)',
    async (width) => {
      const { opened, view } = await shown('awaitingApproval');
      const hold = view.getByRole('region', { name: 'Deploy hold' });
      const sent = await releaseRequestAnswer('deployHeld', 'setReleaseRequestDeployHold');
      const { request } = await releaseRequestAnswer('awaitingApproval');
      await hold
        .getByRole('textbox', { name: 'Reason for switching the deploy hold' })
        .fill('Hold it for the maintenance window.');
      await hold.getByRole('checkbox', { name: 'Manual deployment' }).click();
      const call = http.expectOne(releaseUrl(request, '/deploy-hold'));
      expect(call.request.body).toEqual({
        hold: true,
        reason: 'Hold it for the maintenance window.',
      });
      call.flush(sent);
      await opened.settled();
      await expect.element(hold).toMatchTextContent(/switched on by a-person/);
      await shootWidth(opened.frame, 'deploy-held', width);
    },
  );

  it.each(WIDTHS)(
    'set-release-deploy-hold: shows who held a deploy and why, and lets it go (%s)',
    async (width) => {
      const { request } = await releaseRequestAnswer('deployHeld');
      const { opened, view } = await shownBare('deployHeld');
      const hold = view.getByRole('region', { name: 'Deploy hold' });
      await expect.element(hold).toMatchTextContent(/switched on by a-person/);
      await expect.element(hold).toMatchTextContent('Hold it for the maintenance window.');
      await shootWidth(opened.frame, 'deploy-hold-on', width);
      await hold.getByRole('checkbox', { name: 'Manual deployment' }).click();
      const call = http.expectOne(releaseUrl(request, '/deploy-hold'));
      expect(call.request.body).toEqual({ hold: false });
      call.flush(await releaseRequestAnswer('deployLetGo', 'setReleaseRequestDeployHold'));
      await opened.settled();
      for (const open of http.match(
        (r) =>
          r.url.startsWith('/projects/api/repositories/') ||
          r.url.startsWith('/release/api/repositories/'),
      )) {
        open.flush(null, { status: 404, statusText: 'Not Found' });
      }
      await opened.settled();
      await expect.element(hold).toMatchTextContent(/switched off by a-person/);
    },
  );

  it('names the agents that asked, moved a source, approved and hold the deploy', async () => {
    const { opened, view } = await shown('byAgents');
    await answerActingAgents(http);
    await opened.settled();
    const triggers = view.getByRole('button', { name: 'developer', exact: true });
    // Asked, approved, satisfied the requirement, holds the deploy.
    expect(triggers.elements()).toHaveLength(4);
    expect(
      view.getByRole('button', { name: "contract-00000001-9's agent", exact: true }).elements(),
    ).toHaveLength(2);
    await expect.element(view).not.toMatchTextContent('tok-');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('by-agents', { kind: 'DATA' });
  });

  it('opens an Agent InfoCard popover for an acting agent', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-01T00:05:00Z') });
    onTestFinished(() => void vi.useRealTimers());
    const { opened, view } = await shown('byAgents');
    await answerActingAgents(http);
    await opened.settled();
    await view.getByRole('button', { name: 'developer', exact: true }).first().click();
    await opened.settled();
    await answerActingAgents(http, ['standing']);
    await opened.settled();
    await expect.element(view.getByRole('group', { name: 'developer', exact: true })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('agent-popover', { kind: 'DATA' });
  });

  it('shows each source branch’s owner top-right in the lane header and opens the Agent InfoCard popover inside ui-branch-boxes (qits-6176)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-01T00:05:00Z') });
    onTestFinished(() => void vi.useRealTimers());
    const { opened, element } = await shown('byAgents', 'commits');
    await answerActingAgents(http);
    await opened.settled();

    const graph = element.querySelector<HTMLElement>('[aria-labelledby="folds-in"]')!;
    const ticket12Box = graph.querySelector<HTMLElement>('section[data-branch="ticket/qits-12"]')!;
    const ticket13Box = graph.querySelector<HTMLElement>('section[data-branch="ticket/qits-13"]')!;
    const mainBox = graph.querySelector<HTMLElement>('section[data-branch="main"]')!;
    const backingBox = graph.querySelector<HTMLElement>('section[data-branch^="rel/"]')!;

    expect(backingBox.querySelector('[data-source-owner]')).toBeNull();

    const mainOwner = mainBox.querySelector<HTMLElement>('[data-source-owner]')!;
    expect(mainOwner.textContent?.trim()).toBe('a-person');
    expect(mainOwner.getAttribute('title')).toBe('a-person');

    const owner12 = ticket12Box.querySelector<HTMLElement>('[data-source-owner]')!;
    const branch12 = ticket12Box.querySelector<HTMLElement>('app-release-lane-header p')!;
    expect(owner12.getAttribute('title')).toBeNull();
    expect(owner12.textContent?.trim()).toBe('developer');
    expect(ticket13Box.querySelector('[data-source-owner]')?.textContent?.trim()).toBe(
      "contract-00000001-9's agent",
    );
    expect(graph.textContent).not.toContain('tok-');

    const branchRect = branch12.getBoundingClientRect();
    const ownerRect = owner12.getBoundingClientRect();
    expect(ownerRect.width).toBeGreaterThan(0);
    expect(ownerRect.left).toBeGreaterThanOrEqual(branchRect.right - 1);
    expect(Math.abs(ownerRect.top - branchRect.top)).toBeLessThan(8);

    const trigger = page
      .elementLocator(owner12)
      .getByRole('button', { name: 'developer', exact: true });
    await expect.element(trigger).toBeVisible();
    await trigger.click();
    await opened.settled();
    await answerActingAgents(http, ['standing']);
    await opened.settled();

    const popover = page
      .elementLocator(ticket12Box)
      .getByRole('group', { name: 'developer', exact: true });
    await expect.element(popover).toBeVisible();
    await expect.element(popover).toMatchTextContent('Claude Code');
  });

  it('counts the commits its fold brought in on the Commits tab', async () => {
    const { view } = await shown('awaitingApproval');
    const tabs = view.getByRole('navigation', { name: 'Release request views' });
    await expect.element(tabs.getByRole('link', { name: /Commits/ })).toMatchTextContent('3');
  });

  it('shows a released request with its version and what it published', async () => {
    const { opened, view } = await shown('released');
    await expect.element(view).toMatchTextContent('2026.1209.104500');
    await expect.element(view.getByRole('heading', { name: 'What it published' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('released', { kind: 'DATA' });
  });

  it('shows a released request whose release published an image, each artifact a link', async () => {
    const { opened, view } = await shown('releasedImage');
    await expect.element(view.getByRole('link', { name: 'qits/contract-suite-app' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('released-image', { kind: 'DATA' });
  });

  for (const [type, outcome, store] of [
    ['docker', 'image', 'qits/images'],
    ['maven', 'maven', 'maven/maven-packages'],
    ['npm', 'npm', 'npm/packages'],
  ] as const) {
    it(`open-release-artifact ${outcome}: a published ${type} artifact opens its page below the repository`, async () => {
      const { request } = await releaseRequestAnswer('releasedImage');
      const { artifacts } = await releaseArtifactsAnswer(IMAGE_AND_PACKAGES);
      const name = artifacts.find((artifact) => artifact.type === type)?.name ?? type;
      const { opened, view } = await shown('releasedImage');
      await view.getByRole('link', { name, exact: true }).click();
      await leftFor(opened);
      expect(fired()).toEqual([`open-release-artifact:${outcome}`]);
      expect(url()).toMatch(
        `/projects/${opened.project.slug}/components/${request.repoName}/artifacts/${store}/`,
      );
    });
  }

  it('open-release-deployment-request request: “the deployment” opens its deployment request', async () => {
    const recorded = await releaseRequestAnswer('released');
    const deploy = recorded.request.pipeline?.phases.find(({ phase }) => phase === 'DEPLOY');
    expect(deploy?.runId).toBeTruthy();
    const { opened, view } = await shown('released');
    await view.getByRole('link', { name: 'the deployment', exact: true }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-release-deployment-request:request']);
    expect(url()).toBe(`/projects/${opened.project.slug}/deployments/requests/${deploy?.runId}`);
  });

  it('open-release-deployment-requests byRelease: “The deployment of this release” opens its deployment requests', async () => {
    const { request } = await releaseRequestAnswer('released');
    const { opened, view } = await shown('released');
    await view.getByRole('link', { name: 'The deployment of this release' }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-release-deployment-requests:byRelease']);
    expect(url()).toBe(
      `/projects/${opened.project.slug}/deployments/requests/by-release/${request.repoName}/${request.version}`,
    );
  });

  it('open-release-adoption release: “Adoption of this release” opens its adoption page', async () => {
    const { request } = await releaseRequestAnswer('released');
    const { opened, view } = await shown('released');
    await view.getByRole('link', { name: 'Adoption of this release' }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-release-adoption:release']);
    expect(url()).toBe(
      `/projects/${opened.project.slug}/components/${request.repoName}/adoption/${request.version}`,
    );
  });

  it('open-release-code tag: “View the tag in Code” opens the Code page at the tag', async () => {
    const { request } = await releaseRequestAnswer('released');
    const { opened, view } = await shown('released');
    await view.getByRole('link', { name: 'View the tag in Code' }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-release-code:tag']);
    expect(url()).toBe(
      `/projects/${opened.project.slug}/components/${request.repoName}/code?tag=${request.version}`,
    );
  });

  it('open-release-code commit: “The released commit” opens the commit’s page', async () => {
    const { request } = await releaseRequestAnswer('released');
    const { opened, view } = await shown('released');
    await view.getByRole('link', { name: /The released commit/ }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-release-code:commit']);
    expect(url()).toBe(
      `/projects/${opened.project.slug}/components/${request.repoName}/commits/${request.releasedSha}`,
    );
  });

  it('shows a failed automation: the step, what it wrote, and Re-run', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    const answer = await releaseRequestAnswer('automationFailed');
    const { opened, read } = await render(answer.request.qualifiedId);
    read.flush(answer);
    await opened.settled();
    http
      .expectOne(releaseUrl(answer.request, '/approval-eligibility'))
      .flush(await goldenMaster(FOLDED, 'getReleaseRequestApprovalEligibility', 'qits-release'));
    http
      .expectOne(releaseUrl(answer.request, '/automations'))
      .flush(await failedAutomationAnswer());
    http
      .expectOne(releaseUrl(answer.request, '/commits'))
      .flush(null, { status: 404, statusText: 'Not Found' });
    await opened.settled();
    await page.viewport(1140, 1600);
    const row = page
      .elementLocator(opened.page)
      .getByRole('listitem')
      .filter({
        hasText: 'help.tape: the recorded screen differs at line 12',
      })
      .last();
    await expect.element(row).toMatchTextContent('CLI tapes');
    await expect.element(row).toMatchTextContent('record the tapes');
    await expect.element(row.getByRole('button', { name: 'Re-run' })).toBeVisible();
    const pre = row.element().querySelector('pre')!;
    expect(pre.textContent).toBe(
      'record help.tape\nFAIL help.tape: the recorded screen differs at line 12',
    );
    expect(pre.textContent).not.toContain('\u001b');
    expect(pre.textContent).not.toContain('[31m');
    expect(pre.textContent).not.toContain('[36m');
    expect(pre.querySelector('.text-accent-muted')?.textContent).toBe('record');
    expect(pre.querySelector('.text-fg-muted')?.textContent).toBe('help.tape');
    expect(pre.querySelector('.text-danger.font-semibold')?.textContent).toBe('FAIL');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('automation-failed', { kind: 'DATA' });
  });

  it('shows the paths a conflicted request could not fold', async () => {
    const { opened, view } = await shown('conflicted');
    await expect.element(view).toMatchTextContent('src/invoice.txt');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('conflicted', { kind: 'DATA' });
  });

  it('shows a dependency a bump moved in a manifest with its two versions', async () => {
    const { request } = await releaseRequestAnswer('awaitingApproval');
    const { opened, view } = await shown('awaitingApproval', 'changes&path=package.json');
    http
      .expectOne(releaseUrl(request, '/changes'))
      .flush(await goldenMaster(BUMPED_MANIFEST, 'listReleaseRequestChanges', 'qits-release'));
    http
      .expectOne(releaseUrl(request, '/dependency-changes'))
      .flush(
        await goldenMaster(BUMPED_MANIFEST, 'listReleaseRequestDependencyChanges', 'qits-release'),
      );
    await opened.settled();
    await page.viewport(1140, 1600);
    const moved = view.getByRole('region', { name: 'Dependencies package.json moves' });
    await expect.element(moved).toMatchTextContent('@qits/ui-components');
    await expect.element(moved).toMatchTextContent('2026.1209.120000');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('dependency-changes', { kind: 'DATA' });
  });

  it('show-dependency-text-diff shown: a manifest’s diff in place of its dependency changes', async () => {
    const { request } = await releaseRequestAnswer('awaitingApproval');
    const { opened, view } = await shown('awaitingApproval', 'changes&path=package.json');
    const at = (tail: string, query?: Record<string, string>) => releaseUrl(request, tail, query);
    http
      .expectOne(at('/changes'))
      .flush(await goldenMaster(BUMPED_MANIFEST, 'listReleaseRequestChanges', 'qits-release'));
    http
      .expectOne(at('/dependency-changes'))
      .flush(
        await goldenMaster(BUMPED_MANIFEST, 'listReleaseRequestDependencyChanges', 'qits-release'),
      );
    await opened.settled();
    await page.viewport(1140, 1600);
    await view.getByRole('button', { name: 'Show the text diff' }).click();
    await commands.parkPointer();
    await opened.settled();
    http
      .expectOne(at('/changes/diff', { path: 'package.json' }))
      .flush(await goldenMaster(BUMPED_MANIFEST, 'getReleaseRequestChangeDiff', 'qits-release'));
    await opened.settled();
    expect(fired()).toEqual(['show-dependency-text-diff:shown']);
    await expect
      .element(view.getByRole('button', { name: 'Show the dependency changes' }))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('dependency-text-diff', { kind: 'DATA' });
  });

  /**
   * The Comments tab (qits-3668) of the request awaiting approval, its review threads answered with
   * qits-release's recording in `threads`: no recorded request holds threads itself.
   */
  async function comments(threads: string) {
    const recorded = await releaseRequestAnswer('awaitingApproval');
    const at = (tail: string, query?: Record<string, string>) =>
      releaseUrl(recorded.request, tail, query);
    const { opened, view } = await shown('awaitingApproval', 'comments', 1140, threads);
    await page.viewport(1140, 1200);
    const write = async (name: string, method: string, state: string, operationId: string) => {
      await view.getByRole('button', { name, exact: true }).first().click();
      await commands.parkPointer();
      await opened.settled();
      http
        .expectOne((r) => r.method === method && r.url.startsWith(at('/threads').split('?')[0]))
        .flush(await goldenMaster(state, operationId, 'qits-release'));
      await opened.settled();
      // Every write has the page read the request again.
      http
        .match((r) => r.method === 'GET' && r.url.includes('/release-requests/'))
        .forEach((call) => call.flush(recorded));
      await opened.settled();
    };
    return { opened, view, write };
  }

  it('shows a request’s open thread on the Comments tab, and a box for a new one', async () => {
    const { opened, view } = await comments(THREADED);
    await expect.element(view.getByRole('link', { name: 'src/app.go:3-4' })).toBeVisible();
    await expect.element(view.getByRole('button', { name: 'Resolve' })).toBeVisible();
    await expect
      .element(view.getByRole('textbox', { name: 'Comment on the request' }))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('comments', { kind: 'DATA' });
  });

  it('names the agents that commented and resolved a thread', async () => {
    const { opened, view } = await shown(
      'awaitingApproval',
      'comments',
      1140,
      await threadsByAgentsAnswer(),
    );
    await page.viewport(1140, 1200);
    await answerActingAgents(http);
    await opened.settled();
    await expect.element(view).toMatchTextContent('Resolved by developer');
    await expect
      .element(view.getByRole('button', { name: "contract-00000001-9's agent", exact: true }))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('comments-by-agents', { kind: 'DATA' });
  });

  it('says a request has no comments yet', async () => {
    const { opened, view } = await comments(NO_THREADS);
    await expect.element(view.getByText('No comments yet')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('comments-none', { kind: 'DATA' });
  });

  it('lists a newly started thread above the one that was resolved', async () => {
    const { opened, view, write } = await comments(THREADED);
    await write('Resolve', 'PUT', THREADED, 'setReleaseRequestThreadResolved');
    await expect.element(view.getByRole('button', { name: 'Reopen' })).toBeVisible();
    await view.getByRole('textbox', { name: 'Comment on the request' }).fill('One more thing.');
    await write('Comment', 'POST', FOLDED, 'startReleaseRequestThread');
    const threads = view.element().querySelectorAll('app-release-thread');
    expect([...threads].map((t) => t.querySelector('[data-resolution]') !== null)).toEqual([
      false,
      true,
    ]);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('comments-resolved', { kind: 'DATA' });
  });

  it('ask-edit-release-thread-comment asked: Edit on one’s own comment opens it in a box', async () => {
    const { opened, view, write } = await comments(THREADED);
    await view.getByRole('button', { name: 'Edit', exact: true }).click();
    await commands.parkPointer();
    await opened.settled();
    expect(fired()).toEqual(['ask-edit-release-thread-comment:asked']);
    await expect
      .element(view.getByRole('textbox', { name: 'Edit the comment' }))
      .toHaveValue('Why does the handler not check the caller?');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('comment-edit', { kind: 'DATA' });
    await write('Save', 'PATCH', THREADED, 'editReleaseRequestThreadComment');
    await expect.element(view.getByText('edited', { exact: true })).toBeVisible();
  });

  /**
   * The Changes tab of the request awaiting approval on `path`, its files the recorded bump's, with
   * qits-release's recorded thread (qits-3668), which is on `src/app.go` at another fold. No
   * recorded diff holds a recorded thread's lines, so a thread inside a diff is shown by
   * `release-changes.browser.spec.ts`.
   */
  async function changes(path: string) {
    const recorded = await releaseRequestAnswer('awaitingApproval');
    const at = (tail: string, query?: Record<string, string>) =>
      releaseUrl(recorded.request, tail, query);
    const { opened, view } = await shown(
      'awaitingApproval',
      `changes&path=${path}`,
      1140,
      THREADED,
    );
    http
      .expectOne(at('/changes'))
      .flush(await goldenMaster(BUMPED_MANIFEST, 'listReleaseRequestChanges', 'qits-release'));
    http.expectOne(at('/dependency-changes')).flush(null, { status: 404, statusText: 'Not Found' });
    await opened.settled();
    await page.viewport(1140, 1200);
    return { opened, view, at };
  }

  it('opens a box for a comment on the chosen lines of a file’s diff', async () => {
    const { opened, view, at } = await changes('package.json');
    http
      .expectOne(at('/changes/diff', { path: 'package.json' }))
      .flush(await goldenMaster(BUMPED_MANIFEST, 'getReleaseRequestChangeDiff', 'qits-release'));
    await opened.settled();
    await view.getByRole('button', { name: 'Comment on line 4' }).click();
    const box = view.getByRole('textbox', { name: 'Comment on package.json:4' });
    await expect.element(box).toHaveFocus();
    await box.fill('Who approves it?');
    await view.getByRole('button', { name: 'Comment on line 5' }).click();
    await commands.parkPointer();
    await opened.settled();
    await expect
      .element(view.getByRole('textbox', { name: 'Comment on package.json:4-5' }))
      .toHaveValue('Who approves it?');
    await expect
      .element(view.getByRole('button', { name: 'Comment on line 4' }))
      .toHaveAttribute('aria-pressed', 'true');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('changes-comment', { kind: 'DATA' });

    // The answer is anchored on an earlier fold than the request's.
    await view.getByRole('button', { name: 'Comment', exact: true }).click();
    await opened.settled();
    const call = http.expectOne((r) => r.method === 'POST' && r.url === at('/threads'));
    expect(call.request.body).toEqual({
      body: 'Who approves it?',
      anchor: { path: 'package.json', lineStart: 4, lineEnd: 5 },
    });
    call.flush(await threadOnEarlierFoldAnswer());
    await opened.settled();
    // The page reads the request again.
    const again = await releaseRequestAnswer('awaitingApproval');
    http
      .match((r) => r.method === 'GET' && r.url.includes('/release-requests/'))
      .forEach((read) => read.flush(again));
    await opened.settled();
    await expect
      .element(view.getByText('The request folded again; the lines may have moved.'))
      .toBeVisible();
    expect(view.getByRole('textbox').elements()).toHaveLength(0);
  });

  /** The Changes tab at `address`, its files the recording `state` names, or that answer. */
  async function changesAt(address: string, files: string | object) {
    const { request } = await releaseRequestAnswer('awaitingApproval');
    const { opened, view } = await shown(
      'awaitingApproval',
      `changes${address}`,
      1140,
      NO_THREADS,
      { releaseRequests: 'released base' },
    );
    const at = (tail: string, query?: Record<string, string>) => releaseUrl(request, tail, query);
    http
      .expectOne(at('/changes'))
      .flush(
        typeof files === 'string'
          ? await goldenMaster(files, 'listReleaseRequestChanges', 'qits-release')
          : files,
      );
    http.expectOne(at('/dependency-changes')).flush(null, { status: 404, statusText: 'Not Found' });
    await opened.settled();
    await page.viewport(1140, 900);
    return { opened, view, at };
  }

  /** The files of a fold on a released version, their second page read (qits-5227). */
  async function furtherPage() {
    const shownAt = await changesAt('', RELEASED);
    http
      .expectOne(shownAt.at('/changes', { offset: '2' }))
      .flush(await goldenMaster(FURTHER_PAGE, 'listReleaseRequestChanges', 'qits-release'));
    await shownAt.opened.settled();
    return shownAt;
  }

  it('lists the files of every page, and the release they are compared with', async () => {
    const { opened, view } = await furtherPage();
    await expect.element(view).toMatchTextContent('3 files changed since 2026.1208.170000.');
    await expect.element(view.getByRole('button', { name: 'ticket-qits-13.txt' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('changes-further-page', { kind: 'DATA' });
  });

  it('open-related-release-request comparedWith: opens the request that released the base', async () => {
    const { opened, view } = await furtherPage();
    await view.getByRole('link', { name: '2026.1208.170000' }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-related-release-request:comparedWith']);
    expect(url()).toBe(`/releases/requests/csa-rr-1`);
  });

  it('lists the source files without the generated ones, which filters name and count', async () => {
    const { opened, view } = await changesAt('', await changedScreenshotsAnswer());
    await expect
      .element(view.getByRole('link', { name: 'Source files 3' }))
      .toHaveAttribute('aria-current', 'true');
    await expect.element(view).toMatchTextContent('Screenshots: 2 new, 4 changed, 1 removed.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('changes-source-files', { kind: 'DATA' });
  });

  /** The first changed screenshot open; `answerSides` answers both sides of the open one. */
  async function changedScreenshot() {
    const { opened, view } = await changesAt(
      '&files=screenshots',
      await changedScreenshotsAnswer(),
    );
    const sides = await screenshotSidesAnswer();
    /** A reference is read as text, which `settled()` does not wait for; the same bytes once. */
    const answerSides = async () => {
      const refs = http.match((r) => r.url.includes('/raw'));
      expect(refs).toHaveLength(2);
      refs.forEach((read, side) => read.flush(sides[side].reference));
      await expect
        .poll(() => {
          for (const read of http.match((r) => r.url.includes('/blobs/'))) {
            read.flush(sides.find(({ digest }) => read.request.url.endsWith(digest))!.bytes);
          }
          return view.getByAltText('After the change').elements().length;
        })
        .toBe(1);
      await opened.settled();
    };
    await answerSides();
    await expect.element(view.getByText('1 of 7')).toBeVisible();
    return { opened, view, answerSides };
  }

  it('goes through the changed screenshots with the arrow keys', async () => {
    const { opened, view, answerSides } = await changedScreenshot();
    await userEvent.keyboard('{ArrowRight}');
    await opened.settled();
    await answerSides();
    await expect.element(view.getByText('2 of 7')).toBeVisible();
    await expect
      .element(view.getByRole('heading', { name: 'menu-open, desktop, light' }))
      .toBeVisible();
    expect(url()).toContain('files=screenshots&path=.baselines');
    await expect.element(view.getByAltText('After the change')).toBeVisible();
    await page.viewport(1140, 1400);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('changes-screenshots', { kind: 'DATA' });
  });

  // Two lines of 200 x 12 px are new in the after image: what each comparison draws of them.
  it.each([
    ['Delta', '[data-delta-mask]', '4 800 pixels differ (7.50 %), within 200 × 36 px at 16, 136'],
    ['Overlay', '[data-overlay-after] img', 'Before'],
    ['Metadata', '[data-panel="metadata"]', 'Truecolour'],
  ])('compares the sides of a changed screenshot: %s', async (tab, drawn, said) => {
    const { opened, view } = await changedScreenshot();
    await page.viewport(1140, 1400);
    await view.getByRole('tab', { name: tab }).click();
    await commands.parkPointer();
    const panel = view.getByRole('tabpanel', { name: tab });
    await expect.element(panel).toMatchTextContent(said);
    await expect.poll(() => opened.page.querySelector(drawn)).not.toBeNull();
    await expect
      .element(view.getByRole('tab', { name: tab }))
      .toHaveAttribute('aria-selected', 'true');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot(`changes-screenshots-${tab.toLowerCase()}`, { kind: 'DATA' });
  });

  // qits-5501: a frozen page in the screenshots' viewer, drawn as the page.
  it.each([
    ['Side by side', 'ui-page-frame iframe', 'After'],
    ['HTML', 'ui-diff-viewer li', '+<h1>Tasks</h1>'],
  ])('shows a changed frozen page: %s', async (tab, drawn, said) => {
    const { opened, view } = await changesAt('&files=pages', await changedScreenshotsAnswer());
    const sides = await pageSidesAnswer();
    http
      .match((r) => r.url.includes('/raw'))
      .forEach((read, side) => read.flush(sides[side].reference));
    await expect
      .poll(() => {
        for (const read of http.match((r) => r.url.includes('/blobs/'))) {
          read.flush(sides.find(({ digest }) => read.request.url.endsWith(digest))!.bytes);
        }
        return opened.page.querySelectorAll('ui-page-frame').length;
      })
      .toBe(2);
    await opened.settled();
    await page.viewport(1140, 1400);
    await expect.element(view.getByText('1 of 2')).toBeVisible();
    await expect.element(view.getByRole('tab', { name: tab })).toBeEnabled();
    await view.getByRole('tab', { name: tab }).click();
    await commands.parkPointer();
    await expect.element(view.getByRole('tabpanel', { name: tab })).toMatchTextContent(said);
    await expect.poll(() => opened.page.querySelector(drawn)).not.toBeNull();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot(`changes-pages-${tab.toLowerCase().replaceAll(' ', '-')}`, {
        kind: 'DATA',
      });
  });

  it('lists the comments on a file the fold no longer changes', async () => {
    const { opened, view } = await changes('src/app.go');
    await expect.element(view.getByText('src/app.go is not changed by this fold.')).toBeVisible();
    await expect.element(view.getByText('src/app.go:3-4')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('changes-listed-comment', { kind: 'DATA' });
  });

  /**
   * The Tests tab (qits-5226) of the request `name`, its report as `state` records it; `tab` may
   * name the test to open.
   */
  async function testsTab(state: string, name: ReleaseRequestCase = 'folded', tab = 'tests') {
    const { opened, view } = await shown(name, tab);
    const { request } = await releaseRequestAnswer(name);
    const at = (tail: string) => releaseUrl(request, `/test-report${tail}`);
    const passed = state === PASSED;
    http
      .expectOne(at(''))
      .flush(
        passed
          ? await passedReportAnswer()
          : await goldenMaster(state, 'getReleaseRequestTestReport', 'qits-release'),
      );
    await opened.settled();
    if (passed || state === REPORTED || state === REPORT_OUTDATED) {
      http
        .expectOne(at('/tests'))
        .flush(
          passed
            ? await passedTestsAnswer()
            : await goldenMaster(state, 'listReleaseRequestTests', 'qits-release'),
        );
      await opened.settled();
    }
    return { opened, view, at };
  }

  /** {@link FAILED_TEST} open: what it wrote, and the code it failed at. */
  async function failedTest() {
    const { opened, view, at } = await testsTab(REPORTED, 'folded', FAILED_TEST);
    http
      .expectOne((r) => r.url.split('?')[0] === at('/tests/3').split('?')[0])
      .flush(await goldenMaster(REPORTED, 'getReleaseRequestTest', 'qits-release'));
    await opened.settled();
    http
      .expectOne((r) => r.url.startsWith('/githost/') && r.url.split('?')[0].endsWith('/tree'))
      .flush(await failedTestTreeAnswer());
    await opened.settled();
    http
      .expectOne((r) => r.url.startsWith('/githost/') && r.url.split('?')[0].endsWith('/file'))
      .flush(await failedTestFileAnswer());
    await opened.settled();
    await expect.element(view.getByText("toBe('12:00');")).toBeVisible();
    return { opened, view };
  }

  // Each width in a test of its own: the picture is of a long page.
  const shootFailedTest = async () => {
    const { opened, view } = await failedTest();
    await view.getByText(/^Suites \(/).click();
    await expect.element(view.getByRole('list', { name: 'Suites' })).toBeVisible();
    await commands.parkPointer();
    return page.elementLocator(opened.frame);
  };

  it('shows the test report and an open failed test with its code, on a phone', async () => {
    const frame = await shootFailedTest();
    await expect.element(frame).toMatchScreenshot('tests-failed', {
      kind: 'DATA',
      viewports: ['PHONE'],
      reason: 'each width of this long page is a test of its own',
    });
  });

  it('shows the test report and an open failed test with its code, on a tablet', async () => {
    const frame = await shootFailedTest();
    await expect.element(frame).toMatchScreenshot('tests-failed', {
      kind: 'DATA',
      viewports: ['TABLET'],
      reason: 'each width of this long page is a test of its own',
    });
  });

  it('shows the test report and an open failed test with its code, on a desktop', async () => {
    const frame = await shootFailedTest();
    await expect.element(frame).toMatchScreenshot('tests-failed', {
      kind: 'DATA',
      viewports: ['DESKTOP'],
      reason: 'each width of this long page is a test of its own',
    });
  });

  it('open-failed-test-code file: the code’s place opens the file at the report’s commit', async () => {
    const { opened, view } = await failedTest();
    await view.getByRole('link', { name: 'src/app/clock.spec.ts:12' }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-failed-test-code:file']);
    const [path, query] = url().split('?');
    expect(path).toBe(`/projects/${opened.project.slug}/components/contract-suite-app/code`);
    expect(new URLSearchParams(query).get('path')).toBe('src/app/clock.spec.ts');
    expect(new URLSearchParams(query).get('lines')).toBe('12');
    expect(new URLSearchParams(query).get('commit')).toMatch(/^[0-9a-f]{40}$/);
  });

  it('marks a test report of an earlier commit as outdated', async () => {
    const { opened, view } = await testsTab(REPORT_OUTDATED);
    await expect.element(view.getByText('OUTDATED', { exact: true })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('tests-outdated', { kind: 'DATA' });
  });

  it('says that a red build failed outside its tests when none failed, its step a link', async () => {
    const { opened, view } = await testsTab(PASSED, 'rejected');
    await expect.element(view.getByText('The build failed outside its tests')).toBeVisible();
    await expect.element(view.getByRole('link', { name: 'Open step 104' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('tests-build-failed', { kind: 'DATA' });
  });

  it('keeps the figures of a test report whose tests were removed', async () => {
    const { opened, view } = await testsTab(REPORT_PRUNED);
    await expect.element(view.getByText('Only its figures are kept.')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('tests-pruned', { kind: 'DATA' });
  });

  it('says that no build stored a test report yet', async () => {
    const { opened, view } = await testsTab(REPORT_NONE);
    await expect.element(view.getByText('no build of this request has stored one')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('tests-none', { kind: 'DATA' });
  });

  /**
   * The Reports tab (qits-5227, qits-6145): the coverage as `coverage` records it, the build size
   * report as `sizes` records it, the changed lines and the contracts the answers given, and what
   * `database` changes. Each arrives by itself; the fold has no parity report.
   */
  async function reportsTab(
    coverage: string,
    changed: object,
    contracts: object,
    database: DatabaseCase = 'undescribed',
    sizes: string = coverage,
  ) {
    const { opened, view } = await shown('folded', 'reports', 1140, NO_THREADS, {
      releaseRequests: 'released base',
    });
    const { request } = await releaseRequestAnswer('folded');
    const at = (tail: string) => releaseUrl(request, tail);
    const list = await databaseChangesAnswer(database);
    http.expectOne(at('/changes')).flush(list);
    http.expectOne(at('/changes/contracts')).flush(contracts);
    http
      .expectOne(at('/test-report'))
      .flush(await goldenMaster(coverage, 'getReleaseRequestTestReport', 'qits-release'));
    http.expectOne(at('/test-report/changed-coverage')).flush(changed);
    http
      .expectOne(at('/size-report'))
      .flush(await goldenMaster(sizes, 'getReleaseRequestSizeReport', 'qits-release'));
    http.expectOne(at('/usage')).flush(await usageAnswer());
    http
      .expectOne(at('/reports'))
      .flush(
        await goldenMaster(
          'a release request whose fold has no parity report',
          'getReleaseRequestReports',
          'qits-release',
        ),
      );
    await opened.settled();
    const githost = http.match((r) => r.url.startsWith('/githost/'));
    expect(githost).toHaveLength(database === 'tables' ? 4 : 1);
    for (const call of githost) {
      const query = new URL(call.request.url, 'http://githost').searchParams;
      const path = query.get('path');
      const side = query.get('rev') === list.base ? 'before' : 'after';
      call.flush(
        path ? await databaseDescriptionAnswer(path, side) : await databaseTreeAnswer(database),
      );
    }
    await opened.settled();
    return { opened, view };
  }
  const changedCoverage = (state: string) =>
    goldenMaster(state, 'getReleaseRequestChangedCoverage', 'qits-release');
  const contractChanges = (state: string) =>
    goldenMaster(state, 'getReleaseRequestContractChanges', 'qits-release');

  // Each width in a test of its own: the picture is of a long page.
  const shootReports = async () => {
    const { opened, view } = await reportsTab(
      REPORTED,
      await generatedCoverageAnswer(),
      await manyContractChangesAnswer(),
    );
    await view.getByText('New (10)').click();
    await view.getByText('Generated files: 125 lines, not counted above').click();
    await expect.element(view.getByRole('list', { name: 'Generated files' })).toBeVisible();
    await page.viewport(1140, 3500);
    await commands.parkPointer();
    return page.elementLocator(opened.frame);
  };

  it('shows the contracts and the coverage a request changes, on a phone', async () => {
    const frame = await shootReports();
    await expect.element(frame).toMatchScreenshot('reports', {
      kind: 'DATA',
      viewports: ['PHONE'],
      reason: 'each width of this long page is a test of its own',
    });
  });

  it('shows the contracts and the coverage a request changes, on a tablet', async () => {
    const frame = await shootReports();
    await expect.element(frame).toMatchScreenshot('reports', {
      kind: 'DATA',
      viewports: ['TABLET'],
      reason: 'each width of this long page is a test of its own',
    });
  });

  it('shows the contracts and the coverage a request changes, on a desktop', async () => {
    const frame = await shootReports();
    await expect.element(frame).toMatchScreenshot('reports', {
      kind: 'DATA',
      viewports: ['DESKTOP'],
      reason: 'each width of this long page is a test of its own',
    });
  });

  /** The tables a request changes, one removed and one new opened to their columns, and their graph. */
  const shootEntities = async () => {
    const { opened, view } = await reportsTab(
      REPORT_NONE,
      await changedCoverage(REPORT_NONE),
      await contractChanges(NO_CONTRACTS),
      'tables',
    );
    await view.getByText('5 columns', { exact: true }).click();
    await view.getByText('9 columns', { exact: true }).click();
    await expect
      .poll(() => opened.page.querySelectorAll('[data-graph] [data-sign]').length)
      .toBe(6);
    await page.viewport(1140, 4200);
    await commands.parkPointer();
    return page.elementLocator(opened.frame);
  };

  it('shows the tables a request changes, on a phone', async () => {
    const frame = await shootEntities();
    await expect.element(frame).toMatchScreenshot('reports-entities', {
      kind: 'DATA',
      viewports: ['PHONE'],
      reason: 'each width of this page with two graphs is a test of its own',
    });
  });

  it('shows the tables a request changes, on a tablet', async () => {
    const frame = await shootEntities();
    await expect.element(frame).toMatchScreenshot('reports-entities', {
      kind: 'DATA',
      viewports: ['TABLET'],
      reason: 'each width of this page with two graphs is a test of its own',
    });
  });

  it('shows the tables a request changes, on a desktop', async () => {
    const frame = await shootEntities();
    await expect.element(frame).toMatchScreenshot('reports-entities', {
      kind: 'DATA',
      viewports: ['DESKTOP'],
      reason: 'each width of this page with two graphs is a test of its own',
    });
  });

  it('marks the coverage of an earlier commit, and names the file that was not compared', async () => {
    const { opened, view } = await reportsTab(
      REPORT_OUTDATED,
      await changedCoverage(REPORT_OUTDATED),
      await contractChanges(CONTRACTS_IN_PART),
      'migrations',
    );
    await expect.element(view.getByText(/the description is behind them/)).toBeVisible();
    await expect.element(view.getByText('OUTDATED', { exact: true }).first()).toBeVisible();
    await expect.element(view.getByText('it is not valid JSON')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('reports-outdated', { kind: 'DATA' });
  });

  it('says that nothing was reported yet and that the repository has no contracts', async () => {
    const { opened, view } = await reportsTab(
      REPORT_NONE,
      await changedCoverage(REPORT_NONE),
      await contractChanges(NO_CONTRACTS),
      'nothing',
    );
    await expect.element(view.getByText('No table changed')).toBeVisible();
    await expect.element(view.getByText('This repository commits no contracts')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('reports-none', { kind: 'DATA' });
  });

  it('explores build sizes on the Reports tab: gzip toggle, treemap drill-down, and filtering', async () => {
    const { opened, view } = await reportsTab(
      REPORTED,
      await changedCoverage(REPORTED),
      await contractChanges(NO_CONTRACTS),
    );
    const sizes = view.getByRole('region', { name: 'Build sizes' });
    await expect.element(sizes).toMatchTextContent('angular-esbuild');
    await expect.element(sizes).toMatchTextContent('402 KiB');
    await expect.element(sizes).toMatchTextContent('2026.1209.104500');

    // Toggle Gzip metric
    const metricGroup = sizes.getByRole('group', { name: 'Size metric' });
    const gzip = metricGroup.getByRole('button', { name: 'Gzip', exact: true });
    await gzip.click();
    await expect.element(gzip).toHaveAttribute('aria-pressed', 'true');
    await expect.element(sizes).toMatchTextContent('116 KiB');
    await metricGroup.getByRole('button', { name: 'Raw', exact: true }).click();

    // Drill down in treemap: outputs -> main.js module groups -> @angular/core files -> back
    await sizes.getByRole('button', { name: /^main\.js,/ }).click();
    await expect.element(sizes.getByRole('button', { name: /^@angular\/core,/ })).toBeVisible();
    await sizes.getByRole('button', { name: /^@angular\/core,/ }).click();
    await expect.element(sizes.getByRole('button', { name: /^core\.mjs,/ })).toBeVisible();
    await sizes.getByRole('button', { name: 'All outputs', exact: true }).click();

    // Filter by category and search by contributing module
    const table = sizes.getByRole('table');
    await sizes.getByRole('button', { name: 'Lazy (1)', exact: true }).click();
    await expect
      .element(sizes.getByRole('button', { name: 'Lazy (1)', exact: true }))
      .toHaveAttribute('aria-pressed', 'true');
    await expect.element(table.getByRole('button', { name: /chunk-settings\.js/ })).toBeVisible();
    await sizes.getByRole('button', { name: 'All (5)', exact: true }).click();
    await sizes.getByRole('searchbox', { name: 'Filter outputs and modules' }).fill('rxjs');
    await expect.element(table.getByRole('button', { name: /chunk-settings\.js/ })).toBeVisible();
    await sizes.getByRole('searchbox', { name: 'Filter outputs and modules' }).fill('');

    // Re-open main.js drill-down (which also expands its table row) for the interactive screenshot
    await sizes.getByRole('button', { name: /^main\.js,/ }).click();
    await expect.element(sizes.getByRole('button', { name: /^@angular\/core,/ })).toBeVisible();
    await page.viewport(1140, 3800);
    await commands.parkPointer();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('reports-sizes', { kind: 'DATA' });
  });

  it('opens uncovered lines on the Changes tab', async () => {
    const { opened, view } = await reportsTab(
      REPORTED,
      await changedCoverage(REPORTED),
      await contractChanges(NO_CONTRACTS),
    );
    await view.getByRole('link', { name: '6–8' }).click();
    await leftFor(opened);
    expect(Object.fromEntries(new URLSearchParams(url().split('?')[1]))).toEqual({
      tab: 'changes',
      path: 'clock/clock.go',
      lines: '6-8',
    });
  });

  it('marks the lines a link names in a file’s diff', async () => {
    const { opened, view, at } = await changes('package.json&lines=4-5');
    http
      .expectOne(at('/changes/diff', { path: 'package.json' }))
      .flush(await goldenMaster(BUMPED_MANIFEST, 'getReleaseRequestChangeDiff', 'qits-release'));
    await opened.settled();
    await expect.poll(() => opened.page.querySelector('[data-marked]')).not.toBeNull();
    await expect.element(view.getByRole('button', { name: 'Comment on line 4' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('changes-marked-lines', { kind: 'DATA' });
  });
});
