import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client as idpClient } from '../../../../api/idp/client.gen';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { provideQitsWorkBriefs } from '$core/work/work-briefs';
import { client as projectsClient } from '../../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../../api/projects/client/client.gen';
import { client as workspacesClient } from '../../../../api/workspaces/client.gen';
import {
  DomainEvents,
  EVENT_SOURCE,
  REOPEN_DEBOUNCE_MS,
  type DomainEvent,
  type EventSourceLike,
} from '$core/events/domain-events';
import { testWorkLink } from '../../../../../testing/work-link';
import { REFRESH_DEBOUNCE_MS } from '$core/events/refresh-on';
import {
  goldenMaster,
  workspacesGoldenMaster,
  workspacesGoldenMasters,
} from '../../../../../testing/golden-masters';
import {
  answerAgents,
  answerCapacity,
  answerLoads,
  assigneeField,
  chooseAssignee,
  openAssignees,
  USERS,
  USERS_URL,
} from '../../../../../testing/assignee-picker';
import { WorkItemPage } from './work-item.page';
import {
  answerProjectWork,
  expectNoProjectWorkRead,
  flushEach,
  flushProjectWork,
  readsProjectWork,
} from '../../../../../testing/project-work';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const WORK = 'a project with work in every status';
const EPIC = 'an epic with features and tasks';
const REGISTRY = '/projects/api/work/archetypes';
/** The links in the region of an item's children: features or tasks. */
const CHILDREN = ['Features', 'Tasks'].map((n) => `section[aria-label=${n}] a`).join();
/** qits-workspaces' states; their ids are those of qits-projects' "… in detail" states. */
const BOUND = 'a project with workspaces bound to work items';
const NONE = 'a work item with no workspaces';
const OPEN_WORKSPACES = '/workspaces/api/work/workspaces';

/**
 * The work item page's actions and what they send, and the children it shows, on qits-projects'
 * golden masters: the project list and "a project with work in every status" (one epic and one
 * ticket per status), "an epic with features and tasks" and the "… in detail" states, and the
 * archetype registry. Which actions show for which status is `work-actions.spec.ts`; this
 * checks the page wires them. The workspaces come from qits-workspaces' golden masters
 * (`answerWorkspaces`).
 */
/** Whether the Workspaces region shows "No workspaces yet". */
const noneShown = (element: HTMLElement) =>
  [...element.querySelectorAll('section[aria-label=Workspaces] p')].some(
    (p) => p.textContent?.trim() === 'No workspaces yet' && !p.classList.contains('hidden'),
  );

/** A stand-in for the browser's `EventSource`, which lets a spec push frames. */
class FakeSource implements EventSourceLike {
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readyState = 1;
  close(): void {
    this.readyState = 2;
  }
  push(event: Partial<DomainEvent>): void {
    this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(event) }));
  }
}

describe('WorkItemPage', () => {
  let http: HttpTestingController;
  let sources: FakeSource[];

  beforeEach(() => {
    sources = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'work/detail/:id', component: WorkItemPage },
          // Where the Refinement room action leads (qits-3086): the room page, not this spec's.
          { path: 'work/detail/:id/refinement', children: [] },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(idpClient),
        provideHeyApiClient(workspacesClient),
        {
          provide: EVENT_SOURCE,
          useValue: () => {
            const source = new FakeSource();
            sources.push(source);
            return source;
          },
        },
        // The inspiration's resources (qits-2146) follow the app's one stream.
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
        // Work references in the item's text: no briefs, links to the bare path. The library's
        // defaults need platform origins, which this app does not provide.
        testWorkLink,
        provideQitsWorkBriefs(async () => []),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /**
   * Answers the item's own reads (its `qitsResource`s, qits-2146): from `state`'s recordings when it is a detail
   * state, else with 404 (an error answer is a status only), which leaves the page's body without
   * its description, dossier and comments but with its children.
   */
  async function answerDetail(
    state: string,
    ref: string,
    recorded: boolean,
    deriveItem?: (recorded: any) => unknown,
  ) {
    const items = http.match(`/projects/api/work/${ref}`);
    expect(items.length).toBeLessThanOrEqual(1);
    const thread = http.expectOne(`/projects/api/work/${ref}/comments`);
    const attachments = http.expectOne(`/projects/api/work/${ref}/attachments`);
    if (!recorded) {
      items[0]?.flush(null, { status: 404, statusText: 'Not Found' });
      thread.flush(null, { status: 404, statusText: 'Not Found' });
      attachments.flush(null, { status: 404, statusText: 'Not Found' });
      return;
    }
    const raw = goldenMaster(state, 'getWork');
    const entity = (deriveItem ? deriveItem(raw) : raw) as typeof raw;
    items[0]?.flush(entity);
    thread.flush(goldenMaster(state, 'listWorkComments'));
    attachments.flush({ attachments: [] });
    await settle();
    // The dossier's reads wait for the item's archetype; their resources start them in an effect.
    TestBed.tick();
    await settle();
    if (entity.archetype === 'EPIC') {
      http
        .expectOne(`/projects/api/work/${ref}/dossier`)
        .flush(goldenMaster(state, 'listWorkDossier'));
      http
        .expectOne(`/projects/api/work/${ref}/dossier-assets`)
        .flush(goldenMaster(state, 'listWorkDossierAssets'));
    }
    if (entity.archetype === 'TICKET') {
      http
        .expectOne(`/projects/api/work/${ref}/dossier`)
        .flush(goldenMaster(state, 'listWorkDossier'));
      http.expectOne(`/projects/api/work/${ref}/dossier-assets`).flush({ assets: [] });
    }
  }

  /**
   * Answers the open workspaces from "a project with workspaces bound to work items", and the
   * item's own workspaces: that state's list for the item it records (the bug ticket), and for any
   * other item "a work item with no workspaces" (its answer names no id). With `failHistory`, the
   * history read answers 500 instead.
   */
  async function answerWorkspaces(failHistory = false) {
    // The history read waits for the item, which the work's answer brings; the generated
    // client asks for the bearer first, which takes one more turn.
    TestBed.tick();
    await settle();
    await settle();
    http.expectOne(OPEN_WORKSPACES).flush(workspacesGoldenMaster(BOUND, 'listOpenWorkspaces'));
    const bug = workspacesGoldenMasters.operation(BOUND, 'listWorkItemWorkspaces').params[
      'bugTicketQualifiedId'
    ];
    for (const read of http.match((r) =>
      /^\/workspaces\/api\/work\/[^/]+\/workspaces$/.test(r.url),
    )) {
      if (failHistory) read.flush(null, { status: 500, statusText: 'Server Error' });
      else {
        const state = read.request.url.split('/')[4] === bug ? BOUND : NONE;
        read.flush(workspacesGoldenMaster(state, 'listWorkItemWorkspaces'));
      }
    }
  }

  /** Answers derived from the recordings, each saying how in a comment at its use. */
  interface Derive {
    readonly work?: (recorded: any) => unknown;
    readonly registry?: (recorded: any) => unknown;
    readonly item?: (recorded: any) => unknown;
  }

  /**
   * The page of the entity titled `title` in `state`'s recorded work, with everything answered:
   * the work, the registry and the item's own reads (`answerDetail`).
   */
  async function shown(
    title: string,
    state = WORK,
    detail = false,
    failHistory = false,
    derive: Derive = {},
  ) {
    const list = goldenMaster('a project exists', 'listProjects');
    const project = list.entries[0].project;
    const recorded = goldenMaster(state, 'listProjectWork');
    const work = derive.work ? derive.work(recorded) : recorded;
    const entity = work.entities.find((e: { title: string }) => e.title === title);
    const harness = await RouterTestingHarness.create();
    const navigated = harness.navigateByUrl(`/work/detail/${entity.qualifiedId}`);
    await settle();
    http.expectOne('/projects/api/projects').flush(list);
    await navigated;
    TestBed.tick();
    await settle();
    TestBed.tick();
    await settle();
    await answerProjectWork(http, project.slug, work);
    const registry = goldenMaster('the archetype registry', 'listWorkArchetypes');
    http.expectOne(REGISTRY).flush(derive.registry ? derive.registry(registry) : registry);
    await answerDetail(state, entity.qualifiedId, detail, derive.item);
    await answerWorkspaces(failHistory);
    await settle();
    // Not `whenStable()`: a read still open (a VERIFIED ticket's wrapper closings) keeps the app
    // unstable until the spec answers it.
    TestBed.tick();
    await settle();
    harness.fixture.detectChanges();
    const element = harness.routeNativeElement as HTMLElement;
    /**
     * Each link in the children's region but the Workspace links: its text and where it leads.
     */
    const children = () =>
      [...element.querySelectorAll(CHILDREN)]
        .filter((a) => !a.getAttribute('href')?.endsWith('/agent'))
        .map((a) => [a.textContent?.trim(), a.getAttribute('href')?.split('/').pop()]);
    const groups = () =>
      [...element.querySelectorAll('[role=group]')].map((g) => ({
        title: g.getAttribute('aria-label'),
        actions: [...g.querySelectorAll('button')].map((b) => b.textContent?.trim()),
      }));
    const press = (label: string) =>
      [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!.click();
    /** Where each shown Workspace link in the children's region leads. */
    const workspaceLinks = () =>
      [...element.querySelectorAll(CHILDREN)]
        .filter((a) => a.getAttribute('href')?.endsWith('/agent'))
        .filter((a) => !a.closest('.hidden'))
        .map((a) => a.getAttribute('href'));
    /** Each workspace in the item's history: its state, branch and dates, as one line. */
    const history = () =>
      [...element.querySelectorAll('section[aria-label=Workspaces] li a')].map((a) => [
        [...a.children].map((part) => part.textContent?.replace(/\s+/g, ' ').trim()).join(' '),
        a.getAttribute('href'),
      ]);
    return { harness, element, entity, groups, press, children, workspaceLinks, history };
  }

  // qits-1873: a VERIFIED ticket's facts say how its wrapper closing stands, the line its card shows
  // in the lists; "Closes once its release lands" until the project's closings name it.
  it('says how a verified ticket’s wrapper closing stands', async () => {
    // The state's IN_FLIGHT ticket, its work and closings as recorded (its thread and dossier
    // unrecorded: `shown` answers its own reads 404).
    const state = 'a project with VERIFIED tickets in every wrapper verdict';
    const { element, harness } = await shown('Riding a pending wrapper request', state);
    const facts = () => element.querySelector('app-wrapper-closing span')?.textContent;
    expect(facts()).toBe('Closes once its release lands');
    const project = goldenMaster('a project exists', 'listProjects').entries[0].project;
    http
      .expectOne(`/projects/api/wrapper-closings?project=${project.slug}`)
      .flush(goldenMaster(state, 'listWrapperClosings'));
    await settle();
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();
    expect(facts()).toBe('Closes with contract-00000001-contract-00000001-rr-1, pending');
    expect(element.querySelector('app-wrapper-closing a')?.getAttribute('href')).toBe(
      `/releases/requests/contract-00000001-contract-00000001-rr-1`,
    );
  });

  it('shows the title and every group for a reported ticket', async () => {
    const { element, groups } = await shown('Reported ticket');
    expect(element.querySelector('h1')?.textContent).toContain('Reported ticket');
    expect(groups()).toEqual([
      { title: 'Status', actions: ['Mark refined', 'Drop', 'Block'] },
      { title: 'Plan', actions: ['Edit', 'Reshape', 'Refinement room'] },
      { title: 'Item', actions: ['Delete'] },
    ]);
  });

  it('draws the ids in the title as references, in the heading (qits-5272)', async () => {
    const title = 'Two bugs: contract-00000001-4 and contract-00000001-5';
    const { element } = await shown(title, WORK, false, false, {
      // The recorded work, its reported ticket named after two items.
      work: (recorded) => ({
        ...recorded,
        entities: recorded.entities.map((e: { title: string }) =>
          e.title === 'Reported ticket' ? { ...e, title } : e,
        ),
      }),
    });
    const h1 = element.querySelector('h1')!;
    expect(h1.textContent?.trim()).toBe(title);
    expect([...h1.querySelectorAll('qits-work-ref')].map((ref) => ref.textContent)).toEqual([
      'contract-00000001-4',
      'contract-00000001-5',
    ]);
  });

  // Epic qits-1899: what an item needs, on every archetype but an issue (the panel's own spec
  // covers its rows and writes).
  it('shows the Needs panel below an item’s body', async () => {
    const { element } = await shown(
      'Invoice totals are off by one cent',
      'a bug ticket in detail',
      true,
    );
    const panel = element.querySelector('section[aria-label=Needs]');
    expect(panel?.querySelector('h2')?.textContent?.trim()).toBe('Needs');
  });

  it('lists an item’s workspaces in every state, newest first, each linking to its page', async () => {
    const { element, history } = await shown(
      'Invoice totals are off by one cent',
      'a bug ticket in detail',
      true,
    );
    // The ticket's own agent page: its number comes from the recording, which renumbers it.
    const ticket = goldenMaster('a bug ticket in detail', 'listProjectWork').entities.find(
      (e: { title: string }) => e.title === 'Invoice totals are off by one cent',
    );
    const link = `/work/detail/${ticket.qualifiedId}/agent`;
    const branch = 'ticket/invoice-totals-are-off-by-one-cent';
    const opened = 'Opened 1 Jan 2026, 00:00';
    expect(history()).toEqual([
      [`active ${branch} ${opened}`, link],
      [`integrated ${branch} ${opened} · Closed 1 Jan 2026, 00:00`, link],
      [`abandoned ${branch} ${opened} · Closed 1 Jan 2026, 00:00`, link],
    ]);
    expect(noneShown(element)).toBe(false);
  });

  it('marks the Workspaces region as failed when the history cannot be read', async () => {
    const { element, history } = await shown('Reported ticket', WORK, false, true);
    expect(history()).toEqual([]);
    expect(noneShown(element)).toBe(false);
    const icon = element.querySelector(
      'section[aria-label=Workspaces] [aria-label="Failed to load"]',
    );
    expect(icon?.parentElement?.classList.contains('hidden')).toBe(false);
  });

  it('says so when an item has no workspaces', async () => {
    const { element, history } = await shown(
      'Remember the last export format',
      'an improvement ticket in detail',
      true,
    );
    expect(history()).toEqual([]);
    expect(noneShown(element)).toBe(true);
  });

  it('names the repository a task changes, never its UUID (qits-4931)', async () => {
    const task = goldenMaster('a task in detail', 'getWork');
    const { element } = await shown(task.title, 'a task in detail', true);
    expect(element.textContent).toContain(task.repositoryName);
    expect(element.innerHTML).not.toContain(task.repositoryId);
  });

  it('shows an epic’s features, each with its tasks', async () => {
    const { children } = await shown('Nested epic', EPIC);
    expect(children()).toEqual([
      ['First shipped task', 'contract-00000001-3'],
      ['Second shipped task', 'contract-00000001-4'],
      ['Shipped feature', 'contract-00000001-2'],
      ['Open task', 'contract-00000001-6'],
      ['Open feature', 'contract-00000001-5'],
    ]);
  });

  it('shows a feature’s tasks', async () => {
    const { children } = await shown('Shipped feature', EPIC);
    expect(children()).toEqual([
      ['First shipped task', 'contract-00000001-3'],
      ['Second shipped task', 'contract-00000001-4'],
      ['Shipped feature', 'contract-00000001-2'],
    ]);
  });

  it.each([
    ['ticket', 'Reported ticket', WORK],
    ['task', 'Open task', EPIC],
  ])('shows no children for a %s', async (_, title, state) => {
    const { element, children } = await shown(title, state);
    expect(element.querySelector(CHILDREN.replaceAll(' a', ''))).toBeNull();
    expect(children()).toEqual([]);
  });

  describe('Close as done (qits-1757)', () => {
    /**
     * The registry with a CLOSE move to DONE out of `status` for `archetype`, before DROP as the
     * service serves it, whether or not the installed recording already carries the CLOSE kind.
     */
    const withClose =
      (archetype: string, status: string) =>
      (recorded: {
        archetypes: { archetype: string; transitions: Record<string, unknown[]> }[];
      }) => ({
        ...recorded,
        archetypes: recorded.archetypes.map((a) => {
          if (a.archetype !== archetype) return a;
          const moves = (a.transitions[status] as { kind: string }[]).filter(
            (m) => m.kind !== 'CLOSE',
          );
          const drop = moves.findIndex((m) => m.kind === 'DROP');
          const close = { to: 'DONE', kind: 'CLOSE', gates: ['CHILDREN_CLOSED'] };
          return {
            ...a,
            transitions: {
              ...a.transitions,
              [status]: [...moves.slice(0, drop), close, ...moves.slice(drop)],
            },
          };
        }),
      });

    /** "an epic with features and tasks" with the shipped feature's two tasks DONE and DROPPED. */
    const tasksClosed = (recorded: { entities: { title: string; status: string }[] }) => ({
      ...recorded,
      entities: recorded.entities.map((e) =>
        e.title === 'First shipped task'
          ? { ...e, status: 'DONE' }
          : e.title === 'Second shipped task'
            ? { ...e, status: 'DROPPED' }
            : e,
      ),
    });

    it('offers it on a feature whose tasks are all closed, and moves it to DONE', async () => {
      const { harness, entity, groups, press } = await shown(
        'Shipped feature',
        EPIC,
        false,
        false,
        { work: tasksClosed, registry: withClose('FEATURE', 'IMPLEMENTED') },
      );
      expect(groups()).toEqual([
        {
          title: 'Status',
          actions: [
            'Mark verifying',
            'Skip to verified',
            'Back to implementing',
            'Close as done',
            'Drop',
          ],
        },
      ]);
      press('Close as done');
      await settle();
      const request = http.expectOne(`/projects/api/work/${entity.qualifiedId}/status`);
      expect(request.request.body).toEqual({ target: 'DONE' });
      // The recorded answer of "an implementing epic", with the status this move answers instead.
      const answer = goldenMaster('an implementing epic', 'setWorkStatus');
      request.flush({ ...answer, status: 'DONE' });
      await settle();
      await harness.fixture.whenStable();
      expect(groups()).toEqual([]);
    });

    it('holds it back while a child is open', async () => {
      // The shipped feature's tasks as recorded: IMPLEMENTED and READY_FOR_DEV.
      const { groups } = await shown('Shipped feature', EPIC, false, false, {
        registry: withClose('FEATURE', 'IMPLEMENTED'),
      });
      expect(groups().flatMap((g) => g.actions)).not.toContain('Close as done');
    });

    it('holds it back on an epic with one feature still open', async () => {
      const { groups } = await shown('Nested epic', EPIC, false, false, {
        work: tasksClosed,
        registry: withClose('EPIC', 'READY_FOR_DEV'),
      });
      expect(groups().flatMap((g) => g.actions)).not.toContain('Close as done');
    });
  });

  it('shows no actions for done work', async () => {
    const { groups } = await shown('Done epic');
    expect(groups()).toEqual([]);
  });

  it('marks a reported ticket refined, and its actions follow the new status', async () => {
    const { harness, entity, groups, press } = await shown('Reported ticket');
    press('Mark refined');
    await settle();
    const request = http.expectOne(`/projects/api/work/${entity.qualifiedId}/status`);
    expect(request.request.body).toEqual({ target: 'REFINED' });
    request.flush(goldenMaster('a reported ticket', 'setWorkStatus'));
    await settle();
    await harness.fixture.whenStable();
    expect(groups().map((g) => g.actions)).toEqual([
      ['Mark ready for dev', 'Back to reported', 'Drop', 'Block'],
      ['Edit', 'Reshape'],
      ['Delete'],
    ]);
  });

  it('drops an epic through the status door, and offers to reopen it', async () => {
    const { harness, entity, element, groups, press } = await shown('Implementing epic');
    press('Drop');
    harness.fixture.detectChanges();
    // The Drop form (qits-248): an outcome, then Confirm drop sends the move.
    const select = element.querySelector<HTMLSelectElement>('select[aria-label="Outcome"]')!;
    select.value = 'OBSOLETE';
    select.dispatchEvent(new Event('change'));
    harness.fixture.detectChanges();
    press('Confirm drop');
    await settle();
    const request = http.expectOne(`/projects/api/work/${entity.qualifiedId}/status`);
    expect(request.request.body).toEqual({ target: 'DROPPED', outcome: 'OBSOLETE' });
    // The recorded answer of "an implementing epic" (a move to IMPLEMENTED), with the status this
    // move answers instead.
    const answer = goldenMaster('an implementing epic', 'setWorkStatus');
    request.flush({ ...answer, status: 'DROPPED' });
    await settle();
    await harness.fixture.whenStable();
    expect(groups()).toEqual([{ title: 'Status', actions: ['Reopen'] }]);
  });

  it('sends nothing until a form is confirmed', async () => {
    const { press } = await shown('Reported epic');
    for (const label of ['Block', 'Edit', 'Reshape']) {
      press(label);
    }
    await settle();
    // Edit's Assignee field wants the project's live agents, which the shell reads in the app.
    answerAgents(http);
    http.expectNone(() => true);
  });

  it('Refinement room opens the item’s room page, sending nothing (qits-3086)', async () => {
    const { press, entity, element } = await shown('Reported epic');
    const button = [...element.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Refinement room',
    );
    expect(button?.getAttribute('data-qits-outcome')).toBe('open-refinement-room:room');
    press('Refinement room');
    await settle();
    expect(TestBed.inject(Router).url).toBe(`/work/detail/${entity.qualifiedId}/refinement`);
    http.expectNone(() => true);
  });

  // qits-3087: the actions ported from qits-projects-frontend's entity page.
  describe('the item’s own changes', () => {
    const project = () => goldenMaster('a project exists', 'listProjects').entries[0].project;

    /** The page of `state`'s one recorded ticket, its own reads answered. */
    const ticket = (
      state: string,
      title = 'Database runs out of connection slots during deploys',
    ) => shown(title, state, true);

    /** Re-renders, after a write's answer. */
    async function rendered(harness: { fixture: { detectChanges(): void } }) {
      await settle();
      TestBed.tick();
      await settle();
      harness.fixture.detectChanges();
    }

    /** Types `text` into the field labelled `label`. */
    function type(element: HTMLElement, label: string, text: string) {
      const box = element.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
      box.value = text;
      box.dispatchEvent(new Event('input'));
    }

    /** Answers the item's and the project's work's reads again, as `state` recorded them. */
    async function reread(state: string, ref: string, work?: unknown) {
      await settle();
      TestBed.tick();
      await settle();
      for (const read of http.match(`/projects/api/work/${ref}`)) {
        read.flush(goldenMaster(state, 'getWork'));
      }
      const body = (work ?? goldenMaster(state, 'listProjectWork')) as {
        entities?: { archetype?: string; status?: string }[];
      };
      flushEach(http.match(readsProjectWork(project().slug)), body);
      await settle();
      TestBed.tick();
      await settle();
      // An item the open reads no longer hold (deleted, closed) reads the whole list too (qits-5108).
      flushEach(http.match(readsProjectWork(project().slug)), body);
      await settle();
    }

    it('blocks a ticket with what is in the way, then reads it again', async () => {
      const state = 'a reported ticket';
      const { harness, element, entity, press } = await ticket(state);
      press('Block');
      await rendered(harness);
      const confirm = () =>
        [...element.querySelectorAll('button')].find(
          (b) => b.textContent?.trim() === 'Confirm block',
        )!;
      expect(confirm().disabled).toBe(true);
      const reason = 'Waiting for the database team to confirm the new limit.';
      type(element, 'Reason', reason);
      await rendered(harness);
      press('Confirm block');
      await settle();
      const call = http.expectOne(`/projects/api/work/${entity.qualifiedId}/blocked`);
      expect(call.request.body).toEqual({ blocked: true, reason });
      call.flush(goldenMaster(state, 'setWorkBlocked'));
      await reread(state, entity.qualifiedId);
      await rendered(harness);
      expect(element.querySelector('app-work-block')).toBeNull();
    });

    it('offers Unblock on a blocked ticket, with an optional note', async () => {
      const state = 'a bug ticket in detail';
      const { harness, element, entity, groups, press } = await ticket(
        state,
        'Invoice totals are off by one cent',
      );
      expect(
        element.querySelector('[data-qits-derived="qualifiedId archetype blocked"]')?.textContent,
      ).toContain('(blocked)');
      expect(element.textContent).toContain(
        'Yes — Waiting for finance to confirm the expected totals of the affected invoices.',
      );
      expect(groups().flatMap((g) => g.actions)).toContain('Unblock');
      press('Unblock');
      await rendered(harness);
      press('Confirm unblock');
      await settle();
      const call = http.expectOne(`/projects/api/work/${entity.qualifiedId}/blocked`);
      expect(call.request.body).toEqual({ blocked: false });
      call.flush({ message: 'not blocked' }, { status: 409, statusText: 'Conflict' });
      await rendered(harness);
      expect(element.querySelector('app-work-block [role=alert]')?.textContent).toContain(
        'Could not unblock it — not blocked',
      );
    });

    it('offers Block (not Unblock) and shows blockReason when blocked solely by UNMET_NEEDS (qits-6175)', async () => {
      const state = 'a bug ticket in detail';
      const unmetReason = 'Waiting on unmet needs: contract-00000001-1 at VERIFIED (now REFINED)';
      const { harness, element, groups, press } = await shown(
        'Invoice totals are off by one cent',
        state,
        true,
        false,
        {
          item: (raw) => ({
            ...raw,
            blocked: true,
            blockSource: 'UNMET_NEEDS',
            blockReason: unmetReason,
          }),
        },
      );
      expect(
        element.querySelector('[data-qits-derived="qualifiedId archetype blocked"]')?.textContent,
      ).toContain('(blocked)');
      expect(element.textContent).toContain(`Yes — ${unmetReason}`);
      const actions = groups().flatMap((g) => g.actions);
      expect(actions).toContain('Block');
      expect(actions).not.toContain('Unblock');
      press('Block');
      await rendered(harness);
      expect(element.querySelector('app-work-block')?.textContent).toContain('Confirm block');
    });

    it('falls back to the comments hint when blocked without blockReason (qits-6175)', async () => {
      const { element } = await shown(
        'Invoice totals are off by one cent',
        'a bug ticket in detail',
        true,
        false,
        {
          item: (raw) => {
            const copy = { ...raw, blocked: true };
            delete copy.blockReason;
            return copy;
          },
        },
      );
      expect(element.textContent).toContain('Yes. The reason is in the comments.');
    });

    it('renders <status> (blocked) in header facts from the work entry when detail is absent (qits-6175)', async () => {
      const { element } = await shown('Reported ticket', WORK, false, false, {
        work: (raw) => ({
          ...raw,
          entities: raw.entities.map((e: Record<string, unknown>) =>
            e['title'] === 'Reported ticket' ? { ...e, blocked: true } : e,
          ),
        }),
      });
      expect(
        element
          .querySelector('[data-qits-derived="qualifiedId archetype status blocked"]')
          ?.textContent?.trim(),
      ).toMatch(/ticket · reported \(blocked\)$/);
    });

    it('edits a ticket, sending only what changed', async () => {
      const state = 'a reported ticket';
      const { harness, element, entity, press } = await ticket(state);
      press('Edit');
      await rendered(harness);
      expect(element.querySelector<HTMLInputElement>('[aria-label=Title]')?.value).toBe(
        entity.title,
      );
      type(element, 'Title', 'Database refuses connections during deploys');
      answerAgents(http);
      openAssignees(element);
      await rendered(harness);
      http.expectOne(USERS_URL).flush(USERS);
      answerAgents(http);
      answerLoads(http);
      answerCapacity(http);
      await rendered(harness);
      chooseAssignee(element, 'dana.weber');
      await rendered(harness);
      press('Save');
      await settle();
      const call = http.expectOne(`/projects/api/work/${entity.qualifiedId}`);
      expect(call.request.method).toBe('PATCH');
      expect(call.request.body).toEqual({
        title: 'Database refuses connections during deploys',
        assigneeType: 'USER',
        assigneeId: 'u-1',
        expectedAssigneeId: null,
      });
      call.flush(goldenMaster(state, 'patchWork'));
      await reread(state, entity.qualifiedId);
      await rendered(harness);
      expect(element.querySelector('app-work-edit')).toBeNull();
    });

    it('reads the item again when its assignee was changed meanwhile (qits-5133)', async () => {
      const state = 'a reported ticket';
      const { harness, element, entity, press } = await ticket(state);
      press('Edit');
      await rendered(harness);
      answerAgents(http);
      openAssignees(element);
      await rendered(harness);
      http.expectOne(USERS_URL).flush(USERS);
      answerAgents(http);
      answerLoads(http);
      answerCapacity(http);
      await rendered(harness);
      chooseAssignee(element, 'dana.weber');
      await rendered(harness);
      press('Save');
      await settle();
      const url = `/projects/api/work/${entity.qualifiedId}`;
      http
        .expectOne(url)
        .flush(
          { message: 'it is assigned to scout now', error: 'ASSIGNEE_CHANGED' },
          { status: 409, statusText: 'Conflict' },
        );
      await rendered(harness);
      const read = http.expectOne(url);
      expect(read.request.method).toBe('GET');
      const scout = { assignee: 'scout', assigneeType: 'AGENT', assigneeId: 'a-2' };
      read.flush({ ...(goldenMaster(state, 'getWork') as object), ...scout });
      await rendered(harness);
      expect(element.querySelector('app-work-edit [role=alert]')?.textContent).toContain(
        'open it again to see who holds it now',
      );
      press('Cancel');
      await rendered(harness);
      press('Edit');
      await rendered(harness);
      expect(assigneeField(element).value).toBe('scout');
    });

    it('reshapes a ticket: reads it whole, says what it loses, then restates it', async () => {
      const state = 'a reported ticket';
      const { harness, element, entity, press } = await ticket(state);
      press('Reshape');
      await rendered(harness);
      press('Check');
      await settle();
      const read = http.expectOne(`/projects/api/work/${entity.qualifiedId}`);
      expect(read.request.method).toBe('GET');
      const recorded = goldenMaster(state, 'getWork');
      read.flush(recorded);
      await rendered(harness);
      expect(element.querySelector('[data-reshape-loses]')?.textContent?.trim()).toBe(
        'It loses nothing.',
      );
      press('Confirm reshape');
      await settle();
      const put = http.expectOne(
        (r) => r.method === 'PUT' && r.url === `/projects/api/work/${entity.qualifiedId}`,
      );
      expect(put.request.body).toEqual({
        archetype: 'TICKET',
        title: recorded.title,
        description: recorded.description,
        status: 'REPORTED',
        ticketType: recorded.ticketType,
        impetus: recorded.impetus,
        acceptanceCriteria: recorded.acceptanceCriteria,
      });
      put.flush(goldenMaster(state, 'putWork'));
      await reread(state, entity.qualifiedId);
      await rendered(harness);
      expect(element.querySelector('app-work-reshape')).toBeNull();
    });

    it('reserves a ticket for a person, then reads it again', async () => {
      const state = 'a ready for dev ticket';
      const { harness, entity, press } = await ticket(state);
      press('Reserve for a person');
      await settle();
      const call = http.expectOne(`/projects/api/work/${entity.qualifiedId}`);
      expect(call.request.method).toBe('PATCH');
      expect(call.request.body).toEqual({ tags: ['RESERVED_FOR_HUMAN'] });
      call.flush(goldenMaster(state, 'patchWork'));
      await settle();
      TestBed.tick();
      await settle();
      // Read again: the item is reserved now (derived: the recording's tags as the patch set them).
      http
        .expectOne(`/projects/api/work/${entity.qualifiedId}`)
        .flush({ ...(goldenMaster(state, 'getWork') as object), tags: ['RESERVED_FOR_HUMAN'] });
      await rendered(harness);
      expect(harness.routeNativeElement?.textContent).toContain('Reserved for a person');
      expect(
        [...harness.routeNativeElement!.querySelectorAll('button')].map((b) =>
          b.textContent?.trim(),
        ),
      ).toContain('Unreserve');
    });

    it('deletes a ticket after a second press, and then says it is gone', async () => {
      const state = 'a reported ticket';
      const { harness, element, entity, press } = await ticket(state);
      press('Delete');
      await rendered(harness);
      http.expectNone((r) => r.method === 'DELETE');
      press('Confirm delete?');
      await settle();
      const call = http.expectOne(`/projects/api/work/${entity.qualifiedId}`);
      expect(call.request.method).toBe('DELETE');
      call.flush(goldenMaster(state, 'deleteWork'));
      // Read again: the work without the ticket (derived from the recording).
      await reread(state, entity.qualifiedId, {
        ...(goldenMaster(state, 'listProjectWork') as object),
        entities: [],
      });
      await rendered(harness);
      expect(element.textContent).toContain(`There is no work item ${entity.qualifiedId}.`);
    });

    it('supersedes an epic after a second press, and says so', async () => {
      const { harness, element, entity, groups, press } = await shown('Implementing epic');
      expect(groups().find((g) => g.title === 'Item')?.actions).toEqual(['Supersede']);
      press('Supersede');
      await rendered(harness);
      press('Confirm supersede?');
      await settle();
      const call = http.expectOne(`/projects/api/work/${entity.qualifiedId}/status`);
      expect(call.request.body).toEqual({ target: 'SUPERSEDED' });
      // No recording holds a supersede: the answer is derived, the epic dropped with a successor.
      call.flush({ status: 'DROPPED', supersededByQualifiedId: 'contract-00000001-9' });
      await settle();
      TestBed.tick();
      await settle();
      for (const read of http.match(`/projects/api/work/${entity.qualifiedId}`)) {
        read.flush(null, { status: 404, statusText: 'Not Found' });
      }
      flushEach(
        http.match(readsProjectWork(project().slug)),
        goldenMaster(WORK, 'listProjectWork'),
      );
      await rendered(harness);
      // The dropped epic is in none of the open reads: its page reads the whole list (qits-5108).
      flushEach(
        http.match(readsProjectWork(project().slug)),
        goldenMaster(WORK, 'listProjectWork'),
      );
      await rendered(harness);
      expect(element.querySelector('[data-superseded]')?.textContent).toContain('Superseded');
    });
  });

  describe('after EntityTransitioned', () => {
    const project = () => goldenMaster('a project exists', 'listProjects').entries[0].project;

    /** Sends `entities` as one transition, once the stream is open, and lets the burst settle. */
    const transition = (entities: readonly object[]) => send('EntityTransitioned', { entities });

    async function send(name: string, payload: object) {
      // The stream opens a moment after the page subscribes (`REOPEN_DEBOUNCE_MS`).
      await new Promise((resolve) => setTimeout(resolve, REOPEN_DEBOUNCE_MS + 10));
      vi.useFakeTimers();
      const live = sources.filter((source) => source.readyState !== 2);
      live.forEach((source) =>
        source.push({
          id: 'e1',
          name,
          payload: JSON.stringify(payload),
        }),
      );
      vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
      vi.useRealTimers();
      await settle();
      // A resource starts its read again from an effect: let it run.
      TestBed.tick();
      await settle();
      await settle();
    }

    /** Answers the work list's re-read, and any open-workspaces re-read. */
    async function answerWork() {
      const work = goldenMaster(WORK, 'listProjectWork');
      flushProjectWork(http, project().slug, work);
      await settle();
      await settle();
      for (const read of http.match(OPEN_WORKSPACES)) {
        read.flush(workspacesGoldenMaster(BOUND, 'listOpenWorkspaces'));
      }
    }

    it('reads the work and the item again when it names this item', async () => {
      const { entity } = await shown('Reported ticket');
      const { qualifiedId } = entity;
      await transition([{ qualifiedId, projectId: project().slug, status: 'REFINED' }]);
      await answerWork();
      await answerDetail(WORK, entity.qualifiedId, false);
      await settle();
    });

    it('reads the item again after a comment on it, not on one whose id only starts the same', async () => {
      const { entity } = await shown('Reported ticket');
      await send('EntityCommented', { qualifiedId: `${entity.qualifiedId}0` });
      http.expectNone(`/projects/api/work/${entity.qualifiedId}/comments`);
      await send('EntityCommented', { qualifiedId: entity.qualifiedId });
      await answerDetail(WORK, entity.qualifiedId, false);
      await settle();
    });

    it('reads only the work again when it names another item of the project', async () => {
      const { entity } = await shown('Reported ticket');
      const qualifiedId = `${entity.qualifiedId}0`;
      await transition([{ qualifiedId, projectId: project().slug, status: 'DONE' }]);
      await answerWork();
      http.expectNone(`/projects/api/work/${entity.qualifiedId}/comments`);
    });

    it('reads nothing again when it names another project', async () => {
      await shown('Reported ticket');
      await transition([{ qualifiedId: 'another-1', projectId: 'another', status: 'DONE' }]);
      expectNoProjectWorkRead(http, project().slug);
      http.expectNone((r) => r.url.endsWith('/comments'));
      for (const read of http.match(OPEN_WORKSPACES)) {
        read.flush(workspacesGoldenMaster(BOUND, 'listOpenWorkspaces'));
      }
    });
  });

  describe('after qits-workspaces’ agent events (qits-1270)', () => {
    /** Sends one `AgentRemoved` about the item `workQualifiedId`, once the stream is open, and lets it settle. */
    async function removed(workQualifiedId: string) {
      await new Promise((resolve) => setTimeout(resolve, REOPEN_DEBOUNCE_MS + 10));
      vi.useFakeTimers();
      sources
        .filter((source) => source.readyState !== 2)
        .forEach((source) =>
          source.push({
            id: 'a1',
            name: 'AgentRemoved',
            payload: JSON.stringify({ workQualifiedId }),
          }),
        );
      vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
      vi.useRealTimers();
      await settle();
      // A resource starts its read again from an effect: let it run.
      TestBed.tick();
      await settle();
      await settle();
    }

    const history = (id: string) => `/workspaces/api/work/${id}/workspaces`;

    it('reads the item’s workspaces again, quietly, when an event names it', async () => {
      const { entity } = await shown('Reported ticket');
      await removed(entity.qualifiedId);
      for (const read of http.match(OPEN_WORKSPACES)) {
        read.flush(workspacesGoldenMaster(BOUND, 'listOpenWorkspaces'));
      }
      http
        .expectOne(history(entity.qualifiedId))
        .flush(workspacesGoldenMaster(NONE, 'listWorkItemWorkspaces'));
      await settle();
    });

    it('reads only the open workspaces again when it names another item', async () => {
      const { entity } = await shown('Reported ticket');
      await removed('someone-else');
      http.expectOne(OPEN_WORKSPACES).flush(workspacesGoldenMaster(BOUND, 'listOpenWorkspaces'));
      http.expectNone(history(entity.qualifiedId));
    });
  });

  it('resolves ticket dossier figures and regular attachment image URLs (qits-5883)', async () => {
    const state = 'a bug ticket in detail';
    const list = goldenMaster('a project exists', 'listProjects');
    const project = list.entries[0].project;
    const work = goldenMaster(state, 'listProjectWork');
    const ticket = work.entities.find(
      (e: { title: string }) => e.title === 'Invoice totals are off by one cent',
    );
    const ref: string = ticket.qualifiedId;
    const figId = '11111111-2222-4333-8444-555555555555';
    const attId = '66666666-7777-4888-8999-aaaaaaaaaaaa';

    const harness = await RouterTestingHarness.create();
    const navigated = harness.navigateByUrl(`/work/detail/${ref}`);
    await settle();
    http.expectOne('/projects/api/projects').flush(list);
    await navigated;
    TestBed.tick();
    await settle();
    TestBed.tick();
    await settle();
    await answerProjectWork(http, project.slug, work);
    http.expectOne(REGISTRY).flush(goldenMaster('the archetype registry', 'listWorkArchetypes'));

    http.expectOne(`/projects/api/work/${ref}`).flush(goldenMaster(state, 'getWork'));
    http
      .expectOne(`/projects/api/work/${ref}/comments`)
      .flush(goldenMaster(state, 'listWorkComments'));
    http.expectOne(`/projects/api/work/${ref}/attachments`).flush({
      attachments: [
        {
          id: attId,
          filename: 'screenshot.png',
          mimeType: 'image/png',
          size: 128,
          large: false,
          sha256: '00'.repeat(32),
          createdAt: '2026-12-30T00:00:00Z',
          path: `/projects/api/work/${ref}/attachments/${attId}/content`,
          url: `https://projects.example.org/projects/api/work/${ref}/attachments/${attId}/content`,
        },
      ],
    });
    await settle();
    TestBed.tick();
    await settle();
    const recordedDossier = goldenMaster(state, 'listWorkDossier');
    http.expectOne(`/projects/api/work/${ref}/dossier`).flush({
      pages: [
        {
          ...recordedDossier.pages[0],
          body: [
            `![Figure](/projects/api/work/${ref}/dossier-assets/${figId}/content)`,
            `![Screenshot](/projects/api/work/${ref}/attachments/${attId}/content)`,
          ].join('\n\n'),
        },
      ],
    });
    http
      .expectOne(`/projects/api/work/${ref}/dossier-assets`)
      .flush({ assets: [{ id: figId, label: 'Figure' }] });
    await answerWorkspaces();
    await settle();
    TestBed.tick();
    await settle();
    harness.fixture.detectChanges();

    const element = harness.routeNativeElement as HTMLElement;
    await vi.waitFor(() => {
      harness.fixture.detectChanges();
      expect(element.querySelectorAll('section[aria-label=Dossier] img')).toHaveLength(2);
    });
    const srcs = [...element.querySelectorAll('section[aria-label=Dossier] img')].map((img) =>
      img.getAttribute('src'),
    );
    expect(srcs).toEqual([
      expect.stringMatching(new RegExp(`/projects/api/work/${ref}/attachments/${figId}/content$`)),
      expect.stringMatching(new RegExp(`/projects/api/work/${ref}/attachments/${attId}/content$`)),
    ]);
  });

  it('says so when the project has no such work item', async () => {
    const list = goldenMaster('a project exists', 'listProjects');
    const project = list.entries[0].project;
    const harness = await RouterTestingHarness.create();
    const navigated = harness.navigateByUrl(`/work/detail/contract-00000001-999`);
    await settle();
    http.expectOne('/projects/api/projects').flush(list);
    await navigated;
    TestBed.tick();
    await settle();
    TestBed.tick();
    await settle();
    // Not in the open reads, so the whole list is read too (qits-5108): not there either.
    await answerProjectWork(http, project.slug, goldenMaster(WORK, 'listProjectWork'));
    http.expectOne(REGISTRY).flush(goldenMaster('the archetype registry', 'listWorkArchetypes'));
    await answerDetail(WORK, 'contract-00000001-999', false);
    // No item, so no history read: only the open workspaces.
    await answerWorkspaces();
    await settle();
    await harness.fixture.whenStable();
    const element = harness.routeNativeElement as HTMLElement;
    expect(element.textContent).toContain('There is no work item contract-00000001-999.');
    expect(element.querySelectorAll('button')).toHaveLength(0);
  });

  it('renders an AGENT ticket assignee with <app-agent-name [lazy]="true"> and zero eager agent HTTP calls (qits-6103)', async () => {
    const state = 'a reported ticket';
    const list = goldenMaster('a project exists', 'listProjects');
    const project = list.entries[0].project;
    const work = goldenMaster(state, 'listProjectWork');
    const entity = work.entities[0];
    const harness = await RouterTestingHarness.create();
    const navigated = harness.navigateByUrl(`/work/detail/${entity.qualifiedId}`);
    await settle();
    http.expectOne('/projects/api/projects').flush(list);
    await navigated;
    TestBed.tick();
    await settle();
    TestBed.tick();
    await settle();
    await answerProjectWork(http, project.slug, work);
    http.expectOne(REGISTRY).flush(goldenMaster('the archetype registry', 'listWorkArchetypes'));

    const agentId = '00000000-0000-4000-8000-000000000040';
    http.expectOne(`/projects/api/work/${entity.qualifiedId}`).flush({
      ...(goldenMaster(state, 'getWork') as object),
      assignee: 'worker-40',
      assigneeType: 'AGENT',
      assigneeId: agentId,
    });
    http.expectOne(`/projects/api/work/${entity.qualifiedId}/comments`).flush({ entries: [] });
    http
      .expectOne(`/projects/api/work/${entity.qualifiedId}/attachments`)
      .flush({ attachments: [] });
    await settle();
    TestBed.tick();
    await settle();
    http.expectOne(`/projects/api/work/${entity.qualifiedId}/dossier`).flush({ pages: [] });
    http.expectOne(`/projects/api/work/${entity.qualifiedId}/dossier-assets`).flush({ assets: [] });
    await answerWorkspaces();
    await settle();
    TestBed.tick();
    await settle();
    harness.fixture.detectChanges();

    const element = harness.routeNativeElement as HTMLElement;
    const trigger = element.querySelector<HTMLButtonElement>(
      'app-work-fields app-agent-name button.app-agent-trigger',
    );
    expect(trigger?.textContent?.trim()).toBe('worker-40');
    http.expectNone(`/workspaces/api/agents/${agentId}`);
  });
});
