import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { client as workspaceDaemonClient } from '../../../api/workspace-daemon/client.gen';
import { provideHeyApiClient } from '../../../api/workspace-daemon/client/client.gen';
import type { RefinementRoom } from '$core/refinement/refinement.consumes';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import {
  goldenMaster,
  workspaceDaemonGoldenMaster,
  workspacesGoldenMaster,
} from '../../../../testing/golden-masters';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { fakeRoomEvents, pastDebounce } from '../../../../testing/room-events';
import { RoomSessionTree } from './room-session-tree';

/**
 * The room's session history. The room is qits-projects' "a ticket with a design" (STARTING, its
 * desk at project …0002); the lineage is qits-workspace-daemon's "a daemon that drove one agent
 * session" (one root session, counted, never keyed). No recording keys a session to a room, forks
 * one or runs it, so the keyed cases derive their answer from that recording: its session stamped
 * with the room's entity id, a fork of it beneath (not counted yet), and the room RUNNING on the
 * session's newest command.
 */
const ROOM_STATE = 'a ticket with a design';
const DROVE = 'a daemon that drove one agent session';
const SESSIONS =
  'https://projects.qits.example/projects/container/00000000-0000-4000-8000-000000000002/agent-sessions';

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('RoomSessionTree', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<RoomSessionTree>;
  let events: ReturnType<typeof fakeRoomEvents>;
  const room = (): RefinementRoom => goldenMaster(ROOM_STATE, 'getWorkRefinement').refinement;
  const recorded = () => workspaceDaemonGoldenMaster(DROVE, 'listAgentSessions');

  /** The recording with its one session keyed to the room, and a fork of it beneath. */
  function keyed() {
    const body = structuredClone(recorded());
    const session = body.sessions[0];
    session.sessionKey = room().entityId;
    session.children = [
      {
        sessionId: '00000000-0000-4000-8000-00000000a003',
        firstRecordedAt: '2026-10-01T13:00:00Z',
        forkedFromSessionId: session.sessionId,
        subagents: [],
        children: [],
      },
    ];
    return body;
  }

  beforeEach(() => (events = fakeRoomEvents()));

  async function shown(theRoom: RefinementRoom, body: object, from = SESSIONS) {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspaceDaemonClient),
        provideHeyApiClient(workspacesClient),
        provideTestPlatformOrigins({ projects: 'https://projects.qits.example' }),
        events.provider,
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RoomSessionTree);
    fixture.componentRef.setInput('room', theRoom);
    fixture.detectChanges();
    await settle();
    http.expectOne(from).flush(body);
    await settle();
    fixture.detectChanges();
  }

  afterEach(() => http.verify());

  const element = () => fixture.nativeElement as HTMLElement;
  const rows = () => [...element().querySelectorAll('li.session-row')] as HTMLElement[];

  it('shows none of the desk’s sessions that the desk did not run for the room', async () => {
    await shown(room(), recorded());
    expect(rows()).toEqual([]);
    expect(element().textContent).toContain('The desk has recorded no session for this room.');
  });

  it('shows the room’s session with its fork nested under it', async () => {
    await shown(room(), keyed());
    const [root, fork] = rows();
    expect(rows().length).toBe(2);
    expect(root.textContent).toContain('00000000…');
    expect(root.textContent).toContain('12 messages');
    expect(root.textContent).not.toContain('fork');
    expect(root.getAttribute('data-qits-item')).toBe('id=00000000-0000-4000-8000-00000000a002');
    expect(fork.textContent).toContain('fork');
    expect(fork.textContent).toContain('messages counted when the run ends');
    expect(fork.style.marginLeft).toBe('1.25rem');
    expect(element().textContent).not.toContain('live');
  });

  it('marks the session the running room drives', async () => {
    await shown(
      { ...room(), runtimeStatus: 'RUNNING', commandId: '00000000-0000-4000-8000-00000000a001' },
      keyed(),
    );
    expect(rows()[0].textContent).toContain('live');
    expect(rows()[1].textContent).not.toContain('live');
  });

  it('reads the agent’s sessions at qits-workspaces while that service runs the room', async () => {
    const { refinement } = goldenMaster(
      'a project whose agents qits-workspaces runs',
      'getWorkRefinement',
    );
    const body = workspacesGoldenMaster(
      'a resolved workspace slot with an archived agent session',
      'listAgentSessions',
    );
    // The recording's one session, a later one, and a sub-agent of it, which no recording holds.
    const [first] = body.sessions;
    const later = { ...first, sessionId: 'later-session', startedAt: '2026-01-02T00:00:00Z' };
    later.subagents = [{ agentId: 'sub-1', description: 'Read the code', messageCount: 1 }];
    await shown(
      refinement,
      { sessions: [first, later] },
      `/workspaces/api/agents/${refinement.agentId}/sessions`,
    );
    const [newest, sub, oldest] = rows();
    expect(rows().length).toBe(3);
    expect(newest.textContent).toContain('live');
    expect(sub.textContent).toContain('Read the code');
    expect(oldest.textContent).toContain('2 messages');
    expect(oldest.textContent).not.toContain('live');
  });

  it('reads the sessions again when the room’s session changes (SESSION), and only then', async () => {
    await shown(room(), keyed());
    events.emit('SESSION', room().id! + 1);
    events.emit('DRAFT', room().id!);
    await pastDebounce();
    http.expectNone(SESSIONS);
    events.emit('SESSION', room().id!);
    await pastDebounce();
    http.expectOne(SESSIONS).flush(recorded());
    await settle();
    fixture.detectChanges();
    expect(rows()).toEqual([]);
  });

  it('reads nothing for a room that names no desk', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspaceDaemonClient),
        provideHeyApiClient(workspacesClient),
        provideTestPlatformOrigins({ projects: 'https://projects.qits.example' }),
        events.provider,
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RoomSessionTree);
    fixture.componentRef.setInput('room', { ...room(), deskBase: null });
    fixture.detectChanges();
    await settle();
    expect(element().textContent).toContain('This room names no desk');
  });
});
