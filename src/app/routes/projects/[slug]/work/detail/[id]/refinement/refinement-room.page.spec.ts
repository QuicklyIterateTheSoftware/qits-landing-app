import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideQitsWorkBriefs } from '$core/work/work-briefs';
import { client as projectsClient } from '../../../../../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../../../../../api/projects/client/client.gen';
import { EVENT_SOURCE } from '$core/events/domain-events';
import { goldenMaster } from '../../../../../../../../testing/golden-masters';
import { fakeRoomEvents, pastDebounce } from '../../../../../../../../testing/room-events';
import { flushEach, readsProjectWork } from '../../../../../../../../testing/project-work';
import { testWorkLink } from '../../../../../../../../testing/work-link';
import { RefinementRoomPage } from './refinement-room.page';

/**
 * The refinement room page on qits-projects' golden masters. The project is the one of "a project
 * exists"; its work, the item (`getWork`), its empty dossier and its Status move are "a reported
 * ticket"'s (a REPORTED ticket, `contract-00000001-1`); its room, peers and images are "a ticket
 * with a design"'s (room 1, STARTING), the same qualified id over another seed: the page finds the
 * room by the item's qualified id, never by its entity id. "a reported ticket" also records the
 * item with no room, and "a refined ticket" an open refused. A STOPPED room (which the entry asks a
 * session for) is the design state's stop answer.
 */
const WORK = 'a reported ticket';
const ROOM = 'a ticket with a design';
const ID = 'contract-00000001-1';
const ITEM = `/projects/api/work/${ID}`;

const settle = () => new Promise((resolve) => setTimeout(resolve));

class FakeSource {
  onmessage: ((message: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  readyState = 1;
  close() {}
}

describe('RefinementRoomPage', () => {
  let http: HttpTestingController;
  let events: ReturnType<typeof fakeRoomEvents>;

  beforeEach(() => {
    events = fakeRoomEvents();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'projects/:slug/work/detail/:id/refinement', component: RefinementRoomPage },
          { path: 'projects/:slug/work/detail/:id', children: [] },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        { provide: EVENT_SOURCE, useValue: () => new FakeSource() },
        // The resources' `refreshOn` (the room's `RefinementRoomChanged`, qits-3088); the page's
        // own `DomainEvents` subscriptions ride a source that never speaks.
        events.provider,
        // Work references in the room: no briefs, links to the bare path. The library's defaults
        // need platform origins, which this app does not provide.
        testWorkLink,
        provideQitsWorkBriefs(async () => []),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const project = () => goldenMaster('a project exists', 'listProjects').entries[0].project;

  /** Lets effects and the generated client's awaits run. */
  async function turn() {
    TestBed.tick();
    await settle();
    await settle();
  }

  /** Answers every open request whose URL is `url`. */
  function answer(url: string, body: object | null, status = 200) {
    for (const request of http.match(url)) {
      request.flush(body, { status, statusText: status === 200 ? 'OK' : 'Refused' });
    }
  }

  /**
   * Opens the room page at `query`, answering the frame's reads and the item's; `room` is the
   * room's answer (`null`: the item has none), `at` the item as the address names it.
   */
  async function opened(room: object, query = '', at = ID) {
    const item = `/projects/api/work/${at}`;
    const harness = await RouterTestingHarness.create();
    const navigated = harness.navigateByUrl(
      `/projects/${project().slug}/work/detail/${at}/refinement${query}`,
    );
    await settle();
    answer('/projects/api/projects', goldenMaster('a project exists', 'listProjects'));
    await navigated;
    await turn();
    flushEach(http.match(readsProjectWork(project().id)), goldenMaster(WORK, 'listProjectWork'));
    answer(
      '/projects/api/work/archetypes',
      goldenMaster('the archetype registry', 'listWorkArchetypes'),
    );
    answer(`${item}/refinement`, room);
    answer(item, goldenMaster(WORK, 'getWork'));
    await turn();
    answer(`${item}/dossier`, goldenMaster(WORK, 'listWorkDossier'));
    await turn();
    harness.fixture.detectChanges();
    const element = harness.routeNativeElement as HTMLElement;
    const button = (label: string) =>
      [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as
        HTMLButtonElement | undefined;
    return { harness, element, button };
  }

  /** Answers the reads a room brings: its peers and its images. */
  async function roomReads() {
    answer(
      `/projects/api/projects/${project().id}/refinements`,
      goldenMaster(ROOM, 'listProjectRefinements'),
    );
    answer(
      '/projects/api/refinements/1/prompt-attachments',
      goldenMaster('an epic with a sketch to inline', 'listRefinementPromptAttachments'),
    );
    await turn();
  }

  it('follows the room live: its session, its images, a room of the item opened elsewhere', async () => {
    await opened(goldenMaster(ROOM, 'getWorkRefinement'));
    await roomReads();
    // Another part, or another room's session: the room is not read again.
    events.emit('DRAFT', 1);
    events.emit('SESSION', 2, { qualifiedId: 'contract-00000009-1', workId: 'other' });
    await pastDebounce();
    http.expectNone(`${ITEM}/refinement`);
    // The room's session moved: the room (and the project's rooms) are read again.
    events.emit('SESSION', 1, { projectId: project().id });
    await pastDebounce();
    http.expectOne(`${ITEM}/refinement`).flush(goldenMaster(ROOM, 'getWorkRefinement'));
    http
      .expectOne(`/projects/api/projects/${project().id}/refinements`)
      .flush(goldenMaster(ROOM, 'listProjectRefinements'));
    await turn();
    // A room of this item discarded and opened elsewhere (another id): matched by the item.
    events.emit('ROOM', 5);
    await pastDebounce();
    http.expectOne(`${ITEM}/refinement`).flush(goldenMaster(ROOM, 'getWorkRefinement'));
    await turn();
    // The images changed.
    events.emit('IMAGES', 1);
    await pastDebounce();
    http
      .expectOne('/projects/api/refinements/1/prompt-attachments')
      .flush(goldenMaster('an epic with a sketch to inline', 'listRefinementPromptAttachments'));
    await turn();
  });

  it('reads its peers again for a room of its project, named by UUID or by slug (qits-3083)', async () => {
    await opened(goldenMaster(ROOM, 'getWorkRefinement'));
    await roomReads();
    const peers = `/projects/api/projects/${project().id}/refinements`;
    const other = { qualifiedId: 'contract-00000009-1', workId: 'other' };
    // Another project's room, by UUID or by slug: the peers are not read again.
    events.emit('ROOM', 2, { ...other, projectId: '00000000-0000-4000-8000-0000000000ff' });
    events.emit('SESSION', 2, { ...other, projectId: 'another-project' });
    await pastDebounce();
    http.expectNone(peers);
    // A peer of this project, named by its UUID (publishers before qits-2909's phase B).
    events.emit('ROOM', 2, { ...other, projectId: project().id });
    await pastDebounce();
    http.expectOne(peers).flush(goldenMaster(ROOM, 'listProjectRefinements'));
    await turn();
    // The same, named by its slug (qits-2909's phase B on).
    events.emit('SESSION', 2, { ...other, projectId: project().slug });
    await pastDebounce();
    http.expectOne(peers).flush(goldenMaster(ROOM, 'listProjectRefinements'));
    await turn();
  });

  it('shows the item’s room: its tabs, the item and its peers', async () => {
    const { element, harness } = await opened(goldenMaster(ROOM, 'getWorkRefinement'));
    await roomReads();
    harness.fixture.detectChanges();
    const tabs = [...element.querySelectorAll('nav a')].map((a) => a.textContent?.trim());
    expect(tabs).toEqual(['Item', 'Session', 'Chat', 'Dossier', 'Sketch', 'Designs']);
    expect(element.querySelector('nav a')?.getAttribute('aria-current')).toBe('page');
    expect(element.textContent).toContain('Database runs out of connection slots during deploys');
    // The project's one room is this one: listed, marked, and linked by its
    // item's qualified id.
    const rooms = element.querySelector('section[aria-label=Rooms]')!;
    expect(rooms.textContent).toContain('(this room)');
    expect(rooms.querySelector('a')?.getAttribute('href')).toBe(
      `/projects/${project().slug}/work/detail/${goldenMaster(ROOM, 'getWorkRefinement').refinement.qualifiedId}/refinement?tab=chat`,
    );
    // A STARTING room is on its way: entering asks for nothing.
    http.expectNone(`/projects/api/refinements/1/ensure`);
  });

  it('finds the item of an old address, which names it by its UUID (qits-4931)', async () => {
    const uuid = goldenMaster(WORK, 'getWork').id;
    const { element, button, harness } = await opened(
      goldenMaster(ROOM, 'getWorkRefinement'),
      '',
      uuid,
    );
    await roomReads();
    harness.fixture.detectChanges();
    expect(element.querySelector('h1')?.textContent?.trim()).toBe(
      goldenMaster(WORK, 'listProjectWork').entities[0].title,
    );
    button('Mark refined')!.click();
    await settle();
    http.expectOne(`${ITEM}/status`);
  });

  it('asks a stopped room’s session for on entry, once', async () => {
    const { harness } = await opened(goldenMaster(ROOM, 'stopRefinementSession'));
    await roomReads();
    const ensure = http.expectOne('/projects/api/refinements/1/ensure');
    expect(ensure.request.method).toBe('POST');
    ensure.flush(goldenMaster(ROOM, 'ensureRefinementSession'));
    await turn();
    // The room is read again after the ensure: STARTING now, so nothing more is asked.
    answer(`${ITEM}/refinement`, goldenMaster(ROOM, 'getWorkRefinement'));
    await turn();
    harness.fixture.detectChanges();
    http.expectNone('/projects/api/refinements/1/ensure');
  });

  it('offers Start refining for an item with no room, and opens one', async () => {
    const { element, button, harness } = await opened(goldenMaster(WORK, 'getWorkRefinement'));
    expect(element.textContent).toContain('No refinement room is open');
    button('Start refining')!.click();
    await settle();
    const start = http.expectOne(
      (request) => request.method === 'POST' && request.url === `${ITEM}/refinement`,
    );
    start.flush(goldenMaster(ROOM, 'startWorkRefinement'));
    await turn();
    answer(`${ITEM}/refinement`, goldenMaster(ROOM, 'getWorkRefinement'));
    await turn();
    await roomReads();
    harness.fixture.detectChanges();
    expect(element.querySelectorAll('nav a')).toHaveLength(6);
  });

  it('says why an open was refused', async () => {
    const { element, button, harness } = await opened(goldenMaster(WORK, 'getWorkRefinement'));
    button('Start refining')!.click();
    await settle();
    http
      .expectOne((request) => request.method === 'POST')
      .flush(goldenMaster('a refined ticket', 'startWorkRefinement'), {
        status: 409,
        statusText: 'Conflict',
      });
    await turn();
    harness.fixture.detectChanges();
    expect(element.textContent).toContain('only a REPORTED ticket can be refined');
  });

  it('opens the tab ?tab= names', async () => {
    const { element, harness } = await opened(
      goldenMaster(ROOM, 'getWorkRefinement'),
      '?tab=designs',
    );
    await roomReads();
    harness.fixture.detectChanges();
    await turn();
    answer('/projects/api/refinements/1/designs', goldenMaster(ROOM, 'listRefinementDesigns'));
    await turn();
    harness.fixture.detectChanges();
    expect(element.querySelector('app-room-designs')).not.toBeNull();
    expect(element.textContent).toContain('Export button');
    const current = element.querySelector('nav a[aria-current=page]');
    expect(current?.textContent?.trim()).toBe('Designs');
  });

  it('moves the item from the room, then opens its page', async () => {
    const { button, harness } = await opened(goldenMaster(ROOM, 'getWorkRefinement'));
    await roomReads();
    harness.fixture.detectChanges();
    button('Mark refined')!.click();
    await settle();
    const move = http.expectOne(`${ITEM}/status`);
    expect(move.request.body).toEqual({ target: 'REFINED' });
    move.flush(goldenMaster(WORK, 'setWorkStatus'));
    await turn();
    expect(TestBed.inject(Router).url).toBe(`/projects/${project().slug}/work/detail/${ID}`);
  });
});
