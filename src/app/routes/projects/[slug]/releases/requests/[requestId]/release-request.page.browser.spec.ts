import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page } from 'vitest/browser';
import { provideTestPlatformOrigins } from '../../../../../../../testing/platform-origins';
import { goldenMaster } from '../../../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../../testing/browser/shell-menus';
import { signedInAs, signOut } from '../../../../../../../testing/browser/signed-in-as';

/**
 * Screenshots of one release request's page inside the shell (`openRoute`). The open project is the
 * recorded one ("a project exists"); the page reads the one request through it
 * (getProjectReleaseRequest), by the reference its URL names, and every read after it by the
 * repository that answer names.
 *
 * The specs about the read itself (loading, failure, Retry) answer it with qits-projects' own
 * recording of it ({@link EVERY_STATE}). qits-projects records that read in that one state only,
 * so the specs of a request in a given state (pending, refolded, released, conflicted) answer it
 * with that state's getReleaseRequest recording, as it is: the same `{ request }` shape, and pacted
 * per state for this reason (`release-request.operations.pact.spec.ts`), with the state's commits,
 * verdicts and artifacts recorded beside it.
 *
 * A request carrying approval requirements ("a release request awaiting approval") is also read
 * for what the viewer may approve (getReleaseRequestApprovalEligibility), answered with that
 * state's recording: the recorded viewer may satisfy `manual-review`, so Approve and Decline show.
 *
 * qits-ci's calls (the repository's runs, a run's reports) answer with an error unless a spec
 * answers the runs with qits-ci's recording ({@link CI_RUNS}).
 *
 * The page's links are declared exits (epic qits-2000), each followed once, its trigger shown in a
 * screenshot first: on {@link OBSOLETE} (qits-2039), the head's work item
 * (`open-release-request-work` `item`), "← Release requests" (`leave-release-request` `list`) and
 * the superseding request (`open-related-release-request` `supersededBy`); on "a release request
 * rejected by its build", the bug ticket its build filed (`gateTicket`); on {@link FROZEN}, rr-1's
 * `next:` (`queuedNext`), rr-2's `queued behind` (`queuedBehind`), and after Move on rr-1's
 * `ticket/contract-11` (its recorded `moveReleaseRequestSource` answer) the moved source's two
 * requests (`movedFrom`, `movedTo`); on {@link BUMP}'s Changes tab, an upstream release's request
 * (`open-dependency-release-request` `request`) and a ticket it names (`open-dependency-ticket`
 * `ticket`). Those two states record no fold reads, so those reads answer
 * with an error ({@link shownBare}). On {@link FAILED_BUILD}, the failed step's "Open step 104"
 * (`open-request-step` `step`, qits-4008); on the Builds tab, a step chip (`open-fold-step` `step`,
 * qits-4009). The page each exit leaves for is its own spec's: its reads are answered with an
 * error (`leftFor`).
 *
 * Where a request runs and what it does there (qits-3961) is qits-release's own recording of the
 * page's read in {@link BUILDING} and {@link WAITING_FOR_MEMORY}, flushed as it is ({@link placed}).
 */

/** The state whose recorded project answers the read of one of its requests. */
const EVERY_STATE = 'a project with release requests in every state';

/** An obsolete request, superseded mid-publish, whose item names a work item (qits-2039). */
const OBSOLETE = 'a repository with a tagged release whose request went obsolete mid-publish';

/** rr-1, frozen at the freeze's threshold, and rr-2, queued behind it (epic qits-1580). */
const FROZEN = 'a frozen release request with a queued next request';

/**
 * What the fold's dependency bumps moved (qits-2913). The state records that read only, at the
 * ids of "a release request awaiting approval", whose request and fold answer the page.
 */
const BUMP = 'a release request whose fold carries a dependency bump';

/** qits-release's request whose fold changes `package.json`, a dependency bump (qits-4848). */
const BUMPED_MANIFEST = 'a release request carrying a dependency bump';

/** qits-release's request whose build went red at step 104, with that step's stored log. */
const FAILED_BUILD = 'a mirrored release request whose build failed';

/** qits-release's request running step 104 (build/npm test) on `workstation` (qits-3961). */
const BUILDING = 'a mirrored release request building on release memory';

/** qits-release's request whose step 104 waits for release memory on `workstation` (qits-3961). */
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

/** qits-release's thread started on a folded request. */
const STARTED = 'a folded release request with two branches';

/** The page's clock: two hours after the recordings' instants, so "2 hours ago" stays put. */
const NOW = new Date('2026-01-01T02:00:00Z');

describe('ReleaseRequestPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      // The author of the recorded review comment, who may edit it.
      providers: [signedInAs('a-person'), provideAppRoute(), provideTestPlatformOrigins()],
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
   * The page of `state`'s recorded request on `tab`, with every read answered as `state` records
   * it: the request, its fold's commits and, once released, what it published. Comments and Changes
   * also read the review threads (qits-3668), answered as `threads` records them: none, unless named.
   */
  async function shown(state: string, tab?: string, width = 1140, threads = NO_THREADS) {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    // The project's answer, from the state's own recording of the request (see above).
    const recorded = await goldenMaster(state, 'getReleaseRequest');
    const { id, repoId } = recorded.request;
    const { opened, read } = await render(id, width, tab);
    read.flush(recorded);
    await opened.settled();
    const base = `/release/api/repositories/${repoId}/release-requests/${id}`;
    // A request whose fold carries approval requirements has the page read what the viewer may
    // approve (epic qits-1038); the state records that read beside the request.
    if (recorded.request.approvalRequirements?.length) {
      http
        .expectOne(`${base}/approval-eligibility`)
        .flush(await goldenMaster(state, 'getReleaseRequestApprovalEligibility'));
    }
    http.expectOne(`${base}/commits`).flush(await goldenMaster(state, 'listReleaseRequestCommits'));
    if (tab === 'comments' || tab?.startsWith('changes')) {
      http
        .expectOne(`${base}/threads?includeRead=true`)
        .flush(await goldenMaster(threads, 'listReleaseRequestThreads', 'qits-release'));
    }
    if (recorded.request.version) {
      http
        .expectOne(`${base}/artifacts`)
        .flush(await goldenMaster(state, 'getReleaseRequestArtifacts'));
    }
    await opened.settled();
    // Tall enough for the whole page, so the screenshot holds all of it.
    await page.viewport(width, 2400);
    return { opened, element: opened.page, view: page.elementLocator(opened.page) };
  }

  /**
   * The page for `ref` (a uuid or a logical id) inside the shell, `width` wide (the page's 900px
   * plus the sidebar), with the project's repositories answered; `read` is its read of the
   * request, still open.
   */
  async function render(ref: string, width = 1140, tab?: string) {
    await page.viewport(width, 700);
    const opened = await openRoute(
      (project) =>
        `/projects/${project.slug}/releases/requests/${encodeURIComponent(ref)}` +
        (tab ? `?tab=${tab}` : ''),
    );
    http
      .expectOne(`/githost/api/projects/${opened.project.slug}/repositories`)
      .flush(
        await goldenMaster(
          'a project with repository rows, asked for by its slug',
          'listProjectRepositoryRecords',
          'qits-githost',
        ),
      );
    await opened.settled();
    const read = http.expectOne(
      `/release/api/projects/${opened.project.id}/release-requests/${ref}`,
    );
    return { opened, element: opened.page, read };
  }

  /**
   * The page for `ref`, its read answered with `state`'s `operationId` recording, and the reads
   * that follow (the fold's commits and CI verdicts, which `state` does not record) with a 404.
   */
  async function shownBare(state: string, operationId: string, ref: string, tab?: string) {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    const { opened, read } = await render(ref, 1140, tab);
    read.flush(await goldenMaster(state, operationId));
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

  /** The obsolete request's page, by its logical id. */
  async function obsolete() {
    const recorded = await goldenMaster(OBSOLETE, 'getProjectReleaseRequest');
    return shownBare(OBSOLETE, 'getProjectReleaseRequest', recorded.request.qualifiedId);
  }

  it('shows an obsolete request: its work item and the request that superseded it', async () => {
    const { opened, view } = await obsolete();
    await expect
      .element(view.getByRole('link', { name: 'contract-00000001-1', exact: true }))
      .toBeVisible();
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
    await shootShellMenus(opened, 'obsolete');
  });

  it('open-release-request-work item: the head’s work item opens its page', async () => {
    const { opened, view } = await obsolete();
    await view.getByRole('link', { name: 'contract-00000001-1', exact: true }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-release-request-work:item']);
    expect(url()).toBe(`/projects/${opened.project.slug}/work/detail/contract-00000001-1`);
  });

  it('leave-release-request list: “← Release requests” opens the list', async () => {
    const { opened, view } = await obsolete();
    await view.getByRole('link', { name: '← Release requests' }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['leave-release-request:list']);
    expect(url()).toBe(`/projects/${opened.project.slug}/releases/requests`);
  });

  it('open-request-builds request: “Builds page” opens the project’s builds of this request', async () => {
    const recorded = await goldenMaster(OBSOLETE, 'getProjectReleaseRequest');
    const { opened, view } = await obsolete();
    await view.getByRole('link', { name: 'Builds page', exact: true }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-request-builds:request']);
    expect(url()).toBe(
      `/projects/${opened.project.slug}/releases/builds?request=${recorded.request.qualifiedId}`,
    );
  });

  it('open-related-release-request supersededBy: opens the request that took it over', async () => {
    const recorded = await goldenMaster(OBSOLETE, 'getProjectReleaseRequest');
    const { opened, view } = await obsolete();
    await view.getByRole('link', { name: 'Open the request that superseded it' }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-related-release-request:supersededBy']);
    expect(url()).toBe(
      `/projects/${opened.project.slug}/releases/requests/${recorded.request.supersededBy}`,
    );
  });

  /**
   * qits-release's "a mirrored release request whose build failed" (qits-4008), as its phase rerun
   * answers it (no read of the request alone is recorded there): its build red at step 104, whose
   * stored log the page reads and opens. The reads it does not record answer with a 404.
   */
  async function failedBuild() {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    const recorded = await goldenMaster(FAILED_BUILD, 'rerunReleasePipelinePhase', 'qits-release');
    const { id, repoId } = recorded.request;
    const { opened, read } = await render(id);
    read.flush(recorded);
    const log = `/release/api/repositories/${repoId}/release-requests/${id}/steps/104/log`;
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
    expect(url()).toBe(`/projects/${opened.project.slug}/releases/builds/104`);
  });

  /**
   * Where the request runs and what it does there (qits-3961, its `placement`): `state`'s own
   * recording of the page's read (getProjectReleaseRequest, by the logical id), as it is. The reads
   * it does not record answer with a 404.
   */
  async function placed(state: string) {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    const recorded = await goldenMaster(state, 'getProjectReleaseRequest', 'qits-release');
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
    return { opened, view: page.elementLocator(opened.page), element: opened.page };
  }

  it('shows the node a request runs on and the step it runs, a link to that step', async () => {
    const { opened, view, element } = await placed(BUILDING);
    expect(element.querySelector('[data-node]')?.textContent?.trim()).toBe('workstation');
    const now = element.querySelector<HTMLAnchorElement>('a[data-now]');
    expect(now?.textContent?.trim()).toMatch(/^runs build\/npm test/);
    expect(now?.getAttribute('href')).toBe(`/projects/${opened.project.slug}/releases/builds/104`);
    await expect.element(view.getByRole('link', { name: /^runs build\/npm test/ })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('placement-running', { kind: 'DATA' });
  });

  it('shows the node a request waits on and what it waits for', async () => {
    const { opened, view, element } = await placed(WAITING_FOR_MEMORY);
    expect(element.querySelector('[data-node]')?.textContent?.trim()).toBe('workstation');
    // Waiting, it is no link: no step runs.
    expect(element.querySelector('a[data-now]')).toBeNull();
    expect(element.querySelector('[data-now]')?.textContent?.trim()).toBe(
      'waits for memory on workstation',
    );
    await expect.element(view.getByText('waits for memory on workstation')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('placement-waiting', { kind: 'DATA' });
  });

  /** The Builds tab of the request awaiting approval, its builds qits-release's in `builds`. */
  async function buildsTab(builds = REFOLDED) {
    const recorded = await goldenMaster('a release request awaiting approval', 'getReleaseRequest');
    const { opened, view } = await shown('a release request awaiting approval', 'builds');
    const { id, repoId } = recorded.request;
    http
      .expectOne(`/release/api/repositories/${repoId}/release-requests/${id}/builds`)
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
    expect(url()).toBe(`/projects/${opened.project.slug}/releases/builds/102`);
  });

  it('links the bug ticket a rejected request’s build filed', async () => {
    const { opened, view } = await shown('a release request rejected by its build');
    await expect
      .element(view.getByRole('link', { name: 'a bug ticket was filed for this failure' }))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('rejected', { kind: 'DATA' });
  });

  it('open-release-request-work gateTicket: the filed bug ticket opens the project’s work', async () => {
    const { opened, view } = await shown('a release request rejected by its build');
    await view.getByRole('link', { name: 'a bug ticket was filed for this failure' }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-release-request-work:gateTicket']);
    // The work section opens on its default tab.
    expect(url()).toBe(`/projects/${opened.project.slug}/work/in-progress`);
  });

  /** rr-1, frozen with rr-2 queued behind it, by its uuid. */
  async function frozen(tab?: string) {
    const recorded = await goldenMaster(FROZEN, 'getReleaseRequest');
    return shownBare(FROZEN, 'getReleaseRequest', recorded.request.id, tab);
  }

  /** rr-2, queued behind rr-1, by its logical id. */
  async function queued() {
    const recorded = await goldenMaster(FROZEN, 'getProjectReleaseRequest');
    return shownBare(FROZEN, 'getProjectReleaseRequest', recorded.request.qualifiedId);
  }

  it('links the request queued behind a frozen one', async () => {
    const { opened, view } = await frozen();
    await expect
      .element(view.getByRole('link', { name: 'next: contract-service-rr-2' }))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('frozen', { kind: 'DATA' });
  });

  it('open-related-release-request queuedNext: “next:” opens the request queued behind', async () => {
    const { opened, view } = await frozen();
    await view.getByRole('link', { name: 'next: contract-service-rr-2' }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-related-release-request:queuedNext']);
    expect(url()).toBe(`/projects/${opened.project.slug}/releases/requests/contract-service-rr-2`);
  });

  it('links the request a queued one waits behind', async () => {
    const { opened, view } = await queued();
    await expect
      .element(view.getByRole('link', { name: 'queued behind contract-service-rr-1' }))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('queued', { kind: 'DATA' });
  });

  it('open-related-release-request queuedBehind: “queued behind” opens the request ahead', async () => {
    const { opened, view } = await queued();
    await view.getByRole('link', { name: 'queued behind contract-service-rr-1' }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-related-release-request:queuedBehind']);
    expect(url()).toBe(`/projects/${opened.project.slug}/releases/requests/contract-service-rr-1`);
  });

  it('ask-move-release-source asked: Move to next request asks for the reason', async () => {
    const { opened, view } = await shown('a refolded release request', 'commits');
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
   * rr-1 on its Commits tab, `ticket/contract-11` moved to the next request with its recorded
   * answer (`moveReleaseRequestSource`, which names the move rr-1 → rr-2), then its Overview, where
   * the moved source lists both requests. The fold's reads answer with an error, so the Commits
   * tab's veil lies over the sources: the buttons are pressed on the element itself.
   */
  async function moved() {
    const { opened, view } = await frozen('commits');
    const request = (await goldenMaster(FROZEN, 'getReleaseRequest')).request;
    const press = (name: string) =>
      (view.getByRole('button', { name, exact: true }).first().element() as HTMLElement).click();
    press('Move to next request');
    await opened.settled();
    await view
      .getByRole('textbox', { name: 'Reason for moving ticket/contract-11 to the next request' })
      .fill('It conflicts with ticket/contract-11.');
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
    http
      .expectOne(
        `/release/api/repositories/${request.repoId}/release-requests/${request.id}/sources/move`,
      )
      .flush(await goldenMaster(FROZEN, 'moveReleaseRequestSource'));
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
    const moves = view.getByRole('region', { name: 'Moved sources' });
    return { opened, view, moves };
  }

  it('lists a moved source with the request it left and the one it joined', async () => {
    const { opened, moves } = await moved();
    await expect.element(moves).toMatchTextContent('ticket/contract-12');
    await expect
      .element(moves.getByRole('link', { name: 'contract-service-rr-1', exact: true }))
      .toBeVisible();
    await expect
      .element(moves.getByRole('link', { name: 'contract-service-rr-2', exact: true }))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('moved', { kind: 'DATA' });
  });

  it('open-related-release-request movedFrom: a move’s first request opens', async () => {
    const { opened, moves } = await moved();
    await moves.getByRole('link', { name: 'contract-service-rr-1', exact: true }).click();
    await leftFor(opened);
    expect(fired()).toEqual([
      'ask-move-release-source:asked',
      'open-related-release-request:movedFrom',
    ]);
    expect(url()).toBe(`/projects/${opened.project.slug}/releases/requests/contract-service-rr-1`);
  });

  it('open-related-release-request movedTo: a move’s second request opens', async () => {
    const { opened, moves } = await moved();
    await moves.getByRole('link', { name: 'contract-service-rr-2', exact: true }).click();
    await leftFor(opened);
    expect(fired()).toEqual([
      'ask-move-release-source:asked',
      'open-related-release-request:movedTo',
    ]);
    expect(url()).toBe(`/projects/${opened.project.slug}/releases/requests/contract-service-rr-2`);
  });

  it('marks the request as loading, then says it could not be read, with Retry', async () => {
    const recorded = await goldenMaster(EVERY_STATE, 'getProjectReleaseRequest');
    const { opened, element, read } = await render(recorded.request.qualifiedId);
    const view = page.elementLocator(element);
    await expect.element(view.getByRole('img', { name: 'Loading' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('loading', { kind: 'PENDING' });
    read.flush(null, { status: 500, statusText: 'Server Error' });
    await opened.settled();
    await expect
      .element(view.getByRole('alert'))
      .toMatchTextContent('This release request could not be read.');
    await expect.element(view.getByRole('button', { name: 'Retry' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('error', { kind: 'ERROR' });
  });

  it('reads the request again on Retry', async () => {
    const recorded = await goldenMaster(EVERY_STATE, 'getProjectReleaseRequest');
    const ref = recorded.request.qualifiedId;
    const { opened, element, read } = await render(ref);
    read.flush(null, { status: 500, statusText: 'Server Error' });
    await opened.settled();
    const view = page.elementLocator(element);
    await view.getByRole('button', { name: 'Retry' }).click();
    await opened.settled();
    http.expectOne((r) => r.url.endsWith(`/release-requests/${ref}`)).flush(recorded);
    await opened.settled();
    await expect
      .element(view.getByRole('heading', { level: 1 }))
      .toMatchTextContent('bump/contract-service');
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
    await expect
      .element(view)
      .toMatchTextContent('This project has no release request no-such-request.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('not-found', { kind: 'ERROR' });
  });

  it('draws a refolded request’s fold as a branch graph under its sources', async () => {
    const { opened, element } = await shown('a refolded release request', 'commits');
    const graph = page.elementLocator(element).getByRole('region', {
      name: 'What this release folds in',
    });
    await expect.element(graph).toMatchTextContent('feature/export');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('refolded-graph', { kind: 'DATA' });
  });

  it('opens a commit of the fold to the files it changed', async () => {
    const { opened, view } = await shown('a refolded release request', 'commits');
    const commit = view.getByRole('button', { name: /Describe the export in the README/ });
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
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('commit-open', { kind: 'DATA' });
  });

  it('shows a pending request: head, facts and its lifecycle', async () => {
    const { opened, view } = await shown('a release request awaiting approval');
    // The head names what the request carries (qits-1673): its items where the recording has
    // them, else its sources; `bump/contract-service` is among both. Who asked is its
    // participants, which a recording before qits-projects 2026.1028.230057 does not hold.
    await expect
      .element(view.getByRole('heading', { level: 1 }))
      .toMatchTextContent('bump/contract-service');
    await expect.element(view).toMatchTextContent(/asked by /);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('pending', { kind: 'DATA' });
  });

  it('offers Approve and Decline while a person must approve', async () => {
    const { view } = await shown('a release request awaiting approval');
    // The requirement line, then both actions: the recorded viewer is eligible for it.
    await expect.element(view).toMatchTextContent('configured by manual-review');
    await expect.element(view.getByRole('button', { name: 'Approve release' })).toBeVisible();
    await expect.element(view.getByRole('button', { name: 'Decline release' })).toBeVisible();
  });

  // qits-3087: the deploy hold, switched on with a reason before the request releases.
  it('set-release-deploy-hold: holds a pending request’s deploy, saying why', async () => {
    const PENDING = 'a release request awaiting approval';
    const { opened, view } = await shown(PENDING);
    const hold = view.getByRole('region', { name: 'Deploy hold' });
    const sent = await goldenMaster(PENDING, 'setReleaseRequestDeployHold');
    const { request } = await goldenMaster(PENDING, 'getReleaseRequest');
    await hold
      .getByRole('textbox', { name: 'Reason for switching the deploy hold' })
      .fill('Waiting for a person to try the export first.');
    await hold.getByRole('checkbox', { name: 'Hold deploy for approval' }).click();
    const call = http.expectOne(
      `/release/api/repositories/${request.repoId}/release-requests/${request.id}/deploy-hold`,
    );
    expect(call.request.body).toEqual({
      hold: true,
      reason: 'Waiting for a person to try the export first.',
    });
    call.flush(sent);
    await opened.settled();
    await expect.element(hold).toMatchTextContent(/switched on by dev/);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('deploy-held', { kind: 'DATA' });
  });

  it('set-release-deploy-hold: shows who held a deploy and why, and lets it go', async () => {
    const HELD = 'a release request whose deploy is held';
    const { request } = await goldenMaster(HELD, 'getReleaseRequest');
    const { opened, view } = await shownBare(HELD, 'getReleaseRequest', request.id);
    const hold = view.getByRole('region', { name: 'Deploy hold' });
    await expect.element(hold).toMatchTextContent(/switched on by dana\.weber/);
    await expect.element(hold).toMatchTextContent(request.deployHoldReason);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('deploy-hold-on', { kind: 'DATA' });
    await hold.getByRole('checkbox', { name: 'Hold deploy for approval' }).click();
    const call = http.expectOne(
      `/release/api/repositories/${request.repoId}/release-requests/${request.id}/deploy-hold`,
    );
    expect(call.request.body).toEqual({ hold: false });
    call.flush(await goldenMaster(HELD, 'setReleaseRequestDeployHold'));
    await opened.settled();
    for (const open of http.match(
      (r) =>
        r.url.startsWith('/projects/api/repositories/') ||
        r.url.startsWith('/release/api/repositories/'),
    )) {
      open.flush(null, { status: 404, statusText: 'Not Found' });
    }
    await opened.settled();
    await expect.element(hold).toMatchTextContent(/switched off by dev/);
  });

  it('counts the commits its fold brought in on the Commits tab', async () => {
    const { view } = await shown('a release request awaiting approval');
    const tabs = view.getByRole('navigation', { name: 'Release request views' });
    await expect.element(tabs.getByRole('link', { name: /Commits/ })).toMatchTextContent('3');
  });

  it('shows a released request with its version and what it published', async () => {
    const { opened, view } = await shown('a released release request');
    await expect.element(view).toMatchTextContent('2026.101.100500');
    await expect.element(view.getByRole('heading', { name: 'What it published' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('released', { kind: 'DATA' });
  });

  /** The released state that published the service's image beside its packages (qits-2146). */
  const RELEASED_IMAGE = 'a released release request that published an image';

  it('shows a released request whose release published an image, each artifact a link', async () => {
    const { opened, view } = await shown(RELEASED_IMAGE);
    await expect.element(view.getByRole('link', { name: 'qits/contract-service' })).toBeVisible();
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
      const { request } = await goldenMaster(RELEASED_IMAGE, 'getReleaseRequest');
      const { artifacts } = await goldenMaster(RELEASED_IMAGE, 'getReleaseRequestArtifacts');
      const artifact = artifacts.find((a: { type: string }) => a.type === type);
      const { opened, view } = await shown(RELEASED_IMAGE);
      await view.getByRole('link', { name: artifact.name, exact: true }).click();
      await leftFor(opened);
      expect(fired()).toEqual([`open-release-artifact:${outcome}`]);
      expect(url()).toMatch(
        `/projects/${opened.project.slug}/components/${request.repoName}/artifacts/${store}/`,
      );
    });
  }

  it('open-release-deployment-request request: “the deployment” opens its deployment request', async () => {
    const recorded = await goldenMaster('a released release request', 'getReleaseRequest');
    const deploy = recorded.request.pipeline.phases.find(
      (phase: { phase: string }) => phase.phase === 'DEPLOY',
    );
    const { opened, view } = await shown('a released release request');
    await view.getByRole('link', { name: 'the deployment', exact: true }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-release-deployment-request:request']);
    expect(url()).toBe(`/projects/${opened.project.slug}/deployments/requests/${deploy.runId}`);
  });

  it('open-release-deployment-requests byRelease: “The deployment of this release” opens its deployment requests', async () => {
    const { request } = await goldenMaster('a released release request', 'getReleaseRequest');
    const { opened, view } = await shown('a released release request');
    await view.getByRole('link', { name: 'The deployment of this release' }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-release-deployment-requests:byRelease']);
    expect(url()).toBe(
      `/projects/${opened.project.slug}/deployments/requests/by-release/${request.repoName}/${request.version}`,
    );
  });

  it('open-release-adoption release: “Adoption of this release” opens its adoption page', async () => {
    const { request } = await goldenMaster('a released release request', 'getReleaseRequest');
    const { opened, view } = await shown('a released release request');
    await view.getByRole('link', { name: 'Adoption of this release' }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-release-adoption:release']);
    expect(url()).toBe(
      `/projects/${opened.project.slug}/components/${request.repoName}/adoption/${request.version}`,
    );
  });

  it('open-release-code tag: “View the tag in Code” opens the Code page at the tag', async () => {
    const { request } = await goldenMaster('a released release request', 'getReleaseRequest');
    const { opened, view } = await shown('a released release request');
    await view.getByRole('link', { name: 'View the tag in Code' }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-release-code:tag']);
    expect(url()).toBe(
      `/projects/${opened.project.slug}/components/${request.repoName}/code?tag=${request.version}`,
    );
  });

  it('open-release-code commit: “The released commit” opens the commit’s page', async () => {
    const { request } = await goldenMaster('a released release request', 'getReleaseRequest');
    const { opened, view } = await shown('a released release request');
    await view.getByRole('link', { name: /The released commit/ }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-release-code:commit']);
    expect(url()).toBe(
      `/projects/${opened.project.slug}/components/${request.repoName}/commits/${request.releasedSha}`,
    );
  });

  it('shows the paths a conflicted request could not fold', async () => {
    const recorded = await goldenMaster('a conflicted release request', 'getReleaseRequest');
    const { opened, view } = await shown('a conflicted release request');
    await expect.element(view).toMatchTextContent(recorded.request.conflict.conflicts[0].path);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('conflicted', { kind: 'DATA' });
  });

  /**
   * The pending request's Changes tab on `path`, a manifest the bump moved: the fold's files as
   * that request records them, and the dependency changes as {@link BUMP} does.
   */
  async function dependencyChanges(path: string) {
    const PENDING = 'a release request awaiting approval';
    const { request } = await goldenMaster(PENDING, 'getReleaseRequest');
    const shownTab = await shown(PENDING, `changes&path=${encodeURIComponent(path)}`);
    const base = `/release/api/repositories/${request.repoId}/release-requests/${request.id}`;
    http
      .expectOne(`${base}/changes`)
      .flush(await goldenMaster(PENDING, 'listReleaseRequestChanges'));
    http
      .expectOne(`${base}/dependency-changes`)
      .flush(await goldenMaster(BUMP, 'listReleaseRequestDependencyChanges'));
    await shownTab.opened.settled();
    await page.viewport(1140, 1600);
    const moved = page.elementLocator(shownTab.element).getByRole('region', {
      name: `Dependencies ${path} moves`,
    });
    return { ...shownTab, moved };
  }

  it('shows the dependencies a bump moved in a manifest, with their releases and tickets', async () => {
    const { opened, moved } = await dependencyChanges('service/pom.xml');
    await expect.element(moved).toMatchTextContent('eu.wohlben.qits:contract-javalib');
    await expect
      .element(moved.getByRole('link', { name: 'contract-javalib-rr-4', exact: true }))
      .toBeVisible();
    await expect
      .element(moved.getByRole('link', { name: 'contract-00000001-1', exact: true }))
      .toBeVisible();
    await expect.element(moved).toMatchTextContent('retired-7');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('dependency-changes', { kind: 'DATA' });
  });

  it('shows an external dependency a bump moved with its two versions', async () => {
    const { opened, moved } = await dependencyChanges('pom.xml');
    await expect.element(moved).toMatchTextContent('io.quarkus.platform:quarkus-bom');
    await expect.element(moved).toMatchTextContent('3.40.1');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('dependency-changes-external', { kind: 'DATA' });
  });

  it('show-dependency-text-diff shown: a manifest’s diff in place of its dependency changes', async () => {
    const PENDING = 'a release request awaiting approval';
    const { request } = await goldenMaster(PENDING, 'getReleaseRequest');
    const { opened, view } = await shown(PENDING, 'changes&path=package.json');
    const base = `/release/api/repositories/${request.repoId}/release-requests/${request.id}`;
    http
      .expectOne(`${base}/changes`)
      .flush(await goldenMaster(BUMPED_MANIFEST, 'listReleaseRequestChanges', 'qits-release'));
    http
      .expectOne(`${base}/dependency-changes`)
      .flush(
        await goldenMaster(BUMPED_MANIFEST, 'listReleaseRequestDependencyChanges', 'qits-release'),
      );
    await opened.settled();
    await page.viewport(1140, 1600);
    await view.getByRole('button', { name: 'Show the text diff' }).click();
    await commands.parkPointer();
    await opened.settled();
    http
      .expectOne(`${base}/changes/diff?path=package.json`)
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

  it('open-dependency-release-request request: an upstream release opens its request', async () => {
    const { opened, moved } = await dependencyChanges('service/pom.xml');
    await moved.getByRole('link', { name: 'contract-javalib-rr-4', exact: true }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-dependency-release-request:request']);
    expect(url()).toBe('/projects/contract-00000001/releases/requests/contract-javalib-rr-4');
  });

  it('open-dependency-ticket ticket: a ticket an upstream release names opens its page', async () => {
    const { opened, moved } = await dependencyChanges('service/pom.xml');
    await moved.getByRole('link', { name: 'contract-00000001-1', exact: true }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-dependency-ticket:ticket']);
    expect(url()).toBe('/projects/contract-00000001/work/detail/contract-00000001-1');
  });

  /**
   * The Comments tab (qits-3668) of the request awaiting approval, its review threads answered with
   * qits-release's recording in `threads`: no recorded request holds threads itself.
   */
  async function comments(threads: string) {
    const PENDING = 'a release request awaiting approval';
    const recorded = await goldenMaster(PENDING, 'getReleaseRequest');
    const { id, repoId } = recorded.request;
    const base = `/release/api/repositories/${repoId}/release-requests/${id}`;
    const { opened, view } = await shown(PENDING, 'comments', 1140, threads);
    await page.viewport(1140, 1200);
    const write = async (name: string, method: string, state: string, operationId: string) => {
      await view.getByRole('button', { name, exact: true }).first().click();
      await commands.parkPointer();
      await opened.settled();
      http
        .expectOne((r) => r.method === method && r.url.startsWith(`${base}/threads`))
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
    await write('Comment', 'POST', STARTED, 'startReleaseRequestThread');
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
   * The Changes tab of the request awaiting approval on `path`, as its state records its files, with
   * qits-release's recorded thread (qits-3668), which is on `src/app.go` at another fold. No
   * recorded diff holds a recorded thread's lines, so a thread inside a diff is shown by
   * `release-changes.browser.spec.ts`.
   */
  async function changes(path: string) {
    const PENDING = 'a release request awaiting approval';
    const recorded = await goldenMaster(PENDING, 'getReleaseRequest');
    const { id, repoId } = recorded.request;
    const base = `/release/api/repositories/${repoId}/release-requests/${id}`;
    const { opened, view } = await shown(PENDING, `changes&path=${path}`, 1140, THREADED);
    http
      .expectOne(`${base}/changes`)
      .flush(await goldenMaster(PENDING, 'listReleaseRequestChanges'));
    http
      .expectOne(`${base}/dependency-changes`)
      .flush(null, { status: 404, statusText: 'Not Found' });
    await opened.settled();
    await page.viewport(1140, 1200);
    return { opened, view, base, PENDING };
  }

  it('opens a box for a comment on the chosen lines of a file’s diff', async () => {
    const { opened, view, base, PENDING } = await changes('README.md');
    http
      .expectOne(`${base}/changes/diff?path=README.md`)
      .flush(await goldenMaster(PENDING, 'getReleaseRequestChangeDiff'));
    await opened.settled();
    await view.getByRole('button', { name: 'Comment on line 4' }).click();
    const box = view.getByRole('textbox', { name: 'Comment on README.md:4' });
    await expect.element(box).toHaveFocus();
    await box.fill('Who approves it?');
    await view.getByRole('button', { name: 'Comment on line 5' }).click();
    await commands.parkPointer();
    await opened.settled();
    await expect
      .element(view.getByRole('textbox', { name: 'Comment on README.md:4-5' }))
      .toHaveValue('Who approves it?');
    await expect
      .element(view.getByRole('button', { name: 'Comment on line 4' }))
      .toHaveAttribute('aria-pressed', 'true');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('changes-comment', { kind: 'DATA' });

    // The recorded answer is anchored on another fold than the request's.
    await view.getByRole('button', { name: 'Comment', exact: true }).click();
    await opened.settled();
    const call = http.expectOne((r) => r.method === 'POST' && r.url === `${base}/threads`);
    expect(call.request.body).toEqual({
      body: 'Who approves it?',
      anchor: { path: 'README.md', lineStart: 4, lineEnd: 5 },
    });
    call.flush(await goldenMaster(STARTED, 'startReleaseRequestThread', 'qits-release'));
    await opened.settled();
    // The page reads the request again.
    const again = await goldenMaster('a release request awaiting approval', 'getReleaseRequest');
    http
      .match((r) => r.method === 'GET' && r.url.includes('/release-requests/'))
      .forEach((read) => read.flush(again));
    await opened.settled();
    await expect
      .element(view.getByText('The request folded again; the lines may have moved.'))
      .toBeVisible();
    expect(view.getByRole('textbox').elements()).toHaveLength(0);
  });

  it('lists the comments on a file the fold no longer changes', async () => {
    const { opened, view } = await changes('src/app.go');
    await expect.element(view.getByText('src/app.go is not changed by this fold.')).toBeVisible();
    await expect.element(view.getByText('src/app.go:3-4')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('changes-listed-comment', { kind: 'DATA' });
  });
});
