import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page } from 'vitest/browser';
import type { RefinementRoom } from '$core/refinement/refinement.consumes';
import { goldenMaster, type Provider } from '../../../../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../../../testing/browser/shell-menus';

/**
 * Screenshots of a work item's refinement room (qits-3086) inside the shell (`openRoute`), answered
 * with qits-projects' golden masters. The project is "a project exists"'; its work, the item (a
 * REPORTED ticket, `contract-00000001-1`), its empty dossier and its thread come from "a reported
 * ticket"; the room, the project's rooms and the designs from "a ticket with a design" (the same
 * qualified id over another seed: the page finds the room by the item's qualified id), the draft
 * from "a refinement room with a prompt draft" and the images from "an epic with a sketch to
 * inline" (both room 1). "a reported ticket" also records the item with no room. The Session
 * tab's history is qits-workspace-daemon's "a daemon that drove one agent session", whose one session
 * the desk ran for no room, so the tab says the room has none (qits-3089).
 *
 * - `room-item`, `room-session`, `room-chat`, `room-dossier`, `room-sketch`, `room-designs`: each
 *   tab of the room (STARTING, queued at the desk: no terminal and no conversation yet);
 * - `room-design-opened`: a design opened in its frame;
 * - `no-room`: the item with no room, offering Start refining.
 *
 * Its exits (epic qits-2000), each followed once: a tab (`switch-refinement-tab` `open`), the
 * back link (`leave-refinement-room` `item`) and a room of the project (`open-refinement-peer`
 * `room`, by the room's entity id: the design state's item is not in this work). The page each
 * leaves for is answered with errors (`leftFor`).
 */
const WORK = 'a reported ticket';
const ROOM = 'a ticket with a design';
const DRAFT = 'a refinement room with a prompt draft';
const IMAGES = 'an epic with a sketch to inline';
const ID = 'contract-00000001-1';
const ITEM = `/projects/api/work/${ID}`;
const REFINEMENT = '/projects/api/refinements/1';
/** The sessions of the room's desk, from qits-workspace-daemon (qits-3089). */
const DESK = 'a daemon that drove one agent session';

describe('RefinementRoomPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  /** Answers every open request for `url` with `state`'s recorded `operationId` of `provider`. */
  async function answer(url: string, state: string, operationId: string, provider?: Provider) {
    const requests = http.match((request) => request.url === url && request.method === 'GET');
    if (requests.length === 0) return;
    const body = await goldenMaster(state, operationId, provider);
    for (const request of requests) request.flush(body);
  }

  /** The room page at `query`, every read answered; `room` the state answering the room read. */
  async function shown(room: string, query = '') {
    await page.viewport(1140, 900);
    const opened = await openRoute(
      (project) => `/projects/${project.slug}/work/detail/${ID}/refinement${query}`,
      { work: WORK },
    );
    await answer('/projects/api/work/archetypes', 'the archetype registry', 'listWorkArchetypes');
    await answer(`${ITEM}/refinement`, room, 'getWorkRefinement');
    await answer(ITEM, WORK, 'getWork');
    await opened.settled();
    await answer(`${ITEM}/dossier`, WORK, 'listWorkDossier');
    await answer(
      `/projects/api/projects/${opened.project.id}/refinements`,
      ROOM,
      'listProjectRefinements',
    );
    await answer(`${REFINEMENT}/prompt-attachments`, IMAGES, 'listRefinementPromptAttachments');
    await opened.settled();
    await answer(`${REFINEMENT}/prompt-draft`, DRAFT, 'getRefinementPromptDraft');
    await answer(`${REFINEMENT}/designs`, ROOM, 'listRefinementDesigns');
    const { refinement } = await goldenMaster<{ refinement: RefinementRoom | null }>(
      room,
      'getWorkRefinement',
    );
    const sessions = `${refinement?.deskBase}agent-sessions`;
    await answer(sessions, DESK, 'listAgentSessions', 'qits-workspace-daemon');
    await opened.settled();
    const view = page.elementLocator(opened.page);
    const frame = page.elementLocator(opened.frame);
    return { opened, view, frame };
  }

  it('shows the room’s item, its moves and the project’s rooms', async () => {
    const { opened, view, frame } = await shown(ROOM);
    await expect.element(view.getByRole('navigation', { name: 'Refinement room' })).toBeVisible();
    await expect
      .element(view.getByRole('region', { name: 'Rooms' }))
      .toMatchTextContent(/this room/);
    await expect.element(frame).toMatchScreenshot('room-item', { kind: 'DATA' });
    await shootShellMenus(opened, 'room-item');
  });

  it.each([
    ['session', 'room-session', 'Desk: queued'],
    ['chat', 'room-chat', 'Export data flow'],
    ['dossier', 'room-dossier', 'Dossier'],
    ['sketch', 'room-sketch', 'Export data flow'],
    ['designs', 'room-designs', 'Export button'],
  ])('shows the %s tab', async (tab, name, says) => {
    const { view, frame } = await shown(ROOM, `?tab=${tab}`);
    await expect.element(view).toMatchTextContent(new RegExp(says));
    await expect.element(frame).toMatchScreenshot(name, { kind: 'DATA' });
  });

  it.each([
    ['Red', 'Thin'],
    ['Blue', 'Thick'],
    ['Green', 'Medium'],
  ])('sketches in %s, %s', async (ink, weight) => {
    const { opened, view, frame } = await shown(ROOM, '?tab=sketch');
    await view.getByRole('button', { name: ink, exact: true }).click();
    await view.getByRole('button', { name: weight, exact: true }).click();
    await commands.parkPointer();
    await opened.settled();
    await expect
      .element(frame)
      .toMatchScreenshot(`room-sketch-${ink.toLowerCase()}`, { kind: 'DATA' });
  });

  it('erases on the sketch', async () => {
    const { opened, view, frame } = await shown(ROOM, '?tab=sketch');
    await view.getByRole('button', { name: 'Erase' }).click();
    await commands.parkPointer();
    await opened.settled();
    await expect.element(frame).toMatchScreenshot('room-sketch-erase', { kind: 'DATA' });
  });

  it('opens a saved sketch to draw on', async () => {
    const { opened, view, frame } = await shown(ROOM, '?tab=sketch');
    const open = view.getByRole('button', { name: 'Open', exact: true }).first();
    await open.click();
    await commands.parkPointer();
    // Back to the top: the click scrolled the page to the button.
    opened.page.closest('main')?.scrollTo(0, 0);
    window.scrollTo(0, 0);
    await opened.settled();
    await expect.element(open).toHaveAttribute('aria-pressed', 'true');
    await expect.element(frame).toMatchScreenshot('room-sketch-opened', { kind: 'DATA' });
  });

  it('opens a design in its frame', async () => {
    const { opened, view, frame } = await shown(ROOM, '?tab=designs');
    await view.getByRole('button', { name: /Export button/ }).click();
    await opened.settled();
    await answer(
      `${REFINEMENT}/designs/00000000-0000-4000-8000-000000000001`,
      ROOM,
      'getRefinementDesign',
    );
    await opened.settled();
    await expect.element(view.getByTitle('Design: Export button')).toBeVisible();
    await expect.element(frame).toMatchScreenshot('room-design-opened', { kind: 'DATA' });
  });

  it('opens the form that adds a design', async () => {
    const { view, frame } = await shown(ROOM, '?tab=designs');
    await view.getByText('Add design', { exact: true }).first().click();
    await commands.parkPointer();
    await expect.element(frame).toMatchScreenshot('room-design-add', { kind: 'DATA' });
  });

  it('offers Start refining for an item with no room', async () => {
    const { view, frame } = await shown(WORK);
    await expect
      .element(view.getByRole('region', { name: 'Start refining' }))
      .toMatchTextContent(/No refinement room is open/);
    await expect.element(frame).toMatchScreenshot('no-room', { kind: 'NO_DATA' });
  });

  /**
   * Lets the navigation an exit started finish, and answers every read the page it left for makes
   * with a 404: that page is not this spec's (`idle()`, qits-2056).
   */
  async function leftFor(opened: OpenedRoute) {
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const open = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of open) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = open.length ? 0 : quiet + 1;
    }
  }

  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  it('switch-refinement-tab open: a tab opens its view', async () => {
    const { opened, view } = await shown(ROOM);
    await view.getByRole('link', { name: 'Designs' }).click();
    await leftFor(opened);
    expect(reached()).toEqual(['switch-refinement-tab:open']);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/work/detail/${ID}/refinement?tab=designs`,
    );
  });

  it('leave-refinement-room item: the back link opens the item', async () => {
    const { opened, view } = await shown(ROOM);
    // The page's first link: the Rooms list names the item too.
    await view.getByRole('link', { name: ID, exact: true }).first().click();
    await leftFor(opened);
    expect(reached()).toEqual(['leave-refinement-room:item']);
    expect(TestBed.inject(Router).url).toBe(`/projects/${opened.project.slug}/work/detail/${ID}`);
  });

  it('open-refinement-peer room: a room of the project opens its Chat', async () => {
    const { opened, view } = await shown(ROOM);
    const { qualifiedId } = (await goldenMaster(ROOM, 'getWorkRefinement')).refinement;
    await view
      .getByRole('region', { name: 'Rooms' })
      .getByRole('link', { name: qualifiedId })
      .click();
    await leftFor(opened);
    expect(reached()).toEqual(['open-refinement-peer:room']);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/work/detail/${qualifiedId}/refinement?tab=chat`,
    );
  });
});
