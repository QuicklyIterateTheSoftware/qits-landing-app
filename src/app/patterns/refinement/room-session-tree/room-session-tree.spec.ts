import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHeyApiClient } from '../../../api/workspaces/client/client.gen';
import type { RefinementRoom } from '$core/refinement/refinement.consumes';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { goldenMaster, workspacesGoldenMaster } from '../../../../testing/golden-masters';
import { fakeRoomEvents, pastDebounce } from '../../../../testing/room-events';
import { RoomSessionTree } from './room-session-tree';

/**
 * The room's session history. The room is qits-projects' "a project whose agents qits-workspaces
 * runs" (RUNNING, with its agent), the sessions qits-workspaces' "a resolved workspace slot with an
 * archived agent session" (one counted session). No recording holds a second session or a
 * sub-agent, so that case derives them from the recorded one. "a ticket with a design" is a room
 * without an agent.
 */
const WITHOUT_AGENT = 'a ticket with a design';

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('RoomSessionTree', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<RoomSessionTree>;
  let events: ReturnType<typeof fakeRoomEvents>;
  const room = (): RefinementRoom =>
    goldenMaster('a project whose agents qits-workspaces runs', 'getWorkRefinement').refinement;
  const recorded = () =>
    workspacesGoldenMaster(
      'a resolved workspace slot with an archived agent session',
      'listAgentSessions',
    );
  const url = () => `/workspaces/api/agents/${room().agentId}/sessions`;

  beforeEach(() => (events = fakeRoomEvents()));

  async function drawn(theRoom: RefinementRoom) {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspacesClient),
        events.provider,
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RoomSessionTree);
    fixture.componentRef.setInput('room', theRoom);
    fixture.detectChanges();
    await settle();
  }

  async function shown(theRoom: RefinementRoom, body: object) {
    await drawn(theRoom);
    http.expectOne(url()).flush(body);
    await settle();
    fixture.detectChanges();
  }

  afterEach(() => http.verify());

  const element = () => fixture.nativeElement as HTMLElement;
  const rows = () => [...element().querySelectorAll('li.session-row')] as HTMLElement[];

  it('says that the room has no recorded session', async () => {
    await shown(room(), { sessions: [] });
    expect(rows()).toEqual([]);
    expect(element().textContent).toContain('This room has no recorded session yet.');
  });

  it('shows the recorded session with its count, live while the room runs', async () => {
    await shown(room(), recorded());
    expect(rows()).toHaveLength(1);
    expect(rows()[0].getAttribute('data-qits-item')).toBe(`id=${recorded().sessions[0].sessionId}`);
    expect(rows()[0].textContent).toContain('2 messages');
    expect(rows()[0].textContent).toContain('live');
  });

  it('marks no session live while the room’s session is stopped', async () => {
    await shown({ ...room(), runtimeStatus: 'STOPPED', commandId: null }, recorded());
    expect(rows()[0].textContent).not.toContain('live');
  });

  it('shows the newest session first, its sub-agents under it', async () => {
    const [first] = recorded().sessions;
    const later = { ...first, sessionId: 'later-session', startedAt: '2026-01-02T00:00:00Z' };
    later.subagents = [{ agentId: 'sub-1', description: 'Read the code', messageCount: 1 }];
    await shown(room(), { sessions: [first, later] });
    const [newest, sub, oldest] = rows();
    expect(rows()).toHaveLength(3);
    expect(newest.textContent).toContain('live');
    expect(sub.textContent).toContain('Read the code');
    expect(sub.style.marginLeft).toBe('1.25rem');
    expect(oldest.textContent).toContain('2 messages');
    expect(oldest.textContent).not.toContain('live');
  });

  it('reads the sessions again when the room’s session changes (SESSION), and only then', async () => {
    await shown(room(), recorded());
    events.emit('SESSION', room().id! + 1);
    events.emit('DRAFT', room().id!);
    await pastDebounce();
    http.expectNone(url());
    events.emit('SESSION', room().id!);
    await pastDebounce();
    http.expectOne(url()).flush({ sessions: [] });
    await settle();
    fixture.detectChanges();
    expect(rows()).toEqual([]);
  });

  it('reads nothing for a room without an agent, and says so', async () => {
    await drawn(goldenMaster(WITHOUT_AGENT, 'getWorkRefinement').refinement);
    // `afterEach`'s verify: nothing was asked.
    expect(element().textContent).toContain('This room has no agent, so it has no sessions.');
  });
});
