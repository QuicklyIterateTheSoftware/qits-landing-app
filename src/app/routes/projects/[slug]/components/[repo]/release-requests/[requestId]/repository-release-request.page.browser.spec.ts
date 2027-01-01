import { releaseUrl } from '../../../../../../../../testing/release-url';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page } from 'vitest/browser';
import { provideTestPlatformOrigins } from '../../../../../../../../testing/platform-origins';
import { answerActingAgents } from '../../../../../../../../testing/browser/acting-agents';
import { goldenMaster } from '../../../../../../../../testing/browser/golden-master';
import { answerNamedRepositories } from '../../../../../../../../testing/browser/named-repositories';
import {
  openRoute,
  provideAppRoute,
  type FrameReads,
  type OpenedRoute,
} from '../../../../../../../../testing/browser/app-route';
import {
  movedSourceAnswer,
  releaseRequestAnswer,
  threadOnEarlierFoldAnswer,
  type ReleaseRequestCase,
} from '../../../../../../../../testing/browser/release-requests';
import { shootShellMenus } from '../../../../../../../../testing/browser/shell-menus';
import { signedInAs, signOut } from '../../../../../../../../testing/browser/signed-in-as';
import { trailText } from '../../../../../../../../testing/browser/trail';

/** qits-release's review threads of a request: one open, on lines of `src/app.go` (qits-3668). */
const THREADED = 'a release request with a review thread';

/** qits-release's empty list of review threads. */
const NO_THREADS = 'a release request named by its readable ids';

/** qits-release's fold of two branches: its commits, and the thread started on it. */
const FOLDED = 'a folded release request with two branches';

/** qits-release's fold that changes `package.json`: its changed files and that file's diff. */
const BUMP = 'a release request carrying a dependency bump';

/** Two hours after the recordings' instants, so "2 hours ago" stays put. */
const NOW = new Date('2026-01-01T02:00:00Z');

/**
 * Screenshots of one release request opened under its repository (qits-2506): the release request
 * view, mounted at `repositories/contract-service/release-requests/<ref>`, so the repository
 * sidebar stays open with Release requests current, the trail reads Qits › <project> ›
 * contract-service (the repository's layer, qits-2570), and its links stay under the repository: “← Release requests” (`leave-repository-release-request`)
 * and the other requests it names (`open-related-repository-release-request`), each followed once,
 * on the cases of `release-requests.ts` the project route's spec follows them on. The fold's reads
 * answer with an error unless a test shows them (the Commits, Comments and Changes tabs).
 */
describe('RepositoryReleaseRequestPage (screenshots)', () => {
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

  /** The request `name` under contract-service, by its logical id; `fold` answers its fold's reads. */
  async function shown(
    name: ReleaseRequestCase,
    tab?: string,
    fold?: (at: (tail: string) => string) => Promise<void>,
    reads: FrameReads = {},
  ) {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    await page.viewport(1140, 700);
    const answer = await releaseRequestAnswer(name);
    const ref = answer.request.qualifiedId;
    const opened = await openRoute(
      (project) =>
        `/projects/${project.slug}/components/contract-service/release-requests/` +
        encodeURIComponent(ref) +
        (tab ? `?tab=${tab}` : ''),
      reads,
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
    http.expectOne(`/release/api/release-requests/${ref}`).flush(answer);
    if (fold) {
      await opened.settled();
      await fold((tail) => releaseUrl(answer.request, tail));
    }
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
    await answerNamedRepositories(http);
    await opened.settled();
    await page.viewport(1140, 1600);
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

  const fired = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);
  const url = () => TestBed.inject(Router).url;
  const under = (opened: OpenedRoute, rest = '') =>
    `/projects/${opened.project.slug}/components/contract-service/release-requests${rest}`;

  it.each(['obsolete', 'shell menus'])(
    'keeps the repository’s sidebar and trail around the request (%s)',
    async (picture) => {
      const { opened, view } = await shown('obsolete');
      await expect
        .element(view.getByRole('link', { name: 'Open the request that superseded it' }))
        .toBeVisible();
      const sidebar = page.getByRole('navigation', { name: 'qits' });
      await expect
        .element(sidebar.getByRole('link', { name: 'Release requests' }))
        .toHaveAttribute('aria-current', 'page');
      await expect
        .element(page.getByRole('navigation', { name: 'Breadcrumb' }))
        .toMatchTextContent('contract-service');
      await expect
        .element(view.getByRole('link', { name: '← Release requests' }))
        .toHaveAttribute('href', under(opened));
      if (picture === 'obsolete') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('obsolete', { kind: 'DATA' });
        await view.getByRole('button', { name: 'qits-12', exact: true }).click();
        await commands.parkPointer();
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('work-item-popover-open', {
            kind: 'DATA',
            viewports: ['DESKTOP'],
            reason: 'work-ref popover layout is covered in work-ref.browser.spec.ts',
          });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'obsolete');
      }
    },
  );

  it('names the agents that acted on the request', async () => {
    const { opened, view } = await shown('byAgents');
    await answerActingAgents(http);
    await opened.settled();
    await expect
      .element(view.getByRole('button', { name: 'developer', exact: true }).first())
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('by-agents', { kind: 'DATA' });
  });

  it('opens an Agent InfoCard popover for an acting agent', async () => {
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

  it('leave-repository-release-request list: “← Release requests” opens the repository’s list', async () => {
    const { opened, view } = await shown('obsolete');
    await view.getByRole('link', { name: '← Release requests' }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['leave-repository-release-request:list']);
    expect(url()).toBe(under(opened));
  });

  it('names the repository’s layer in the trail, not the page: Qits › <project> › <repo> (qits-2570)', async () => {
    const { opened } = await shown('obsolete');
    const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
    await expect.poll(trailText).toBe(`Qits›${opened.project.name}›${'contract-service'}`);
    await expect.element(breadcrumb).not.toMatchTextContent('Release requests');
    // The last crumb names the layer, not this page within it; the sidebar's highlight shows that.
    await expect
      .element(breadcrumb.getByText('contract-service', { exact: true }).last())
      .toHaveAttribute('aria-current', 'location');
    await expect
      .element(
        page
          .getByRole('navigation', { name: 'qits' })
          .getByRole('link', { name: 'Release requests', exact: true }),
      )
      .toHaveAttribute('aria-current', 'page');
  });

  it('open-related-repository-release-request supersededBy: stays under the repository', async () => {
    const recorded = await releaseRequestAnswer('obsolete');
    const { opened, view } = await shown('obsolete');
    await view.getByRole('link', { name: 'Open the request that superseded it' }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-related-repository-release-request:supersededBy']);
    expect(url()).toBe(under(opened, `/${recorded.request.supersededByQualifiedId}`));
  });

  it('open-related-repository-release-request comparedWith: stays under the repository', async () => {
    const { opened, view } = await shown(
      'awaitingApproval',
      'changes',
      async (at) => {
        http
          .expectOne(at('/changes'))
          .flush(
            await goldenMaster(
              'a folded release request on a released version',
              'listReleaseRequestChanges',
              'qits-release',
            ),
          );
      },
      { releaseRequests: 'released base' },
    );
    // The read of the second page failed: the tab says so and offers to read again.
    await expect.element(view.getByRole('alert')).toMatchTextContent('Only 2 of 3 files');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('changes-cut-short', { kind: 'DATA' });
    await view.getByRole('link', { name: '2026.1208.170000' }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-related-repository-release-request:comparedWith']);
    expect(url()).toBe(under(opened, '/csa-rr-1'));
  });

  it('open-related-repository-release-request queuedNext: “next:” stays under the repository', async () => {
    const { opened, view } = await shown('frozen');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('frozen', { kind: 'DATA' });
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
    expect(fired()).toEqual(['open-related-repository-release-request:queuedNext']);
    expect(url()).toBe(under(opened, '/csa-rr-2'));
  });

  it('open-related-repository-release-request queuedBehind: stays under the repository', async () => {
    const { opened, view } = await shown('queued');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('queued', { kind: 'DATA' });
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
    expect(fired()).toEqual(['open-related-repository-release-request:queuedBehind']);
    expect(url()).toBe(under(opened, '/csa-rr-1'));
  });

  /** The recorded fold of two branches on its Commits tab, its commits answered. */
  async function folded() {
    return shown('folded', 'commits', async (at) =>
      http
        .expectOne(at('/commits'))
        .flush(await goldenMaster(FOLDED, 'listReleaseRequestCommits', 'qits-release')),
    );
  }

  it('opens a commit of the fold to the files it changed', async () => {
    const { opened, view } = await folded();
    await view
      .getByRole('button', { name: /a commit on ticket\/qits-12/ })
      .first()
      .click();
    await commands.parkPointer();
    await opened.settled();
    http
      .expectOne((r) => /\/commits\/[0-9a-f]+\/changes/.test(r.url))
      .flush(
        await goldenMaster(
          'a repository with a branch off main, asked for by its name',
          'listCommitChanges',
          'qits-githost',
        ),
      );
    await opened.settled();
    http
      .expectOne((r) => /\/commits\/[0-9a-f]+\/diff/.test(r.url))
      .flush(
        await goldenMaster(
          'a repository with a branch off main, asked for by its name',
          'getCommitFileDiff',
          'qits-githost',
        ),
      );
    await opened.settled();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('commit-open', { kind: 'DATA' });
  });

  it('draws the fold’s commits', async () => {
    const { opened } = await folded();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('commits', { kind: 'DATA' });
  });

  it('ask-move-release-source asked: Move to next request asks for the reason', async () => {
    const { opened, view } = await folded();
    const move = view.getByRole('button', { name: 'Move to next request', exact: true }).first();
    (move.element() as HTMLElement).click();
    await commands.parkPointer();
    await opened.settled();
    expect(fired()).toEqual(['ask-move-release-source:asked']);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('move-asked', { kind: 'DATA' });
  });

  /** csa-rr-1 with `ticket/qits-13` moved to the next request, on its Overview (as the project's spec). */
  async function moved() {
    const { opened, view } = await shown('frozen', 'commits');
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
    return { opened, moves: view.getByRole('region', { name: 'Moved sources' }) };
  }

  it('open-related-repository-release-request movedFrom: stays under the repository', async () => {
    const { opened, moves } = await moved();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('moved', { kind: 'DATA' });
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
      'open-related-repository-release-request:movedFrom',
    ]);
    expect(url()).toBe(under(opened, '/csa-rr-1'));
  });

  it('open-related-repository-release-request movedTo: stays under the repository', async () => {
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
      'open-related-repository-release-request:movedTo',
    ]);
    expect(url()).toBe(under(opened, '/csa-rr-2'));
  });

  /**
   * The Comments tab (qits-3668) of the request awaiting approval, its review threads answered with
   * qits-release's recording in `threads`: no recorded request holds threads itself.
   */
  async function comments(threads: string) {
    const recorded = await releaseRequestAnswer('awaitingApproval');
    const at = (tail: string, query?: Record<string, string>) =>
      releaseUrl(recorded.request, tail, query);
    const { opened, view } = await shown('awaitingApproval', 'comments', async () => {
      http
        .expectOne(at('/threads', { includeRead: 'true' }))
        .flush(await goldenMaster(threads, 'listReleaseRequestThreads', 'qits-release'));
    });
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
    const diff = await goldenMaster(BUMP, 'getReleaseRequestChangeDiff', 'qits-release');
    const { opened, view } = await shown('awaitingApproval', `changes&path=${path}`, async () => {
      http
        .expectOne(at('/threads', { includeRead: 'true' }))
        .flush(await goldenMaster(THREADED, 'listReleaseRequestThreads', 'qits-release'));
      http
        .expectOne(at('/changes'))
        .flush(await goldenMaster(BUMP, 'listReleaseRequestChanges', 'qits-release'));
      http
        .expectOne(at('/dependency-changes'))
        .flush(null, { status: 404, statusText: 'Not Found' });
      if (path !== 'package.json') return;
      const asked = at('/changes/diff', { path: 'package.json' });
      await vi.waitFor(() => http.expectOne(asked, 'the diff').flush(diff));
    });
    await page.viewport(1140, 1200);
    return { opened, view, at };
  }

  it('opens a box for a comment on the chosen lines of a file’s diff', async () => {
    const { opened, view, at } = await changes('package.json');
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

  it('lists the comments on a file the fold no longer changes', async () => {
    const { opened, view } = await changes('src/app.go');
    await expect.element(view.getByText('src/app.go is not changed by this fold.')).toBeVisible();
    await expect.element(view.getByText('src/app.go:3-4')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('changes-listed-comment', { kind: 'DATA' });
  });
});
