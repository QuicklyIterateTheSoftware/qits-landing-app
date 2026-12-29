import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page } from 'vitest/browser';
import { goldenMaster } from '../../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../testing/browser/shell-menus';
import { ticketDraft } from '$core/observability/error-issues';

const IDEAS = 'a project with ideas';
const NO_WORK = 'a project with no work';
/** A ticket made from the error issue `0123456789abcdef0123456789abcdef` (qits-2538). */
const FROM_ISSUE = 'a ticket made from an error issue';
/** qits-idp's list of users, as an admin reads it; the project's live agents (qits-5034). */
const ADMIN = 'an admin signed in to the CLI';
const AGENTS = 'a project with agents needing attention';

/**
 * Screenshots of the work create form (epic qits-888) inside the shell (`openRoute`; the form sits
 * outside the work tabs), opened from "a project with ideas"' idea (its `getIdea`) as Create epic
 * and Create ticket open it, and a ticket refused with that state's recorded 400 (no impetus).
 *
 * One test reaches each declared outcome (epic qits-2000): `create-work-item` `created` (answered
 * with "a project with no work"'s created ticket and that state's work list) and `refused`,
 * `cancel-work-create` `toIdea` and `toWork`, `open-inspiring-idea` `open`, and
 * `open-work-form-error-issue` `open` (qits-2538). The form made from an error issue, as the issue's
 * Make ticket opens it, is shot filled from qits-observability's recorded issue, and its Create
 * sends what "a ticket made from an error issue" recorded (`errorIssue` included). An exit needs no
 * screenshot of its own: the `from-idea-*` ones show the idea link, Create and Cancel (`toIdea`),
 * and `refused` shows Create and Cancel (`toWork`). The page an exit leaves for is not this spec's:
 * its reads are answered with an error (`leftFor`), which may carry anything.
 *
 * The Assignee field (qits-5034) is shot open, with its users refused, and with the service's
 * refusal of the chosen agent next to it.
 */
describe('WorkCreatePage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  /**
   * The page at `path` below the recorded project ("a project exists"). The project's work
   * (`SelectedWork`, which the shell reads for the desk icon's open issues, qits-2976) is answered
   * from `work` by the frame, every time: on opening and when a create reads it again.
   */
  async function open(path: string, work = NO_WORK, agents?: string) {
    // As wide as the form was, plus the sidebar; with agents, tall enough for all of their menu.
    await page.viewport(1140, agents ? 1200 : 900);
    return openRoute((project) => `/projects/${project.slug}/${path}`, {
      work,
      ...(agents ? { agents } : {}),
    });
  }

  /** The form opened from the recorded idea as a new `archetype`, its `getIdea` answered. */
  async function fromIdea(archetype: string) {
    const idea = await goldenMaster(IDEAS, 'getIdea');
    const query = new URLSearchParams({
      archetype,
      title: idea.title,
      description: idea.description,
      inspiredBy: idea.qualifiedId,
    });
    const opened = await open(`work/create?${query}`);
    http.expectOne(`/projects/api/ideas/${idea.qualifiedId}`).flush(idea);
    await opened.settled();
    return { opened, idea };
  }

  /**
   * Lets the navigation an exit started finish, and answers every read the page it left for makes
   * — its frame reads included — with a 404 (an error answer is only a status): that page is its
   * own spec's, so none of its reads may show as answered from a golden master in the route ledger.
   * `idle()`, not `settled()`, so the destination's frame reads (its `WorkLayout`, say) get the same
   * 404 instead of a recorded answer (qits-2056). Answers in rounds, as a read may follow another's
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

  /**
   * The form as an error issue's Make ticket opens it (qits-2538): a ticket naming the recorded
   * issue's fingerprint, its title and description `ticketDraft`'s of the issue.
   */
  async function fromErrorIssue(work = NO_WORK) {
    const issue = await goldenMaster('stored error issues', 'getErrorIssue', 'qits-observability');
    const { title, description } = ticketDraft(issue);
    const query = new URLSearchParams({
      archetype: 'TICKET',
      errorIssue: issue.fingerprint,
      title,
      description,
    });
    const opened = await open(`work/create?${query}`, work);
    await opened.settled();
    return { opened, issue };
  }

  /** The outcomes the test reached, as their trigger marks name them. */
  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  const url = () => TestBed.inject(Router).url;

  it.each(['EPIC', 'TICKET'])('is filled from an idea as a new %s', async (archetype) => {
    const { opened } = await fromIdea(archetype);
    await expect.element(page.elementLocator(opened.page)).toMatchTextContent('Inspired by');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot(`from-idea-${archetype.toLowerCase()}`, { kind: 'DATA' });
    await shootShellMenus(opened, `from-idea-${archetype.toLowerCase()}`);
  });

  it('create-work-item created: goes to the new ticket’s page', async () => {
    const opened = await open('work/create?archetype=TICKET');
    const created = await goldenMaster(NO_WORK, 'createWork');
    const view = page.elementLocator(opened.page);
    await view.getByRole('textbox', { name: 'Title' }).fill(created.title);
    await view.getByRole('textbox', { name: 'Impetus' }).fill(created.impetus);
    await view.getByRole('button', { name: 'Create' }).click();
    await opened.settled();
    http.expectOne('/projects/api/work').flush(created, { status: 201, statusText: 'Created' });
    // The work read again (the frame's answer, `NO_WORK`) before the new item's page opens.
    await opened.settled();
    await leftFor(opened);
    expect(url()).toBe(`/work/detail/${created.qualifiedId}`);
    expect(reached()).toEqual(['create-work-item:created']);
  });

  it('create-work-item refused: stays, with the service’s words', async () => {
    const opened = await open('work/create?archetype=TICKET');
    const view = page.elementLocator(opened.page);
    await view.getByRole('textbox', { name: 'Title' }).fill('Faster builds');
    await view.getByRole('button', { name: 'Create' }).click();
    await opened.settled();
    http
      .expectOne('/projects/api/work')
      .flush(await goldenMaster(IDEAS, 'createWork'), { status: 400, statusText: 'Bad Request' });
    await opened.settled();
    await expect.element(view.getByRole('alert')).toMatchTextContent('impetus is required');
    await expect
      .element(view.getByRole('button', { name: 'Cancel' }))
      .toHaveAttribute('data-qits-outcome', 'cancel-work-create:toWork');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('refused', { kind: 'ERROR' });
    expect(url()).toBe(`/projects/${opened.project.slug}/work/create?archetype=TICKET`);
    expect(reached()).toEqual(['create-work-item:refused']);
  });

  it('cancel-work-create toIdea: goes back to the idea it was opened from', async () => {
    const { opened, idea } = await fromIdea('EPIC');
    await page.elementLocator(opened.page).getByRole('button', { name: 'Cancel' }).click();
    await leftFor(opened);
    expect(url()).toBe(`/projects/${opened.project.slug}/ideas/detail/${idea.qualifiedId}`);
    expect(reached()).toEqual(['cancel-work-create:toIdea']);
  });

  it('cancel-work-create toWork: goes to the project’s work', async () => {
    const opened = await open('work/create?archetype=EPIC');
    await page.elementLocator(opened.page).getByRole('button', { name: 'Cancel' }).click();
    await leftFor(opened);
    expect(reached()).toEqual(['cancel-work-create:toWork']);
    expect(outcomeRecords()[0].url).toBe(`/work?project=${opened.project.slug}`);
    // `/work` opens its In Progress tab (`redirectTo` in `app.routes.ts`).
    expect(url()).toBe(`/work/in-progress?project=${opened.project.slug}`);
  });

  // qits-5034, qits-5414: the assignee is chosen from qits-idp's users, live agents (with their
  // open-item loads), and New agent (gated on workspace capacity).
  describe('the Assignee field', () => {
    const USERS = '/idp/api/user-subjects';
    const LOADS = '/projects/api/work/loads';
    const CAPACITY = '/workspaces/api/capacity';
    const QUEUE = 'a queue with an item in work';
    const CAPACITY_STATE = 'workspace capacity on a placement node and lease targets';

    /** Answers the loads and capacity reads opened with the Assignee list. */
    async function answerLoadsAndCapacity() {
      const loads = await goldenMaster(QUEUE, 'listWorkLoads');
      const capacity = await goldenMaster(
        CAPACITY_STATE,
        'getWorkspaceCapacity',
        'qits-workspaces',
      );
      for (const req of http.match(LOADS)) if (!req.cancelled) req.flush(loads);
      for (const req of http.match(CAPACITY)) if (!req.cancelled) req.flush(capacity);
    }

    /** The form with the Assignee list open, its users not answered yet. */
    async function picking(agents = AGENTS) {
      const opened = await open('work/create?archetype=EPIC', NO_WORK, agents);
      const view = page.elementLocator(opened.page);
      await view.getByRole('combobox', { name: 'Assignee' }).click();
      await opened.settled();
      return { opened, view };
    }

    it.each(['assignee-open', 'assignee-refused', 'shell menus'])(
      'offers nobody, the users and the live agents, and shows the chosen name (%s)',
      async (picture) => {
        const { opened, view } = await picking();
        const users = await goldenMaster(ADMIN, 'listUserSubjects', 'qits-idp');
        const { agents } = await goldenMaster(AGENTS, 'listAgents', 'qits-workspaces');
        http.expectOne(USERS).flush(users);
        await answerLoadsAndCapacity();
        await opened.settled();
        await expect
          .element(view.getByRole('group', { name: 'Users' }).getByRole('option'))
          .toHaveTextContent(users[0].username);
        // The recorded agents' repository is another project's than the recorded open one.
        await expect
          .element(view.getByRole('group', { name: 'Agents', exact: true }))
          .toMatchTextContent('This project has no live agents.');
        expect(
          view
            .getByRole('group', { name: 'Agents of other projects' })
            .getByRole('option')
            .elements(),
        ).toHaveLength(agents.length);
        await commands.parkPointer();
        if (picture === 'assignee-open') {
          await expect
            .element(page.elementLocator(opened.frame))
            .toMatchScreenshot('assignee-open', { kind: 'DATA' });
        }
        await view
          .getByRole('option', { name: `${agents[0].entityId} contract-qits 0`, exact: true })
          .click();
        await expect
          .element(view.getByRole('combobox', { name: 'Assignee' }))
          .toHaveValue(agents[0].entityId);

        // The frame now lists agents: its menu's exits must be on a shot of this page (qits-2225).
        if (picture === 'shell menus') {
          await shootShellMenus(opened, 'assignee');
        }

        // The service's refusal of a holder, in its words (qits-projects records none yet).
        await view.getByRole('textbox', { name: 'Title' }).fill('Faster builds');
        await view.getByRole('button', { name: 'Create' }).click();
        await opened.settled();
        const message = `assigneeId names no agent of ${opened.project.slug} that still exists.`;
        http
          .expectOne('/projects/api/work')
          .flush({ message }, { status: 400, statusText: 'Bad Request' });
        await opened.settled();
        await expect.element(view.getByRole('alert')).toMatchTextContent(message);
        if (picture === 'assignee-refused') {
          await expect
            .element(page.elementLocator(opened.frame))
            .toMatchScreenshot('assignee-refused', { kind: 'ERROR' });
        }
        expect(reached()).toEqual(['create-work-item:refused']);
      },
    );

    it('says that the users may not be listed (403), and still offers the agents', async () => {
      const { opened, view } = await picking();
      http.expectOne(USERS).flush(null, { status: 403, statusText: 'Forbidden' });
      await answerLoadsAndCapacity();
      await opened.settled();
      await expect
        .element(view.getByRole('group', { name: 'Users' }))
        .toMatchTextContent('Your sign-in may not list the users.');
      await commands.parkPointer();
      await expect
        .element(page.elementLocator(opened.frame))
        .toMatchScreenshot('assignee-users-refused', { kind: 'ERROR' });
    });

    it('says that the agents could not be read, and still offers the users', async () => {
      const { opened, view } = await picking('refused');
      const users = await goldenMaster(ADMIN, 'listUserSubjects', 'qits-idp');
      http.expectOne(USERS).flush(users);
      await answerLoadsAndCapacity();
      await opened.settled();
      await expect
        .element(view.getByRole('group', { name: 'Agents' }))
        .toMatchTextContent('The agents could not be read.');
      await expect.element(view.getByRole('option', { name: users[0].username })).toBeVisible();
    });

    it('at phone width, shows the open-item numbers and lets New agent be chosen by keyboard (qits-5414)', async () => {
      await page.viewport(375, 812);
      const opened = await openRoute(
        (project) => `/projects/${project.slug}/work/create?archetype=EPIC`,
        {
          work: NO_WORK,
          agents: AGENTS,
        },
      );
      const view = page.elementLocator(opened.page);
      const combo = view.getByRole('combobox', { name: 'Assignee' });
      await combo.click();
      await opened.settled();
      const users = await goldenMaster(ADMIN, 'listUserSubjects', 'qits-idp');
      http.expectOne(USERS).flush(users);
      await answerLoadsAndCapacity();
      await opened.settled();
      const newAgentOption = view.getByRole('option', { name: 'New agent', exact: true });
      await expect.element(newAgentOption).toBeVisible();
      // Every option's box stays within the phone viewport width.
      const box = newAgentOption.element().getBoundingClientRect();
      expect(box.right).toBeLessThanOrEqual(375);
      // Choose New agent via keyboard: type "new agent" and press Enter.
      await combo.fill('New agent');
      await opened.settled();
      await answerLoadsAndCapacity();
      await opened.settled();
      combo
        .element()
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
      await opened.settled();
      await expect.element(combo).toHaveValue('New agent');
    });
  });

  it('open-inspiring-idea open: the “Inspired by” link opens the idea', async () => {
    const { opened, idea } = await fromIdea('TICKET');
    await page.elementLocator(opened.page).getByRole('link', { name: idea.title }).click();
    await leftFor(opened);
    expect(url()).toBe(`/projects/${opened.project.slug}/ideas/detail/${idea.qualifiedId}`);
    expect(reached()).toEqual(['open-inspiring-idea:open']);
  });

  it('is filled from an error issue as a new bug ticket naming it', async () => {
    const { opened, issue } = await fromErrorIssue();
    const view = page.elementLocator(opened.page);
    await expect
      .element(view.getByText('Made from error issue', { exact: false }))
      .toMatchTextContent(`Made from error issue ${issue.fingerprint}`);
    await expect.element(view.getByRole('combobox', { name: 'Kind' })).toHaveValue('BUG');
    await expect
      .element(view.getByRole('textbox', { name: 'Title' }))
      .toHaveValue('IllegalStateException: invoice store unreachable');
    await expect
      .element(view.getByRole('textbox', { name: 'Description' }))
      .toHaveValue(expect.stringContaining('- Service: qits-example'));
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('from-error-issue', { kind: 'DATA' });
  });

  it('create-work-item created: a ticket made from an error issue sends its errorIssue', async () => {
    const created = await goldenMaster(FROM_ISSUE, 'createWork');
    const { opened, issue } = await fromErrorIssue(FROM_ISSUE);
    const view = page.elementLocator(opened.page);
    await view.getByRole('textbox', { name: 'Title' }).fill(created.title);
    await view.getByRole('textbox', { name: 'Impetus' }).fill(created.impetus);
    await view.getByRole('button', { name: 'Create' }).click();
    await opened.settled();
    const create = http.expectOne('/projects/api/work');
    expect(create.request.body).toMatchObject({
      archetype: 'TICKET',
      ticketType: 'BUG',
      errorIssue: issue.fingerprint,
      title: created.title,
      impetus: created.impetus,
    });
    create.flush(created, { status: 201, statusText: 'Created' });
    // The work read again (the frame's answer, `FROM_ISSUE`) before the new item's page opens.
    await opened.settled();
    await leftFor(opened);
    expect(url()).toBe(`/work/detail/${created.qualifiedId}`);
    expect(reached()).toEqual(['create-work-item:created']);
  });

  it('open-work-form-error-issue open: the “Made from error issue” link opens the issue', async () => {
    const { opened, issue } = await fromErrorIssue();
    await page.elementLocator(opened.page).getByRole('link', { name: issue.fingerprint }).click();
    await leftFor(opened);
    expect(url()).toBe(
      `/projects/${opened.project.slug}/observability/errors/${issue.fingerprint}`,
    );
    expect(reached()).toEqual(['open-work-form-error-issue:open']);
  });
});
