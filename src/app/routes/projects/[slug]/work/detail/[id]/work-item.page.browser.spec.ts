import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page, userEvent, type Locator } from 'vitest/browser';
import { provideTestPlatformOrigins } from '../../../../../../../testing/platform-origins';
import { goldenMaster } from '../../../../../../../testing/browser/golden-master';
import { answerNamedRepositories } from '../../../../../../../testing/browser/named-repositories';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../../testing/browser/shell-menus';
import { shootWidth, WIDTHS } from '../../../../../../../testing/browser/shoot-width';
import { shootWorkRefPreview } from '../../../../../../../testing/browser/work-ref-preview';
import {
  answerWrapperClosings,
  WRAPPER_CLOSINGS,
} from '../../../../../../../testing/browser/recorded-work';
import { readsWorkList, workListReads } from '../../../../../../../testing/browser/work-reads';

/**
 * Screenshots of one work item's page and its actions inside the shell (`openRoute`; the page sits
 * outside the work tabs), answered with qits-projects' golden masters and the archetype registry.
 * Every screenshot is of the whole page (the frame), the viewport made tall enough to hold all of
 * it (`fitWholePage`):
 *
 * - each archetype (and each ticket type) from its own detail state ("an epic in detail", …): the
 *   page with the item's own reads (description, facts, dossier, comments);
 * - the actions for several statuses, each item from a state of its own that records its reads
 *   ("a reported ticket", "a refined epic", "a dropped ticket", …, and "an epic with features and
 *   tasks"' open feature): the page in full, its actions and its body. A press answers with the
 *   move or dispatch the same state recorded; done work, whose page shows no action, comes from
 *   "a project with work in every status", which records no item reads (they answer 404);
 * - a VERIFIED ticket's wrapper closing (qits-1873): the IN_FLIGHT ticket of "a project with
 *   VERIFIED tickets in every wrapper verdict", from its work, its `getWork` and its closings, its
 *   empty thread and dossier from "a reported ticket" (the state records neither: a 404 would fail
 *   the body's load);
 * - what an item needs (epic qits-1899): the READY_FOR_DEV ticket of "a ticket that needs another",
 *   its "needs" badge and its Needs panel, from its work and its `getWork`, its empty thread and
 *   dossier from "a reported ticket" (the state records neither: a 404 would fail the body's load);
 * - a ticket made from an error issue (qits-2538): the bug of "a ticket made from an error issue",
 *   its "Made from error issue" link, from its `getWork`, its empty thread and dossier from "a
 *   reported ticket" (the state records neither: a 404 would fail the body's load). The state records
 *   the project's work only filtered by the issue (`listProjectWork?errorIssue=`), which answers the
 *   work read here: it holds the ticket alone.
 *
 * - a given-up branch (qits-5025): the ticket of "a ticket with a given-up branch", which records its
 *   `getWork` alone: the project's work (so the title and the status), the thread and the dossier are
 *   "a reported ticket"'s, whose ticket has the same qualified id. One width per test
 *   (`shootWidth`).
 *
 * The workspaces come from qits-workspaces' golden masters, whose ids are those of the "… in
 * detail" states: the open workspaces (a frame read `openRoute` answers) from "a project with
 * workspaces bound to work items", and each item's own (`answerWorkspaces`): the bug ticket's
 * history, and "a work item with no workspaces" for every other item. The project's ACTIVE agents
 * (the agents menu, a frame read) are that state's empty list: refused, the menu `shootShellMenus`
 * opens would show its "Failed to load" icon.
 *
 * The page follows transitions through the event stream; the stream here never connects.
 *
 * The links only this page draws are declared exits (epic qits-2000), each followed once: the
 * Refinement room action (`open-refinement-room` `room`, qits-3086, shown by
 * `actions-reported-ticket`), a
 * given-up branch's commit (`app-work-given-up`'s `open-given-up-commit` `commit`, shown by
 * `detail-ticket-given-up`), a
 * workspace in the item's history (`app-work-workspaces`' `open-workspace-agent` `open`, shown by
 * `workspaces-history`), and a ticket's error issue (`app-ticket-detail`'s
 * `open-ticket-error-issue` `issue`, shown by `detail-ticket-error-issue`). The page it leaves for is not this spec's: its reads are
 * answered with an error (`leftFor`).
 */

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const PROJECTS = 'https://projects.test';
const EVERY_STATUS = 'a project with work in every status';
const IMPLEMENTED = 'an implemented ticket';
const REPORTED = 'a reported ticket';
const VERIFIED = 'a verified ticket';
const DROPPED = 'a dropped ticket';
const REFINED_EPIC = 'a refined epic';
const READY_EPIC = 'a ready for dev epic';
/** A VERIFIED epic off the board (no board at that status), one feature holding one task. */
const VERIFIED_EPIC = 'a verified epic';
/** An epic, its features and their tasks; its `getWork` and thread are its open feature's. */
const FEATURES = 'an epic with features and tasks';
/** The title of the ticket each ticket status state records (but "a verified ticket"). */
const TICKET = 'Database runs out of connection slots during deploys';
/** The title of the epic each epic status state records. */
const EPIC = 'Work item actions';
/**
 * A READY_FOR_DEV ticket needing another ticket at VERIFIED, not met (epic qits-1899; recorded by
 * qits-projects from 2026.1106.140436 on).
 */
const NEEDS = 'a ticket that needs another';
/**
 * How a test answers the item's own reads (`answerDetail`): not at all (404), from the state's
 * recordings, or its item alone with the thread and dossier of another state (`item`: the item of yet
 * another one, which records nothing but the item).
 */
type Detail = boolean | { readonly thread: string; readonly item?: string };
/** A ticket one of whose branches somebody gave up (qits-5025): the item alone. */
const GIVEN_UP = 'a ticket with a given-up branch';
/** A bug ticket made from an error issue (qits-2538). */
const FROM_ISSUE = 'a ticket made from an error issue';
/**
 * States over a seed of their own, whose frozen ids may also be ids qits-workspaces' bound state
 * names: no item there has a workspace (`answerWorkspaces`). The action screenshots' status states
 * are such states, and they do collide: each epic status state's epic has the bug ticket's id,
 * whose history and open workspace the bound state records.
 */
const UNBOUND: ReadonlySet<string> = new Set([
  WRAPPER_CLOSINGS,
  NEEDS,
  FROM_ISSUE,
  IMPLEMENTED,
  REPORTED,
  VERIFIED,
  DROPPED,
  REFINED_EPIC,
  READY_EPIC,
  VERIFIED_EPIC,
  FEATURES,
]);
/** qits-workspaces' states. */
const BOUND = 'a project with workspaces bound to work items';
const NONE = 'a work item with no workspaces';

/** Waits until every image in `element` has loaded (the stubbed figure). */
async function figuresLoaded(element: Locator) {
  await Promise.all(
    [...element.element().querySelectorAll('img')].map((img) =>
      img.complete ? Promise.resolve() : new Promise((done) => img.addEventListener('load', done)),
    ),
  );
}

describe('WorkItemPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    // As wide as the page was, plus the sidebar.
    await page.viewport(1040, 600);
    TestBed.configureTestingModule({
      providers: [
        provideAppRoute(),
        // Where the epic's dossier figures load from (stubbed: `stubFigure`).
        provideTestPlatformOrigins({ projects: PROJECTS }),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  /**
   * Answers the item's own reads (its `qitsResource`s, qits-2146): from `state`'s recordings when `recorded`,
   * else with 404 (an error answer is a status only): the body then shows its children only. With
   * `{ thread }`, the item from `state`'s `getWork` and its thread and dossier from the `thread`
   * state's recordings (a state recording the item alone, its body shown in full).
   */
  async function answerDetail(state: string, ref: string, recorded: Detail) {
    const items = http.match(`/projects/api/work/${ref}`);
    expect(items.length).toBeLessThanOrEqual(1);
    const thread = http.expectOne(`/projects/api/work/${ref}/comments`);
    if (!recorded) {
      items[0]?.flush(null, { status: 404, statusText: 'Not Found' });
      thread.flush(null, { status: 404, statusText: 'Not Found' });
      return;
    }
    const from = typeof recorded === 'object' ? (recorded.item ?? state) : state;
    const entity = await goldenMaster(from, 'getWork');
    items[0]?.flush(entity);
    const rest = typeof recorded === 'object' ? recorded.thread : state;
    thread.flush(await goldenMaster(rest, 'listWorkComments'));
    await settle();
    // The dossier's reads wait for the item's archetype; their resources start them in an effect.
    TestBed.tick();
    await settle();
    if (entity.archetype === 'EPIC') {
      http
        .expectOne(`/projects/api/work/${ref}/dossier`)
        .flush(await goldenMaster(rest, 'listWorkDossier'));
      http
        .expectOne(`/projects/api/work/${ref}/dossier-assets`)
        .flush(await goldenMaster(rest, 'listWorkDossierAssets'));
    }
    if (entity.archetype === 'TICKET') {
      http
        .expectOne(`/projects/api/work/${ref}/dossier`)
        .flush(await goldenMaster(rest, 'listWorkDossier'));
    }
  }

  /**
   * Answers the item's own workspaces: "a project with workspaces bound to work items"' list for
   * the item it records (the bug ticket), and for any other item "a work item with no workspaces"
   * (its answer names no id). In an `UNBOUND` state every item's workspaces are "a work item with no
   * workspaces" (and the open workspaces, `render`'s, "no work item has an open workspace").
   */
  async function answerWorkspaces(state: string) {
    await settle();
    const bug = (await goldenMaster('a bug ticket in detail', 'getWork')).qualifiedId;
    for (const read of http.match((r) =>
      /^\/workspaces\/api\/work\/[^/]+\/workspaces$/.test(r.url),
    )) {
      const bound = !UNBOUND.has(state) && read.request.url.split('/')[4] === bug;
      read.flush(
        await goldenMaster(bound ? BOUND : NONE, 'listWorkItemWorkspaces', 'qits-workspaces'),
      );
    }
  }

  /**
   * The page of the entity titled `title` in `state`'s recorded work, inside the shell
   * (`openRoute`), every request answered from a recording: the work from `state`, the wrapper
   * closings a VERIFIED ticket's line asks for (`answerWrapperClosings`), the item's own reads from
   * `state` when `detail` (`answerDetail`). Gives the page (`element`) and the frame around it.
   */
  async function render(state: string, title: string, detail: Detail = false) {
    const work = await goldenMaster(state, 'listProjectWork');
    const entity = work.entities.find((e: { title: string }) => e.title === title);
    const opened = await openRoute(
      (project) => `/projects/${project.slug}/work/detail/${entity.qualifiedId}`,
      {
        workspaces: UNBOUND.has(state) ? 'no work item has an open workspace' : BOUND,
        agents: NONE,
        work: 'unanswered',
      },
    );
    workListReads(http, opened.project.slug).flush(work);
    await opened.settled();
    await answerWrapperClosings(http, opened.project.slug);
    // The page's actions come from the archetype registry.
    http
      .expectOne('/projects/api/work/archetypes')
      .flush(await goldenMaster('the archetype registry', 'listWorkArchetypes'));
    await answerDetail(state, entity.qualifiedId, detail);
    await answerWorkspaces(state);
    await opened.settled();
    await answerNamedRepositories(http);
    await opened.settled();
    const view = opened.frame.querySelector<HTMLElement>('app-work-item-page')!;
    return { element: page.elementLocator(view), frame: page.elementLocator(opened.frame), opened };
  }

  /**
   * Lets the navigation an exit started finish, and answers every read the page it left for makes
   * — its frame reads included — with a 404 (an error answer is only a status): that page is its
   * own spec's, so none of its reads may show as answered from a golden master in the route ledger
   * (`idle()`, not `settled()`, qits-2056). Answers in rounds, as a read may follow another's
   * answer, until a round leaves nothing open.
   */
  async function leftFor(opened: OpenedRoute) {
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const open = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of open) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = open.length ? 0 : quiet + 1;
    }
  }

  /** The outcomes the test reached, as their marks name them. */
  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  /**
   * Makes the viewport tall enough for the whole page, so a screenshot holds all of it at every
   * width it is shot at (each is as tall as the viewport, `toMatchScreenshot`). The page is
   * measured at the phone's width, where it is tallest: there the document scrolls and the frame
   * grows with the page (the shell's `<main>` scrolls on its own from 768px up only).
   */
  async function fitWholePage(opened: OpenedRoute) {
    const width = window.innerWidth;
    await page.viewport(390, 844);
    await opened.settled();
    // A read this case forgot to answer draws the spinner's error icon over the body instead of
    // failing outright (`ui-spinner`'s overlay, hidden with `display:none` while there is no
    // error): catch it here rather than let it reach a baseline.
    expect(
      page.elementLocator(opened.frame).getByRole('img', { name: 'Failed to load' }).elements(),
    ).toHaveLength(0);
    const height = opened.frame.scrollHeight;
    await page.viewport(width, Math.max(height, 900) + 40);
    await opened.settled();
  }

  /** Presses the button labelled `label`, and returns the request it sent. */
  async function press(element: Locator, label: string, url: string) {
    await userEvent.click(element.getByRole('button', { name: label, exact: true }));
    await settle();
    const request = http.expectOne(url);
    return request;
  }

  /** The Agent group holds exactly these buttons (by name: Dispatch's popover is text too). */
  async function agentButtons(element: Locator, names: readonly string[]) {
    const agent = element.getByRole('group', { name: 'Agent' });
    for (const name of names) {
      await expect.element(agent.getByRole('button', { name, exact: true })).toBeVisible();
    }
    expect(agent.getByRole('button').elements()).toHaveLength(names.length);
  }

  /** Lets an answer reach the page. */
  async function answered() {
    await settle();
    await settle();
    await commands.parkPointer();
  }

  describe('each archetype, from its own detail state', () => {
    beforeEach(async () => {
      // The epic's dossier figure: its bytes are not recorded, so a grey stand-in.
      await commands.stubFigure(`${PROJECTS}/projects/api/work/*/dossier-assets/*/content`);
    });

    it('an epic: description, features, dossier with its figure, comments', async () => {
      const { element, frame, opened } = await render(
        'an epic in detail',
        'Export invoices for the accountants',
        true,
      );
      await expect.element(element.getByRole('heading', { name: 'Why' })).toBeVisible();
      const features = element.getByRole('region', { name: 'Features' });
      await expect.element(features.getByRole('link', { name: 'CSV export' })).toBeVisible();
      const dossier = element.getByRole('region', { name: 'Dossier' });
      await expect.element(dossier).toMatchTextContent('Data flow');
      await expect
        .element(dossier.getByRole('img', { name: 'Export data flow' }))
        .toHaveAttribute(
          'src',
          expect.stringMatching(/^https:\/\/projects\.test\/projects\/api\//),
        );
      await expect
        .element(element.getByRole('region', { name: 'Comments' }))
        .toMatchTextContent('Agreed. Start with the CSV export.');
      await figuresLoaded(element);
      await fitWholePage(opened);
      await expect.element(frame).toMatchScreenshot('detail-epic', { kind: 'DATA' });
    });

    it('an epic on the board: its features are its own board, five columns', async () => {
      const { element } = await render(
        'an epic in detail',
        'Export invoices for the accountants',
        true,
      );
      const features = element.getByRole('region', { name: 'Features' });
      const headings = [
        ...features.element().querySelectorAll('ui-board > div:first-child > div'),
      ].map((h) => h.textContent?.replace(/\d+/g, '').trim());
      expect(headings.filter(Boolean)).toEqual([
        'Ready for Dev',
        'Implementing',
        'Implemented',
        'Verifying',
        'Verified',
      ]);
      // The page names the epic already: the board has no bar of its own.
      expect(features.element().querySelector('app-epic-board header')).toBeNull();
      expect(features.element().querySelectorAll('ui-board-row')).toHaveLength(2);
      expect(features.element().querySelector('app-feature-list-row')).toBeNull();
    });

    it('an epic off the board: its features as rows, as before', async () => {
      const { element, frame, opened } = await render(VERIFIED_EPIC, 'Verified epic', true);
      const features = element.getByRole('region', { name: 'Features' });
      await expect.element(features.getByRole('link', { name: 'A feature' })).toBeVisible();
      expect(features.element().querySelector('app-epic-board')).toBeNull();
      expect(features.element().querySelectorAll('app-feature-list-row')).toHaveLength(1);
      await fitWholePage(opened);
      await expect
        .element(frame)
        .toMatchScreenshot('detail-verified-epic-features', { kind: 'DATA' });
    });

    it('a feature: description, tasks, comments', async () => {
      const { element, frame, opened } = await render('a feature in detail', 'PDF export', true);
      // No "Depends on" any more (epic qits-1899): what it needs is the Needs panel.
      await expect.element(element).not.toMatchTextContent('Depends on');
      await expect
        .element(element.getByRole('region', { name: 'Tasks' }))
        .toMatchTextContent('Render one invoice as PDF');
      await expect.element(element).toMatchTextContent('Render one invoice as an A4 PDF');
      await expect
        .element(element.getByRole('region', { name: 'Comments' }))
        .toMatchTextContent('Started on the renderer.');
      await fitWholePage(opened);
      await expect.element(frame).toMatchScreenshot('detail-feature', { kind: 'DATA' });
    });

    it('a task: repository, progress, description, comments', async () => {
      const { element, frame, opened } = await render(
        'a task in detail',
        'Download button on the invoice list',
        true,
      );
      await expect.element(element).toMatchTextContent('Implemented1 Jan 2026, 00:00');
      await expect.element(element).not.toMatchTextContent('Depends on');
      await expect
        .element(element.getByRole('region', { name: 'Features' }))
        .not.toBeInTheDocument();
      await fitWholePage(opened);
      await expect.element(frame).toMatchScreenshot('detail-task', { kind: 'DATA' });
    });

    it.each([
      ['bug', 'a bug ticket in detail', 'Invoice totals are off by one cent', 'Affected invoices'],
      [
        'improvement',
        'an improvement ticket in detail',
        'Remember the last export format',
        'No pages yet',
      ],
      [
        'maintenance',
        'a maintenance ticket in detail',
        'Release request for billing-service is stuck',
        'What the platform saw',
      ],
    ])(
      'a %s ticket: its facts, description, dossier, comments',
      async (type, state, title, dossier) => {
        const { element, frame, opened } = await render(state, title, true);
        await expect.element(element).toMatchTextContent(`Type${type}`);
        await expect
          .element(element.getByRole('region', { name: 'Dossier' }))
          .toMatchTextContent(dossier);
        await fitWholePage(opened);
        await expect.element(frame).toMatchScreenshot(`detail-${type}-ticket`, { kind: 'DATA' });
      },
    );
  });

  // qits-1873: a VERIFIED ticket's facts say how its wrapper closing stands, the request linked.
  it('a verified ticket riding a pending wrapper request', async () => {
    const { element, frame, opened } = await render(
      WRAPPER_CLOSINGS,
      'Riding a pending wrapper request',
      { thread: REPORTED },
    );
    const line = element.getByText('Closes with', { exact: false });
    await expect
      .element(line)
      .toHaveTextContent('Closes with contract-00000001-contract-00000001-rr-1, pending');
    await expect
      .element(line.getByRole('link', { name: 'contract-00000001-contract-00000001-rr-1' }))
      .toHaveAttribute(
        'href',
        '/projects/contract-00000001/releases/requests/contract-00000001-contract-00000001-rr-1',
      );
    await fitWholePage(opened);
    await expect
      .element(frame)
      .toMatchScreenshot('detail-ticket-wrapper-closing', { kind: 'DATA' });
  });

  // Epic qits-1899: the item's "needs" badge beside its facts, and its Needs panel below the body:
  // the needed ticket linked, at VERIFIED, now REFINED, not met.
  it.each(['detail-needs', 'shell menus', 'link preview'])(
    'a ticket that needs another: its badge and its Needs panel (%s)',
    async (picture) => {
      const { element, frame, opened } = await render(NEEDS, 'Render work ids in the list', {
        thread: REPORTED,
      });
      const badge = element.getByText('needs 1');
      await expect.element(badge).toBeVisible();
      const panel = element.getByRole('region', { name: 'Needs' });
      await expect
        .element(panel.getByRole('link', { name: 'Ticket: contract-00000001-1' }))
        .toHaveAttribute('href', '/projects/contract-00000001/work/detail/contract-00000001-1');
      await expect.element(panel).toMatchTextContent('at verified');
      await expect.element(panel).toMatchTextContent('(now refined)');
      await expect.element(panel).toMatchTextContent('not met');
      await fitWholePage(opened);
      await commands.parkPointer();
      if (picture === 'detail-needs') {
        await expect.element(frame).toMatchScreenshot('detail-needs', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'detail-needs');
      }
      if (picture === 'link preview') {
        await shootWorkRefPreview(
          opened,
          'detail-needs',
          panel.getByRole('link', { name: 'Ticket: contract-00000001-1' }).element() as HTMLElement,
        );
      }
    },
  );

  // qits-2538: a ticket made from an error issue links the issue's page above its facts.
  describe('a ticket made from an error issue', () => {
    const TITLE = 'Export answers 500 for an empty quarter';
    const FINGERPRINT = '0123456789abcdef0123456789abcdef';

    it('says which error issue it was made from, linked', async () => {
      const { element, frame, opened } = await render(FROM_ISSUE, TITLE, { thread: REPORTED });
      const line = element.getByText('Made from error issue', { exact: false });
      await expect.element(line).toMatchTextContent(`Made from error issue ${FINGERPRINT}`);
      await expect
        .element(line.getByRole('link', { name: FINGERPRINT }))
        .toHaveAttribute(
          'href',
          `/projects/${opened.project.slug}/observability/errors/${FINGERPRINT}`,
        );
      await fitWholePage(opened);
      await commands.parkPointer();
      await expect.element(frame).toMatchScreenshot('detail-ticket-error-issue', { kind: 'DATA' });
    });

    it('open-ticket-error-issue issue: the link opens the error issue’s page', async () => {
      const { element, opened } = await render(FROM_ISSUE, TITLE, { thread: REPORTED });
      // The pinned actions float over the link at this width: a click on the element itself.
      (element.getByRole('link', { name: FINGERPRINT }).element() as HTMLElement).click();
      await leftFor(opened);
      expect(reached()).toEqual(['open-ticket-error-issue:issue']);
      expect(outcomeRecords()[0].url).toBe(
        `/projects/${opened.project.slug}/observability/errors/${FINGERPRINT}`,
      );
    });
  });

  // qits-5025: a branch somebody gave up, below the body: what it was, why, and the way back.
  describe('a ticket with a given-up branch', () => {
    const shown = () => render(REPORTED, TICKET, { thread: REPORTED, item: GIVEN_UP });

    it.each(WIDTHS)('shows the branch, the reason and the way back (%s)', async (width) => {
      const { element, opened } = await shown();
      const given = element.getByRole('region', { name: 'Given up branches' });
      await expect.element(given).toMatchTextContent('contract-service');
      await expect.element(given).toMatchTextContent('The export of qits-invoices does the same.');
      await expect.element(given).toMatchTextContent('dana.weber');
      await expect
        .element(given)
        .toMatchTextContent('git push origin FETCH_HEAD:refs/heads/ticket/contract-00000001-1');
      await fitWholePage(opened);
      await commands.parkPointer();
      await shootWidth(opened.frame, 'detail-ticket-given-up', width);
    });

    it('open-given-up-commit commit: the commit opens its page', async () => {
      const { element, opened } = await shown();
      const { givenUpBranches } = await goldenMaster(GIVEN_UP, 'getWork');
      const { commit, repository } = givenUpBranches[0];
      const link = element.getByRole('link', { name: commit.slice(0, 10) });
      await expect.element(link).toHaveAttribute('title', commit);
      (link.element() as HTMLElement).click();
      await leftFor(opened);
      expect(reached()).toEqual(['open-given-up-commit:commit']);
      expect(outcomeRecords()[0].url).toBe(
        `/projects/${opened.project.slug}/components/${repository}/commits/${commit}`,
      );
    });
  });

  it('open-refinement-room room: Refinement room opens the item’s room page', async () => {
    const { element, opened } = await render(REPORTED, TICKET, true);
    const work = await goldenMaster(REPORTED, 'listProjectWork');
    const qualifiedId = work.entities.find(
      (e: { title: string }) => e.title === TICKET,
    ).qualifiedId;
    (element.getByRole('button', { name: 'Refinement room' }).element() as HTMLElement).click();
    await leftFor(opened);
    expect(reached()).toEqual(['open-refinement-room:room']);
    expect(outcomeRecords()[0].url).toBe(
      `/projects/${opened.project.slug}/work/detail/${qualifiedId}/refinement`,
    );
  });

  describe('workspaces', () => {
    /** The Workspaces region. */
    const workspacesOf = (element: Locator) => element.getByRole('region', { name: 'Workspaces' });

    it('open-workspace-agent open: a workspace leads to the item’s agent', async () => {
      const work = await goldenMaster('a bug ticket in detail', 'listProjectWork');
      const qualifiedId = work.entities.find(
        (e: { title: string }) => e.title === 'Invoice totals are off by one cent',
      ).qualifiedId;
      const { element, opened } = await render(
        'a bug ticket in detail',
        'Invoice totals are off by one cent',
        true,
      );
      await workspacesOf(element).getByRole('listitem').nth(0).getByRole('link').click();
      await leftFor(opened);
      // The agent address then leads on by itself (`follow-work-item-agent`, its own spec's).
      expect(reached()[0]).toBe('open-workspace-agent:open');
      expect(outcomeRecords()[0].url).toBe(
        `/projects/${opened.project.slug}/work/detail/${qualifiedId}/agent`,
      );
    });

    it('a ticket’s workspaces in every state, newest first', async () => {
      // The ticket's own number comes from the recording, which renumbers it.
      const work = await goldenMaster('a bug ticket in detail', 'listProjectWork');
      const qualifiedId = work.entities.find(
        (e: { title: string }) => e.title === 'Invoice totals are off by one cent',
      ).qualifiedId;
      const { element, frame, opened } = await render(
        'a bug ticket in detail',
        'Invoice totals are off by one cent',
        true,
      );
      const region = workspacesOf(element);
      const rows = region.getByRole('listitem');
      expect(rows.elements()).toHaveLength(3);
      await expect.element(rows.nth(0)).toMatchTextContent(/^active/);
      await expect.element(rows.nth(1)).toMatchTextContent(/^integrated.*Closed/);
      await expect.element(rows.nth(2)).toMatchTextContent(/^abandoned.*Closed/);
      await expect
        .element(rows.nth(0).getByRole('link'))
        .toHaveAttribute('href', `/projects/contract-00000001/work/detail/${qualifiedId}/agent`);
      await fitWholePage(opened);
      await expect.element(frame).toMatchScreenshot('workspaces-history', { kind: 'DATA' });
    });

    it('an item with no workspaces', async () => {
      const { element, frame, opened } = await render(
        'an improvement ticket in detail',
        'Remember the last export format',
        true,
      );
      const region = workspacesOf(element);
      await expect.element(region).toMatchTextContent('No workspaces yet');
      expect(region.getByRole('listitem').elements()).toHaveLength(0);
      await fitWholePage(opened);
      await expect.element(frame).toMatchScreenshot('workspaces-none', { kind: 'NO_DATA' });
    });
  });

  describe('actions, as the registry serves them', () => {
    it('a reported ticket: every group', async () => {
      const { element, frame, opened } = await render(REPORTED, TICKET, true);
      await agentButtons(element, ['Dispatch', 'Refine']);
      await expect
        .element(element.getByRole('group', { name: 'Status' }))
        .toMatchTextContent('Mark refined Drop Block');
      await expect
        .element(element.getByRole('group', { name: 'Plan' }))
        .toMatchTextContent('Edit Reshape Refinement room');
      await fitWholePage(opened);
      await expect.element(frame).toMatchScreenshot('actions-reported-ticket', { kind: 'DATA' });
    });

    // qits-150: qits-projects-service refuses every caller's move of a TICKET to DONE, so the
    // registry's "Mark done" move is held back for a ticket; only the platform uses it.
    it('a verified ticket: its moves only, with no Mark done', async () => {
      const { element, frame, opened } = await render(VERIFIED, 'Verified ticket', true);
      await expect
        .element(element.getByRole('group', { name: 'Status' }))
        .toMatchTextContent('Status Back to verifying Drop');
      // Beside it, the Item group: a ticket can be reserved and deleted (qits-3087).
      await expect
        .element(element.getByRole('group', { name: 'Item' }))
        .toMatchTextContent('Item Reserve for a person Delete');
      expect(element.getByRole('group').elements()).toHaveLength(2);
      await fitWholePage(opened);
      await expect.element(frame).toMatchScreenshot('actions-verified-ticket', { kind: 'DATA' });
    });

    it('done work: nothing', async () => {
      const { element } = await render(EVERY_STATUS, 'Done epic');
      await expect.element(element.getByRole('heading', { level: 1 })).toMatchTextContent('Done');
      // No action: the thread's own buttons (Comment, Edit) and the Needs panel's (Add a need:
      // needs stay editable at every status) are not actions.
      const actions = element
        .getByRole('button')
        .elements()
        .filter((button) => !button.closest('app-work-comments, app-work-needs-panel'));
      expect(actions).toHaveLength(0);
    });

    it('a scheduled feature: its own moves, nothing to dispatch', async () => {
      const { element, frame, opened } = await render(FEATURES, 'Open feature', true);
      await expect
        .element(element.getByRole('group', { name: 'Status' }))
        .toMatchTextContent('Mark implementing Skip to implemented Back to refined Drop');
      expect(element.getByRole('group', { name: 'Agent' }).elements()).toHaveLength(0);
      await fitWholePage(opened);
      await expect.element(frame).toMatchScreenshot('actions-scheduled-feature', { kind: 'DATA' });
    });

    it.each(['actions-implemented-ticket', 'actions-verifying-ticket'])(
      'an implemented ticket: the verify phase, its flow, and the move to VERIFYING (%s)',
      async (picture) => {
        const { element, frame, opened } = await render(IMPLEMENTED, TICKET, true);
        await agentButtons(element, ['Dispatch', 'Verify']);
        await expect
          .element(element.getByRole('group', { name: 'Status' }))
          .toMatchTextContent('Mark verifying Skip to verified Back to implementing Drop Block');
        await fitWholePage(opened);
        if (picture === 'actions-implemented-ticket') {
          await expect
            .element(frame)
            .toMatchScreenshot('actions-implemented-ticket', { kind: 'DATA' });
        }

        // The next phase: one phase, PHASE.
        const ref = (await goldenMaster(IMPLEMENTED, 'getWork')).qualifiedId;
        const dispatched = await press(element, 'Verify', `/projects/api/work/${ref}/dispatch`);
        expect(dispatched.request.body).toEqual({ mode: 'PHASE' });
        dispatched.flush(await goldenMaster(IMPLEMENTED, 'dispatchWork'));
        await answered();

        const moved = await press(element, 'Mark verifying', `/projects/api/work/${ref}/status`);
        expect(moved.request.body).toEqual({ target: 'VERIFYING' });
        moved.flush(await goldenMaster(IMPLEMENTED, 'setWorkStatus'));
        await answered();
        await expect
          .element(element.getByRole('group', { name: 'Status' }))
          .toMatchTextContent('Mark verified Back to implemented Drop Block');
        await expect.element(element).toMatchTextContent('ticket · verifying');
        await fitWholePage(opened);
        if (picture === 'actions-verifying-ticket') {
          await expect
            .element(frame)
            .toMatchScreenshot('actions-verifying-ticket', { kind: 'DATA' });
        }
      },
    );

    it('an implementing epic: Dispatch lists the flow it runs', async () => {
      // Tall enough for the whole page: the shell shows only what is in the viewport.
      await page.viewport(1040, 2650);
      await commands.stubFigure(`${PROJECTS}/projects/api/work/*/dossier-assets/*/content`);
      const { element, frame } = await render(
        'an epic in detail',
        'Export invoices for the accountants',
        true,
      );
      await userEvent.hover(element.getByRole('button', { name: 'Dispatch' }));
      await expect
        .element(element.getByRole('tooltip'))
        .toMatchTextContent('Runsimplement → IMPLEMENTEDverify → VERIFIED');
      await expect
        .element(frame)
        .toMatchScreenshot('actions-implementing-epic-runs', { kind: 'DATA' });
    });

    it('a refined epic offers Dispatch (qits-1075)', async () => {
      const { element, frame, opened } = await render(REFINED_EPIC, EPIC, true);
      // A person's Dispatch pre-approves the scheduling, running the whole flow in one press.
      await agentButtons(element, ['Dispatch']);
      await expect
        .element(element.getByRole('group', { name: 'Status' }))
        .toMatchTextContent('Status Mark ready for dev Back to reported Drop Block');
      await fitWholePage(opened);
      await expect.element(frame).toMatchScreenshot('actions-refined-epic', { kind: 'DATA' });
      const ref = (await goldenMaster(REFINED_EPIC, 'getWork')).qualifiedId;
      const moved = await press(element, 'Mark ready for dev', `/projects/api/work/${ref}/status`);
      expect(moved.request.body).toEqual({ target: 'READY_FOR_DEV' });
      moved.flush(await goldenMaster(REFINED_EPIC, 'setWorkStatus'));
      await answered();
      await agentButtons(element, ['Dispatch', 'Implement']);
      await expect
        .element(element.getByRole('group', { name: 'Status' }))
        .toMatchTextContent('Mark implementing Skip to implemented Back to refined Drop Block');
    });

    it.each(['actions-ready-for-dev-epic', 'actions-implementing-epic'])(
      'a ready for dev epic: the implement phase, and the move to IMPLEMENTING (%s)',
      async (picture) => {
        const { element, frame, opened } = await render(READY_EPIC, EPIC, true);
        await agentButtons(element, ['Dispatch', 'Implement']);
        await fitWholePage(opened);
        if (picture === 'actions-ready-for-dev-epic') {
          await expect
            .element(frame)
            .toMatchScreenshot('actions-ready-for-dev-epic', { kind: 'DATA' });
        }
        const ref = (await goldenMaster(READY_EPIC, 'getWork')).qualifiedId;
        const moved = await press(element, 'Mark implementing', `/projects/api/work/${ref}/status`);
        expect(moved.request.body).toEqual({ target: 'IMPLEMENTING' });
        moved.flush(await goldenMaster(READY_EPIC, 'setWorkStatus'));
        await answered();
        // IMPLEMENTING has no move back (qits-887).
        await expect
          .element(element.getByRole('group', { name: 'Status' }))
          .toMatchTextContent('Mark implemented Drop Block');
        await fitWholePage(opened);
        if (picture === 'actions-implementing-epic') {
          await expect
            .element(frame)
            .toMatchScreenshot('actions-implementing-epic', { kind: 'DATA' });
        }
      },
    );

    it.each(['actions-dropped-ticket', 'actions-reopened-ticket'])(
      'a dropped ticket: Reopen, back to REPORTED (%s)',
      async (picture) => {
        const { element, frame, opened } = await render(DROPPED, TICKET, true);
        await expect
          .element(element.getByRole('group', { name: 'Status' }))
          .toMatchTextContent('Status Reopen');
        await fitWholePage(opened);
        if (picture === 'actions-dropped-ticket') {
          await expect.element(frame).toMatchScreenshot('actions-dropped-ticket', { kind: 'DATA' });
        }
        const ref = (await goldenMaster(DROPPED, 'getWork')).qualifiedId;
        const moved = await press(element, 'Reopen', `/projects/api/work/${ref}/status`);
        expect(moved.request.body).toEqual({ target: 'REPORTED' });
        moved.flush(await goldenMaster(DROPPED, 'setWorkStatus'));
        await answered();
        await expect
          .element(element.getByRole('group', { name: 'Status' }))
          .toMatchTextContent('Mark refined Drop Block');
        await fitWholePage(opened);
        if (picture === 'actions-reopened-ticket') {
          await expect
            .element(frame)
            .toMatchScreenshot('actions-reopened-ticket', { kind: 'DATA' });
        }
      },
    );
  });

  // qits-3087: the changes ported from qits-projects-frontend's entity page. Each write answers
  // with what the same state recorded, and the reads after it with that state's recordings.
  describe('the item’s own changes', () => {
    /** Answers the item's and the project's work's reads after a write, from `state`. */
    async function reread(state: string, ref: string, projectId: string) {
      await settle();
      TestBed.tick();
      await settle();
      for (const read of http.match(`/projects/api/work/${ref}`)) {
        read.flush(await goldenMaster(state, 'getWork'));
      }
      for (const read of http.match(readsWorkList(projectId))) {
        read.flush(await goldenMaster(state, 'listProjectWork'));
      }
      await answered();
    }

    it('block-work-item: Block asks what is in the way', async () => {
      const { element, frame, opened } = await render(REPORTED, TICKET, true);
      const ref = (await goldenMaster(REPORTED, 'getWork')).qualifiedId;
      await userEvent.click(element.getByRole('button', { name: 'Block', exact: true }));
      const reason = 'Waiting for the database team to confirm the new limit.';
      await userEvent.fill(element.getByRole('textbox', { name: 'Reason' }), reason);
      await commands.parkPointer();
      await fitWholePage(opened);
      await expect.element(frame).toMatchScreenshot('block-form', { kind: 'DATA' });
      const blocked = await press(element, 'Confirm block', `/projects/api/work/${ref}/blocked`);
      expect(blocked.request.body).toEqual({ blocked: true, reason });
      blocked.flush(await goldenMaster(REPORTED, 'setWorkBlocked'));
      await reread(REPORTED, ref, opened.project.slug);
      expect(element.element().querySelector('app-work-block')).toBeNull();
    });

    it('edit-work-item: Edit sends only what changed', async () => {
      const { element, frame, opened } = await render(REPORTED, TICKET, true);
      const ref = (await goldenMaster(REPORTED, 'getWork')).qualifiedId;
      await userEvent.click(element.getByRole('button', { name: 'Edit', exact: true }));
      const title = 'Database refuses connections during deploys';
      await userEvent.fill(element.getByRole('textbox', { name: 'Title', exact: true }), title);
      await commands.parkPointer();
      await fitWholePage(opened);
      await expect.element(frame).toMatchScreenshot('edit-form', { kind: 'DATA' });
      const edited = await press(element, 'Save', `/projects/api/work/${ref}`);
      expect(edited.request.body).toEqual({ title });
      edited.flush(await goldenMaster(REPORTED, 'patchWork'));
      await reread(REPORTED, ref, opened.project.slug);
      expect(element.element().querySelector('app-work-edit')).toBeNull();
    });

    // qits-5034: who holds the ticket is chosen, not typed.
    it('list-assignable-users: Edit’s Assignee field lists the users and the live agents', async () => {
      const { element, frame, opened } = await render(REPORTED, TICKET, true);
      await userEvent.click(element.getByRole('button', { name: 'Edit', exact: true }));
      await userEvent.click(element.getByRole('combobox', { name: 'Assignee' }));
      await answered();
      const users = await goldenMaster(
        'an admin signed in to the CLI',
        'listUserSubjects',
        'qits-idp',
      );
      http.expectOne('/idp/api/user-subjects').flush(users);
      // Every project's live agents (qits-5428).
      http
        .expectOne('/workspaces/api/agents?state=ACTIVE')
        .flush(
          await goldenMaster(
            'a project with agents bound to work items',
            'listAgents',
            'qits-workspaces',
          ),
        );
      await answered();
      const { username } = users[0];
      await expect.element(element.getByRole('option', { name: username })).toBeVisible();
      await commands.parkPointer();
      await fitWholePage(opened);
      await expect.element(frame).toMatchScreenshot('edit-assignee', { kind: 'DATA' });
      await userEvent.click(element.getByRole('option', { name: username }));
      await expect
        .element(element.getByRole('combobox', { name: 'Assignee' }))
        .toHaveValue(username);
    });

    it('reshape-work-item: Check says what the reshape loses', async () => {
      const { element, frame, opened } = await render(REPORTED, TICKET, true);
      const ref = (await goldenMaster(REPORTED, 'getWork')).qualifiedId;
      await userEvent.click(element.getByRole('button', { name: 'Reshape', exact: true }));
      const read = await press(element, 'Check', `/projects/api/work/${ref}`);
      read.flush(await goldenMaster(REPORTED, 'getWork'));
      await answered();
      await expect
        .element(element.getByRole('group', { name: `Reshape ${ref}` }))
        .toMatchTextContent(/It loses nothing\./);
      await fitWholePage(opened);
      await expect.element(frame).toMatchScreenshot('reshape-checked', { kind: 'DATA' });
      await userEvent.click(element.getByRole('button', { name: 'Cancel', exact: true }));
    });

    it('delete-work-item: Delete asks twice', async () => {
      const { element, frame, opened } = await render(REPORTED, TICKET, true);
      const ref = (await goldenMaster(REPORTED, 'getWork')).qualifiedId;
      await userEvent.click(element.getByRole('button', { name: 'Delete', exact: true }));
      await commands.parkPointer();
      await expect
        .element(element.getByRole('group', { name: 'Item' }))
        .toMatchTextContent(/Confirm delete\?/);
      await fitWholePage(opened);
      await expect.element(frame).toMatchScreenshot('delete-confirm', { kind: 'DATA' });
      const deleted = await press(element, 'Confirm delete?', `/projects/api/work/${ref}`);
      expect(deleted.request.method).toBe('DELETE');
      deleted.flush(await goldenMaster(REPORTED, 'deleteWork'));
      await reread(REPORTED, ref, opened.project.slug);
    });

    it('edit-dossier-page: a ticket’s dossier can be edited', async () => {
      const state = 'a bug ticket in detail';
      const { element, frame, opened } = await render(
        state,
        'Invoice totals are off by one cent',
        true,
      );
      const ref = (await goldenMaster(state, 'getWork')).qualifiedId;
      const dossier = element.getByRole('region', { name: 'Dossier' });
      await userEvent.click(dossier.getByRole('button', { name: 'Edit', exact: true }).first());
      await commands.parkPointer();
      await fitWholePage(opened);
      await expect.element(frame).toMatchScreenshot('dossier-editing', { kind: 'DATA' });
      const body =
        '1. Create an invoice with three lines of 0.335 EUR each.\n2. Read its total: 1.02 EUR.';
      await userEvent.fill(dossier.getByRole('textbox', { name: 'Page body', exact: true }), body);
      const saved = await press(element, 'Save', `/projects/api/work/${ref}/dossier/reproduction`);
      expect(saved.request.body).toEqual({ body, version: 0 });
      saved.flush(await goldenMaster(state, 'putWorkDossierPage'));
      await answered();
      http
        .expectOne(`/projects/api/work/${ref}/dossier`)
        .flush(await goldenMaster(state, 'listWorkDossier'));
      await answered();
    });
  });

  // qits-1913: a long inline-code path in the description or a comment, and a workspace row's
  // dates, used to scroll the whole page sideways on a phone; `ui-markdown` and
  // `app-work-workspaces` now keep them inside the column. No recorded answer carries a code path
  // that long, so the real page renders with the real golden master first (as every other case
  // here), and the description's and a comment's rendered markdown are then swapped directly in
  // the DOM for one that holds it (as qits-1864 does for a long item word). The bug ticket is
  // used on purpose: it is the one item whose workspaces bind to "a project with workspaces bound
  // to work items" (`answerWorkspaces`), so its real rows (with their "Opened …· Closed …" dates)
  // are on screen too, and the assertion below proves every part of a real ticket page fits.
  it('keeps a long inline-code path, and a workspace row’s dates, on screen at 390px (qits-1913)', async () => {
    await page.viewport(390, 844);
    const state = 'a bug ticket in detail';
    const title = 'Invoice totals are off by one cent';

    const { element } = await render(state, title, true);
    const root = element.element();

    const path =
      'src/app/layout/shell/__screenshots__/shell.layout.browser.spec.ts/menu-agents-phone-chromium-linux.png';

    const description = root.querySelector('ui-markdown > div') as HTMLElement;
    description.innerHTML = `<p>See <code>${path}</code> for the baseline.</p>`;
    const comment = root.querySelector(
      'section[aria-label=Comments] ui-markdown > div',
    ) as HTMLElement;
    comment.innerHTML = `<p>Also see <code>${path}</code>.</p>`;

    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  });
});
