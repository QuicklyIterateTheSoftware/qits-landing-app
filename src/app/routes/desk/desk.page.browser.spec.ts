import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page } from 'vitest/browser';
import { workLink } from '$core/work/work-briefs';
import { goldenMaster } from '../../../testing/browser/golden-master';
import { openRoute, provideAppRoute, type OpenedRoute } from '../../../testing/browser/app-route';
import { shootShellMenus } from '../../../testing/browser/shell-menus';

/**
 * Screenshots of the Desk page inside the shell (`openRoute`), at `/desk`, of no project
 * (qits-5417). The open issues are the frame's answer: none, or those of "two projects with open
 * issues".
 *
 * `listDeskTriggerMessages` is answered from qits-projects' golden masters: "a project whose desk
 * received a trigger message" (a work item's line and a release request's) and "a project whose
 * desk was addressed in a comment" (a line naming its comment, qits-2039).
 *
 * The section "The desk" (qits-5859) has its own tests below: what runs, what a new desk waits for,
 * the question before one at once, a harness that is not signed in, and no right to change it. No
 * recording has a desk that does not start: the plain spec alone shows it.
 *
 * A line's item is a declared exit (`open-desk-line`, epic qits-2000), each followed once: a
 * release request's (`releaseRequest`), a work item's (`workItem`) and a work item's at the
 * comment the line names (`workItem` with its `#comment-<id>` fragment). The page each leaves for
 * is its own spec's: its reads are answered with an error (`leftFor`).
 */

const CONVERSATION = '/projects/api/projects/qits/front-desk/conversation';
const CAPABILITIES = '/projects/api/agent-capabilities';
const REPORTED = 'a container reported its harness capabilities';
/** The desk itself (qits-5859): on Claude Code, and nobody asked for a new one. */
const RUNS = 'a desk in a conversation';

describe('DeskPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute(), workLink] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    // Back to the configured viewport, so the next spec file renders as it always does.
    await page.viewport(800, 600);
  });

  async function render(openIssues = 'a project with no work') {
    // Tall enough for every row: a screenshot shows only what is in the viewport.
    await page.viewport(1140, 1300);
    // Read by the shell (the desk icon's badge) and the page alike: the frame's answer for both.
    const opened = await openRoute('/desk', { openIssues });
    http.expectOne(CONVERSATION).flush(await goldenMaster(RUNS, 'getFrontDeskConversation'));
    await opened.idle();
    for (const cap of http.match(CAPABILITIES)) {
      cap.flush(await goldenMaster(REPORTED, 'getAgentCapabilities'));
    }
    await opened.idle();
    return {
      opened,
      request: http.expectOne('/projects/api/projects/qits/desk-triggers'),
    };
  }

  const RECEIVED = 'a project whose desk received a trigger message';
  const COMMENTED = 'a project whose desk was addressed in a comment';

  /** The page with `state`'s trigger messages. */
  async function loaded(state: string) {
    const { opened, request } = await render();
    request.flush(await goldenMaster(state, 'listDeskTriggerMessages'));
    await opened.settled();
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

  /** Opens the Desk with the open issues of two projects, each issue's own read answered. */
  async function withIssues(state = 'two projects with open issues') {
    const { opened, request } = await render(state);
    request.flush(await goldenMaster(RECEIVED, 'listDeskTriggerMessages'));
    // The state records the list alone: one issue's own read is another state's, the other's fails,
    // which draws no description.
    const issue = await goldenMaster('a project with an open issue', 'getWork');
    for (const read of http.match((req) => /^\/projects\/api\/work\/[^/?]+$/.test(req.url))) {
      if (read.request.url.endsWith(`/${issue.qualifiedId}`)) read.flush(issue);
      else read.flush(null, { status: 404, statusText: 'Not Found' });
    }
    await opened.settled();
    if (issue.description) {
      await expect
        .poll(() => {
          const div = opened.page.querySelector('app-issue-description ui-markdown > div');
          return !!div && !div.classList.contains('hidden');
        })
        .toBe(true);
    }
    return { opened, view: page.elementLocator(opened.page) };
  }

  it('lists the open issues of all projects, each with its project (qits-5417)', async () => {
    const { opened, view } = await withIssues();
    const { entities } = await goldenMaster('two projects with open issues', 'listWork');
    expect(new Set(entities.map((issue: { projectSlug?: string }) => issue.projectSlug)).size).toBe(
      2,
    );
    // The recorded issues are as old as each other, so the page keeps the service's order.
    const rows = [...opened.page.querySelectorAll('app-open-issues li')];
    expect(rows).toHaveLength(entities.length);
    for (const [i, issue] of entities.entries()) {
      await expect
        .element(view.getByRole('button', { name: issue.qualifiedId, exact: true }))
        .toBeVisible();
      expect(rows[i].textContent).toContain(issue.projectSlug);
    }
    await expect
      .element(
        page
          .getByRole('banner')
          .getByRole('link', { name: `Desk, ${entities.length} open issues`, exact: true }),
      )
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('open-issues', { kind: 'DATA' });
  });

  it('says that more issues are open than it shows (qits-5417)', async () => {
    const { opened, view } = await withIssues('more open issues than the limit of a list');
    await expect
      .element(view.getByText('Only the newest 1 open issues are shown; more are open.'))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('open-issues-cut', { kind: 'DATA' });
  });

  it('leads a project’s old Desk address to the Desk (qits-5417)', async () => {
    const opened = await openRoute((project) => `/projects/${project.slug}/desk?from=mail`);
    http
      .expectOne('/projects/api/projects/qits/desk-triggers')
      .flush(await goldenMaster(RECEIVED, 'listDeskTriggerMessages'));
    http.expectOne(CONVERSATION).flush(await goldenMaster(RUNS, 'getFrontDeskConversation'));
    await opened.idle();
    for (const cap of http.match(CAPABILITIES)) {
      cap.flush(await goldenMaster(REPORTED, 'getAgentCapabilities'));
    }
    await opened.settled();
    expect(TestBed.inject(Router).url).toBe('/desk?from=mail');
  });

  /** The outcomes recorded so far, as `interaction:outcome`. */
  const fired = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  it.each(['loaded', 'shell menus'])(
    'lists a message with its badge, times, and each line’s source, item and cause (%s)',
    async (picture) => {
      const { opened, view } = await loaded(RECEIVED);
      await expect.element(view).toMatchTextContent('delivered');
      await expect
        .element(view.getByRole('button', { name: 'contract-00000001-1580', exact: true }))
        .toBeVisible();
      await expect
        .element(view.getByRole('link', { name: 'contract-service-rr-7', exact: true }))
        .toBeVisible();
      if (picture === 'loaded') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('loaded', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'loaded');
      }
    },
  );

  it('opens a message to its text', async () => {
    const { opened, view } = await loaded(RECEIVED);
    await view.getByText('Message', { exact: true }).click();
    await commands.parkPointer();
    expect(opened.page.querySelector('li details')?.hasAttribute('open')).toBe(true);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('message-open', { kind: 'DATA' });
  });

  it('open-desk-line releaseRequest: the line’s release request opens its page', async () => {
    const { opened, view } = await loaded(RECEIVED);
    await view.getByRole('link', { name: 'contract-service-rr-7', exact: true }).click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-desk-line:releaseRequest']);
    expect(TestBed.inject(Router).url).toBe('/releases/requests/contract-service-rr-7');
  });

  it('open-work-ref opened: the line’s work item opens its page via the popover', async () => {
    const { opened, view } = await loaded(RECEIVED);
    await view.getByRole('button', { name: 'contract-00000001-1580', exact: true }).click();
    await commands.parkPointer();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('work-item-popover-open', {
        kind: 'DATA',
        viewports: ['DESKTOP'],
        reason: 'work-ref popover layout is covered in work-ref.browser.spec.ts',
      });
    await view
      .getByRole('tooltip')
      .getByRole('link', { name: 'contract-00000001-1580', exact: true })
      .click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-work-ref:opened']);
    expect(TestBed.inject(Router).url).toBe('/work/detail/contract-00000001-1580');
  });

  it('links a line that names a comment to that comment', async () => {
    const { opened, view } = await loaded(COMMENTED);
    await expect
      .element(view.getByRole('button', { name: 'contract-00000001-1', exact: true }))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('commented', { kind: 'DATA' });
  });

  it('open-work-ref opened: a line that names a comment opens the item at that comment', async () => {
    const messages = await goldenMaster(COMMENTED, 'listDeskTriggerMessages');
    const commentId = messages.messages[0].events[0].commentId;
    const { opened, view } = await loaded(COMMENTED);
    await view.getByRole('button', { name: 'contract-00000001-1', exact: true }).click();
    await view
      .getByRole('tooltip')
      .getByRole('link', { name: 'contract-00000001-1', exact: true })
      .click();
    await leftFor(opened);
    expect(fired()).toEqual(['open-work-ref:opened']);
    expect(TestBed.inject(Router).url).toBe(
      `/work/detail/contract-00000001-1#comment-${commentId}`,
    );
  });

  it.each(['loading', 'error'])(
    'marks the page as loading, then says it failed, with Retry (%s)',
    async (picture) => {
      const { opened, request } = await render();
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('img', { name: 'Loading' })).toBeVisible();
      if (picture === 'loading') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('loading', { kind: 'PENDING' });
      }
      request.flush(null, { status: 500, statusText: 'Server Error' });
      await opened.settled();
      await expect
        .element(view.getByRole('alert'))
        .toMatchTextContent('The desk trigger messages could not be read.');
      await expect.element(view.getByRole('button', { name: 'Retry' })).toBeVisible();
      if (picture === 'error') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('error', { kind: 'ERROR' });
      }
    },
  );

  describe('the desk itself (qits-5859)', () => {
    const HARNESS = '/projects/api/projects/qits/front-desk/harness';
    const WAITS = 'a desk whose conversation is to be replaced';
    const FORCED = 'a desk whose conversation is to end at once';
    const SIGNED_OUT = 'a desk whose chosen harness is not signed in';

    /** The page in `state` of the desk, with one message. */
    async function desk(state: string, width = 1140, height = 1000) {
      await page.viewport(width, height);
      const opened = await openRoute('/desk');
      http.expectOne(CONVERSATION).flush(await goldenMaster(state, 'getFrontDeskConversation'));
      await opened.idle();
      for (const cap of http.match(CAPABILITIES)) {
        cap.flush(await goldenMaster(REPORTED, 'getAgentCapabilities'));
      }
      http
        .expectOne('/projects/api/projects/qits/desk-triggers')
        .flush(await goldenMaster(RECEIVED, 'listDeskTriggerMessages'));
      await opened.settled();
      return {
        opened,
        view: page.elementLocator(opened.page),
        frame: page.elementLocator(opened.frame),
      };
    }

    it('says what a new desk waits for, and offers to keep this one', async () => {
      const { view, frame } = await desk(WAITS);
      await expect
        .element(view.getByText('It waits for this: the desk works: its turn must end first.'))
        .toBeVisible();
      await expect.element(view.getByRole('button', { name: 'Keep this desk' })).toBeVisible();
      await expect.element(frame).toMatchScreenshot('desk-waits', { kind: 'DATA' });
    });

    it('says that a new desk comes at once, and which harness it runs', async () => {
      const { view, frame } = await desk(FORCED);
      await expect
        .element(view.getByText('A new desk starts at once, whatever this one does.'))
        .toBeVisible();
      await expect.element(view.getByRole('radio', { name: 'Antigravity' })).toBeChecked();
      await expect.element(frame).toMatchScreenshot('desk-at-once', { kind: 'DATA' });
    });

    it('asks before a new desk now, and names what is lost', async () => {
      const { view, frame } = await desk(WAITS);
      await view.getByRole('button', { name: 'New desk now' }).click();
      await commands.parkPointer();
      const question = view.getByRole('alertdialog', { name: 'Start a new desk now?' });
      await expect.element(question).toMatchTextContent('its subagents');
      await expect.element(frame).toMatchScreenshot('desk-asks', { kind: 'DATA' });
    });

    it('says that the chosen harness is not signed in, and what that holds up', async () => {
      const { view, frame } = await desk(SIGNED_OUT);
      await expect
        .element(view.getByRole('radio', { name: 'Antigravity – not signed in' }))
        .toBeChecked();
      await expect.element(view.getByText('No new desk can begin now')).toBeVisible();
      await expect.element(frame).toMatchScreenshot('desk-signed-out', { kind: 'DATA' });
    });

    it('shows no buttons to somebody without the right', async () => {
      const { opened, view, frame } = await desk(RUNS);
      await view.getByRole('radio', { name: 'Antigravity' }).click();
      await opened.idle();
      http.expectOne(HARNESS).flush(null, { status: 403, statusText: 'Forbidden' });
      await opened.idle();
      http.expectOne(CONVERSATION).flush(await goldenMaster(RUNS, 'getFrontDeskConversation'));
      await opened.settled();
      await commands.parkPointer();
      await expect.element(view.getByText('You can see the desk but not change it')).toBeVisible();
      expect(view.getByRole('button', { name: /desk/i }).elements()).toHaveLength(0);
      await expect.element(frame).toMatchScreenshot('desk-read-only', { kind: 'DATA' });
    });

    it('says that the desk could not be read', async () => {
      await page.viewport(1140, 1000);
      const opened = await openRoute('/desk');
      http.expectOne(CONVERSATION).flush(null, { status: 500, statusText: 'Server Error' });
      http
        .expectOne('/projects/api/projects/qits/desk-triggers')
        .flush(await goldenMaster(RECEIVED, 'listDeskTriggerMessages'));
      await opened.settled();
      await expect
        .element(page.elementLocator(opened.page).getByText('The desk could not be read.'))
        .toBeVisible();
      await expect
        .element(page.elementLocator(opened.frame))
        .toMatchScreenshot('desk-not-read', { kind: 'ERROR' });
    });

    it.each([
      ['phone', 390, 1400],
      ['tablet', 768, 1200],
    ])('fits a %s without scrolling sideways, with the question open', async (_, width, height) => {
      const { opened, view } = await desk(WAITS, width, height);
      await view.getByRole('button', { name: 'New desk now' }).click();
      await commands.parkPointer();
      await expect.element(view.getByRole('alertdialog')).toBeVisible();
      expect(opened.page.scrollWidth).toBeLessThanOrEqual(opened.page.clientWidth);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    });
  });
});
