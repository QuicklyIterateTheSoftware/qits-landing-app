import { HttpTestingController, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page, userEvent } from 'vitest/browser';
import { workLink } from '$core/work/work-briefs';
import { answerActingAgents } from '../../../../../../../testing/browser/acting-agents';
import { goldenMaster } from '../../../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../../testing/browser/app-route';
import {
  repositoryReleaseRequests,
  type ReleaseRequestList,
} from '../../../../../../../testing/browser/release-requests';
import { shootShellMenus } from '../../../../../../../testing/browser/shell-menus';
import { trailText } from '../../../../../../../testing/browser/trail';

const REPOSITORIES = 'a project with repository rows, asked for by its slug';
/** qits-release's requests running, next and waiting (qits-3953). */
const STEPS = 'a project with steps running, next and waiting';
const NOW = new Date('2026-01-01T02:00:00Z');

/**
 * Screenshots of a repository's Release requests page (qits-2506): `contract-service` of the
 * githost's "a project with repository rows" (qits-3387), its requests from `release-requests.ts`:
 * `ended` (csa-rr-3 withdrawn, csa-rr-2 released, csa-rr-1 finalized; `state=all`, the default and
 * the released and closed filters) and `frozen` (the open ones, no state). The repository's
 * id is the recorded listing's, answered by URL. A row opens the request under the repository
 * (`open-repository-release-request`), a work item it carries opens that item's page; the sidebar's other entries are followed from here
 * (`open-sidebar-repository-page`).
 */
describe('RepositoryReleaseRequestsPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    TestBed.configureTestingModule({ providers: [provideAppRoute(), workLink] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    vi.useRealTimers();
    await page.viewport(800, 600);
  });

  /** The page at `query`, the repositories answered; `requests` its read, still open. */
  async function open(query = '') {
    await page.viewport(1140, 900);
    const opened = await openRoute(
      (project) => `/projects/${project.slug}/components/contract-service/release-requests${query}`,
    );
    const repositories = await goldenMaster(
      REPOSITORIES,
      'listProjectRepositoryRecords',
      'qits-githost',
    );
    http.expectOne(`/githost/api/projects/${opened.project.slug}/repositories`).flush(repositories);
    await opened.settled();
    return {
      opened,
      requests: (): TestRequest =>
        http.expectOne(
          (r) =>
            r.url.split('?')[0] === `/release/api/repositories/contract-service/release-requests`,
        ),
    };
  }

  async function render(query = '', list: ReleaseRequestList = 'ended'): Promise<OpenedRoute> {
    const reads = await open(query);
    reads.requests().flush(await repositoryReleaseRequests(list));
    await reads.opened.settled();
    return reads.opened;
  }

  async function leftFor(opened: OpenedRoute) {
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const pending = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of pending) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = pending.length ? 0 : quiet + 1;
    }
  }

  const rows = (opened: OpenedRoute) =>
    [...opened.page.querySelectorAll('ul[aria-label="Release requests"] > li')].map((row) =>
      row.querySelector('a')?.textContent?.trim(),
    );
  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);
  const sidebar = () => page.getByRole('navigation', { name: 'qits' });

  it.each(['all', 'shell menus'])(
    'lists every request by default, newest first, past released ones included (%s)',
    async (picture) => {
      const reads = await open();
      const request = reads.requests();
      expect(request.request.urlWithParams).toContain(
        `?project=${reads.opened.project.slug}&state=all`,
      );
      request.flush(await repositoryReleaseRequests('ended'));
      await reads.opened.settled();
      expect(rows(reads.opened)).toEqual(['csa-rr-3', 'csa-rr-2', 'csa-rr-1']);
      await expect
        .element(sidebar().getByRole('link', { name: 'Release requests' }))
        .toHaveAttribute('aria-current', 'page');
      if (picture === 'all') {
        await expect
          .element(page.elementLocator(reads.opened.frame))
          .toMatchScreenshot('all', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(reads.opened, 'all');
      }
    },
  );

  it('narrows to the released ones at ?state=released', async () => {
    const opened = await render('?state=released');
    expect(rows(opened)).toEqual(['csa-rr-2', 'csa-rr-1']);
  });

  it('narrows to the rejected and withdrawn ones at ?state=closed', async () => {
    const opened = await render('?state=closed');
    expect(rows(opened)).toEqual(['csa-rr-3']);
  });

  it('asks for the open ones at ?state=open', async () => {
    const reads = await open('?state=open');
    const request = reads.requests();
    expect(request.request.urlWithParams).not.toContain('state=');
    request.flush(await repositoryReleaseRequests('frozen'));
    await reads.opened.settled();
    expect(rows(reads.opened)).toEqual(['csa-rr-1', 'csa-rr-2']);
    await expect
      .element(page.elementLocator(reads.opened.frame))
      .toMatchScreenshot('open', { kind: 'DATA' });
  });

  // qits-3953: the rows keep the order work runs in, each with its place in the queue: running,
  // next #1 (waiting until its target has memory free) and waiting (queued behind it).
  it('keeps the order work runs in, and shows each request’s place in the queue', async () => {
    const reads = await open('?state=open');
    const answer = await goldenMaster(STEPS, 'listRepositoryReleaseRequests', 'qits-release');
    reads.requests().flush(answer);
    await reads.opened.settled();
    // The open ones only: the finalized csa-rr-1 is left out.
    expect(rows(reads.opened)).toEqual(['csa-rr-2', 'csa-rr-3', 'csa-rr-4']);
    const view = page.elementLocator(reads.opened.page);
    await expect
      .element(view)
      .toMatchTextContent(
        `build/npm test: Waiting: target ${answer.requests[1].placement.waitNode} has 4000 of 10000 MB free`,
      );
    await expect.element(view.getByText('next #1')).toBeVisible();
    await expect
      .element(page.elementLocator(reads.opened.frame))
      .toMatchScreenshot('queue', { kind: 'DATA' });
  });

  // qits-3087: each open row can be called off; the first press asks for a reason and a second.
  it('offers Withdraw on each open request, asking twice', async () => {
    const opened = await render('?state=open', 'frozen');
    const list = page.elementLocator(opened.page).getByRole('list', { name: 'Release requests' });
    expect(
      opened.page.querySelectorAll('ul[aria-label="Release requests"] app-release-withdraw button')
        .length,
    ).toBe(2);
    await list.getByRole('button', { name: 'Withdraw' }).first().click();
    await opened.settled();
    await expect.element(list.getByRole('button', { name: 'Confirm withdraw?' })).toBeVisible();
    await expect.element(list.getByRole('textbox').first()).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('withdraw-confirm', { kind: 'DATA' });
  });

  it('offers no Withdraw on a released or withdrawn request', async () => {
    const opened = await render();
    // rr-3 is withdrawn, rr-2 released, rr-1 finalized: none can be called off.
    expect(
      opened.page.querySelectorAll(
        'ul[aria-label="Release requests"] app-release-withdraw:not(.hidden)',
      ).length,
    ).toBe(0);
  });

  it('names the agent that approved, a link', async () => {
    const opened = await render('', 'by agents');
    await answerActingAgents(http, ['standing']);
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view).toMatchTextContent('approved by developer, ');
    await expect
      .element(view.getByRole('button', { name: 'developer', exact: true }))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('by-agents', { kind: 'DATA' });
  });

  it('opens an Agent InfoCard popover for the approving agent', async () => {
    const opened = await render('', 'by agents');
    await answerActingAgents(http, ['standing']);
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'developer', exact: true }).click();
    await opened.settled();
    await answerActingAgents(http, ['standing']);
    await opened.settled();
    await expect.element(view.getByRole('group', { name: 'developer', exact: true })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('agent-popover', { kind: 'DATA' });
  });

  it('says when nothing matches the filter', async () => {
    const reads = await open('?state=open');
    reads.requests().flush(await repositoryReleaseRequests('ended'));
    await reads.opened.settled();
    await expect
      .element(page.elementLocator(reads.opened.page))
      .toMatchTextContent('No release request of contract-service matches this filter.');
    await expect
      .element(page.elementLocator(reads.opened.frame))
      .toMatchScreenshot('empty', { kind: 'NO_DATA' });
  });

  it('open-repository-release-request request: a row opens the request under the repository', async () => {
    const opened = await render();
    await userEvent.click(page.elementLocator(opened.page).getByRole('link', { name: 'csa-rr-2' }));
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/contract-service/release-requests/csa-rr-2`,
    );
    expect(reached()).toEqual(['open-repository-release-request:request']);
  });

  it('open-work-ref opened: a work item a request carries opens in its own project', async () => {
    const reads = await open('?state=open');
    const answer = await goldenMaster(STEPS, 'listRepositoryReleaseRequests', 'qits-release');
    reads.requests().flush(answer);
    await reads.opened.settled();
    const view = page.elementLocator(reads.opened.page);
    await userEvent.click(view.getByRole('button', { name: 'qits-12' }).first());
    await commands.parkPointer();
    await expect
      .element(page.elementLocator(reads.opened.frame))
      .toMatchScreenshot('work-item-popover-open', {
        kind: 'DATA',
        viewports: ['DESKTOP'],
        reason: 'work-ref popover layout is covered in work-ref.browser.spec.ts',
      });
    await userEvent.click(view.getByRole('tooltip').getByRole('link', { name: 'qits-12' }));
    await leftFor(reads.opened);
    expect(TestBed.inject(Router).url).toBe('/work/detail/qits-12');
    expect(reached()).toEqual(['open-work-ref:opened']);
  });

  it.each([
    ['code', 'Code', '/code'],
    ['commits', 'Commits', '/commits'],
    ['artifacts', 'Artifacts', '/artifacts'],
    ['docs', 'Docs', '/docs'],
    ['contracts', 'Contracts', '/contracts'],
    ['entities', 'Entities', '/entities'],
    ['uiBuilder', 'UI builder', '/ui-builder'],
  ])('open-sidebar-repository-page %s: the sidebar’s %s opens it', async (key, label, rest) => {
    const opened = await render();
    await userEvent.click(sidebar().getByRole('link', { name: label, exact: true }));
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/contract-service${rest}`,
    );
    expect(reached()).toEqual([`open-sidebar-repository-page:${key}`]);
  });

  it('names the repository’s layer in the trail, not the page: Qits › <project> › <repo> (qits-2570)', async () => {
    const opened = await render();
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
});
