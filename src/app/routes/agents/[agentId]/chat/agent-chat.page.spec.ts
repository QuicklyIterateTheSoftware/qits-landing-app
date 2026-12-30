import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID, signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { client as workspacesClient } from '../../../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../../../api/workspaces/client/client.gen';
import { client as workspaceDaemonClient } from '../../../../api/workspace-daemon/client.gen';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { EVENT_SOURCE, type EventSourceLike } from '$core/events/domain-events';
import { WEB_SOCKET } from '$core/platform/web-socket';
import { OPEN_AGENT, type OpenAgentRead } from '$core/workspaces/open-agent';
import { PickedContext } from '$core/workspaces/picked-context';
import {
  workspaceDaemonGoldenMaster,
  workspacesGoldenMaster,
} from '../../../../../testing/golden-masters';
import { adhocAgent, stopped, waiting } from '../../../../../testing/adhoc';
import { provideTestPlatformOrigins } from '../../../../../testing/platform-origins';
import { AgentChatPage, TRANSCRIPT_POLL_MS } from './agent-chat.page';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const TURNS = 'a workspace daemon with an agent that has taken turns';
const DRAFTED = 'an agent with a saved prompt draft';
const ORIGIN = 'https://workspaces.qits.example';
// qits-workspaces' agent of the bug ticket, RUNNING in slot 1: the same agent the daemon's states
// name.
const AGENT = workspacesGoldenMaster('an agent whose workspace is starting', 'listAgents')
  .agents[0];
const agentId: string = AGENT.agentId;
const LOG = `${ORIGIN}/workspaces/agent/${agentId}/log?channel=TRANSCRIPT`;
/** The recorded answer's cursor, as the next read sends it. */
const NEXT = `${LOG}&cursor=${workspaceDaemonGoldenMaster(TURNS, 'getCommandLog').cursor}`;
/** Another agent, which the tab is turned to while it is open. */
const OTHER = '00000000-0000-4000-8000-0000000000a2';
const DRAFT = `/workspaces/api/agents/${agentId}/prompt-draft`;

describe('AgentChatPage', () => {
  let http: HttpTestingController;
  let streams: string[];
  let sockets: string[];
  let loads: string[];
  let harness: RouterTestingHarness;
  let agent: typeof AGENT;
  let shownAgentId: WritableSignal<string>;

  beforeEach(async () => {
    streams = [];
    sockets = [];
    loads = [];
    agent = AGENT;
    shownAgentId = signal(agentId);
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideRouter([
          {
            path: 'agents/:agentId',
            children: [
              { path: 'chat', component: AgentChatPage },
              { path: 'files', children: [] },
            ],
          },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspacesClient),
        provideHeyApiClient(workspaceDaemonClient),
        provideTestPlatformOrigins({ workspaces: ORIGIN }),
        // The agent, as the agent layout read it.
        {
          provide: OPEN_AGENT,
          useFactory: (): OpenAgentRead => ({
            agentId: shownAgentId,
            agent: signal(agent),
            reload: () => void loads.push(agentId),
          }),
        },
        // The transcript's harness events: none arrive here.
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
        {
          provide: EVENT_SOURCE,
          useValue: (url: string): EventSourceLike => {
            streams.push(url);
            return { onmessage: null, onerror: null, readyState: 1, close: () => undefined };
          },
        },
        {
          provide: WEB_SOCKET,
          useValue: (url: string) => {
            sockets.push(url);
            throw new Error('the Chat tab opens no socket');
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  const element = () => harness.routeNativeElement as HTMLElement;
  const text = () => element().textContent ?? '';
  const button = (label: string) =>
    [...element().querySelectorAll('button')].find((b) => b.textContent?.trim() === label);

  /** Opens the tab; with a slot, it reads the agent's transcript through the agent proxy. */
  async function open() {
    await harness.navigateByUrl(`/agents/${agentId}/chat`);
    await settle();
    harness.detectChanges();
  }

  /** Answers the draft's read with the recorded saved draft. */
  async function answerDraft() {
    http.expectOne(DRAFT).flush(workspacesGoldenMaster(DRAFTED, 'getAgentPromptDraft'));
    await settle();
    harness.detectChanges();
  }

  it('shows a running agent’s transcript, and the composer with the saved draft', async () => {
    await open();
    http.expectOne(LOG).flush(workspaceDaemonGoldenMaster(TURNS, 'getCommandLog'));
    await answerDraft();
    expect(streams).toEqual([`${ORIGIN}/workspaces/api/workspaces/1/events`]);
    expect(sockets).toEqual([]);
    expect(text()).toContain('its live screen is on the Terminal tab');
    expect(text()).toContain('Fixed: the user name is trimmed before the lookup.');
    const prompt = element().querySelectorAll('textarea')[1];
    expect(prompt.value).toBe('Check the rounding in the invoice totals.');
    expect(text()).toContain('Restored draft from');
    expect(button('Terminate')).toBeUndefined();
  });

  it('reads a running agent’s transcript again while it runs', async () => {
    // Only the poll's interval is faked: the reads' own awaits run as they do.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await open();
    http.expectOne(LOG).flush(workspaceDaemonGoldenMaster(TURNS, 'getCommandLog'));
    await answerDraft();
    vi.advanceTimersByTime(TRANSCRIPT_POLL_MS);
    await settle();
    http.expectOne(NEXT).flush(workspaceDaemonGoldenMaster(TURNS, 'getCommandLog'));
    await settle();
  });

  /** Lets the poll read once more and answers it; the page is drawn after it. */
  async function poll(url: string, answer: object | null, status = 200) {
    vi.advanceTimersByTime(TRANSCRIPT_POLL_MS);
    await settle();
    http.expectOne(url).flush(answer, { status, statusText: 'Answered' });
    await settle();
    harness.detectChanges();
  }

  /** Opens the tab with the recorded turns on it, only the poll's interval faked. */
  async function openWithTurns() {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await open();
    http.expectOne(LOG).flush(workspaceDaemonGoldenMaster(TURNS, 'getCommandLog'));
    await answerDraft();
  }

  const items = () => [...element().querySelector('app-conversation')!.children];
  const says = (sequence: number, line: object) => ({
    sequence,
    channel: 'TRANSCRIPT',
    content: JSON.stringify(line),
    timestamp: '2026-01-01T00:00:00Z',
  });
  const cursorUrl = (cursor: string) => `${LOG}&cursor=${cursor}`;

  it('fetches only what is new, and draws only that (qits-5544)', async () => {
    await openWithTurns();
    const before = items();
    const result = element().querySelectorAll('app-conversation details')[1] as HTMLDetailsElement;
    result.open = true;
    await poll(NEXT, {
      lines: [says(1099511627780, { type: 'user', text: 'Thanks' })],
      cursor: 'c2',
      reset: false,
    });
    expect(items().slice(0, -1)).toEqual(before);
    expect(items().at(-1)?.textContent).toContain('Thanks');
    expect(result.isConnected && result.open).toBe(true);
    // Nothing new: nothing in the page is touched.
    const touched: MutationRecord[] = [];
    const watch = new MutationObserver((records) => touched.push(...records));
    watch.observe(element().querySelector('app-conversation')!, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
    await poll(cursorUrl('c2'), { lines: [], cursor: 'c2', reset: false });
    expect(touched).toEqual([]);
    watch.disconnect();
    // A failed read keeps the lines and the cursor.
    await poll(cursorUrl('c2'), null, 503);
    expect(text()).toContain('Thanks');
    // An error line with a lower sequence stands where a full read has it.
    await poll(cursorUrl('c2'), {
      lines: [says(3, { type: 'result', is_error: true, result: 'It broke.' })],
      cursor: 'c3',
      reset: false,
    });
    expect(items()[0].textContent).toContain('It broke.');
    expect(result.isConnected && result.open).toBe(true);
    // A new session: its lines take the place of all.
    await poll(cursorUrl('c3'), {
      lines: [says(1, { type: 'user', text: 'A new start' })],
      cursor: 'd1',
      reset: true,
    });
    expect(items().map((item) => item.textContent?.trim())).toEqual(['YouA new start']);
  });

  it('replaces the lines with an old daemon’s, which knows no cursor', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await open();
    const { lines } = workspaceDaemonGoldenMaster(TURNS, 'getCommandLog');
    http.expectOne(LOG).flush({ lines });
    await answerDraft();
    const before = items();
    const more = [...lines, says(1099511627780, { type: 'user', text: 'Thanks' })];
    await poll(LOG, { lines: more });
    expect(items().slice(0, -1)).toEqual(before);
    expect(items()).toHaveLength(before.length + 1);
  });

  it('starts another agent’s transcript anew, and drops a late answer to the first', async () => {
    await openWithTurns();
    vi.advanceTimersByTime(TRANSCRIPT_POLL_MS);
    await settle();
    const late = http.expectOne(NEXT);
    shownAgentId.set(OTHER);
    harness.detectChanges();
    await settle();
    http
      .expectOne(`${ORIGIN}/workspaces/agent/${OTHER}/log?channel=TRANSCRIPT`)
      .flush({ lines: [says(1, { type: 'user', text: 'Other work' })], cursor: 'o1', reset: true });
    late.flush({
      lines: [says(1099511627780, { type: 'user', text: 'Too late' })],
      cursor: 'c2',
      reset: false,
    });
    await settle();
    harness.detectChanges();
    expect(items().map((item) => item.textContent?.trim())).toEqual(['YouOther work']);
    await poll(`${ORIGIN}/workspaces/agent/${OTHER}/log?channel=TRANSCRIPT&cursor=o1`, {
      lines: [],
      cursor: 'o1',
      reset: false,
    });
    expect(text()).not.toContain('Too late');
  });

  it('reads a stopped agent’s transcript once, and says how it starts again', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    // The recorded agent, as a stop leaves it.
    agent = { ...AGENT, runState: 'STOPPED' };
    await open();
    http.expectOne(LOG).flush(workspaceDaemonGoldenMaster(TURNS, 'getCommandLog'));
    await answerDraft();
    expect(text()).toContain('This agent was stopped.');
    vi.advanceTimersByTime(TRANSCRIPT_POLL_MS * 2);
    await settle();
    http.expectNone(LOG);
  });

  it('says a transcript it could not read, and reads it again on request', async () => {
    await open();
    http.expectOne(LOG).flush(null, { status: 409, statusText: 'Conflict' });
    await answerDraft();
    expect(text()).toContain('Could not read the agent’s transcript.');
    button('Try again')!.click();
    await settle();
    http.expectOne(LOG).flush(workspaceDaemonGoldenMaster(TURNS, 'getCommandLog'));
    await settle();
    harness.detectChanges();
    expect(text()).toContain('Fixed: the user name is trimmed before the lookup.');
  });

  it('offers a queued agent the composer alone', async () => {
    // The recorded agent, before it got a slot.
    agent = { ...AGENT, workspaceRowId: null, runState: 'QUEUED' };
    await open();
    await answerDraft();
    expect(streams).toEqual([]);
    expect(text()).toContain('This agent has no workspace yet.');
    expect(button('Refine into prompt')).toBeUndefined();
  });

  it('opens a picked reference’s lines in the Files tab', async () => {
    const picked = TestBed.inject(PickedContext);
    picked.use(agentId);
    // Lines 3-4 of the daemon's recorded source file, as the Files tab picks them.
    const file = workspaceDaemonGoldenMaster(
      'a workspace daemon with an agent whose worktree holds files',
      'readFile',
    );
    picked.add({ path: file.path, startLine: 3, endLine: 4, excerpt: 'class Login {' });
    await open();
    http.expectOne(LOG).flush(workspaceDaemonGoldenMaster(TURNS, 'getCommandLog'));
    await answerDraft();
    element().querySelector<HTMLButtonElement>(`[aria-label="Open ${file.path}:3-4"]`)!.click();
    await settle();
    expect(TestBed.inject(Router).url).toBe(
      `/agents/${agentId}/files?path=${encodeURIComponent(file.path)}&lines=3-4`,
    );
  });

  it('shows no speech control', async () => {
    await open();
    http.expectOne(LOG).flush(workspaceDaemonGoldenMaster(TURNS, 'getCommandLog'));
    await answerDraft();
    const labels = [...element().querySelectorAll('button')].map((b) => b.textContent?.trim());
    expect(labels).not.toContain('Record');
    expect(text()).not.toMatch(/dictat|microphone|transcrib/i);
  });

  it('reads nothing more once the tab is left', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await open();
    http.expectOne(LOG).flush(workspaceDaemonGoldenMaster(TURNS, 'getCommandLog'));
    await answerDraft();
    await harness.navigateByUrl(`/agents/${agentId}`);
    vi.advanceTimersByTime(TRANSCRIPT_POLL_MS * 2);
    await settle();
    http.expectNone(LOG);
    expect(loads).toEqual([]);
  });

  it.each([
    ['waiting', waiting, 'waits until you run qits agents adhoc restore fox'],
    ['stopped', stopped, 'waits until you start it again with qits agents adhoc restore fox'],
  ])(
    'tells a %s ad-hoc agent’s leader that a message waits (qits-4758)',
    async (_, extra, says) => {
      agent = { ...AGENT, ...adhocAgent(extra), agentId };
      await open();
      http.expectOne(LOG).flush(null, { status: 409, statusText: 'Conflict' });
      await answerDraft();
      expect(text()).toContain(says);
      expect(text()).toContain('Its transcript is on your machine');
      expect(element().querySelector('[role="alert"]')).toBeNull();
      expect(button('Refine into prompt')).toBeUndefined();
    },
  );

  it('loads archived sessions and transcripts for an ended agent with no composer or polling (qits-6025)', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    agent = { ...AGENT, state: 'REMOVED', runState: 'STOPPED', workspaceRowId: null };
    await open();
    http.expectNone(LOG);
    http.expectNone(DRAFT);
    expect(streams).toEqual([]);
    expect(element().querySelector('app-prompt-composer')).toBeNull();

    http.expectOne(`/workspaces/api/agents/${agentId}/sessions`).flush({
      sessions: [
        {
          sessionId: 'sess-1',
          startedAt: '2026-01-01T00:00:00Z',
          endedAt: '2026-01-01T00:10:00Z',
          messageCount: 2,
          subagents: [],
        },
        {
          sessionId: 'sess-2',
          startedAt: '2026-01-01T01:00:00Z',
          endedAt: '2026-01-01T01:15:00Z',
          messageCount: 3,
          subagents: [],
        },
      ],
    });
    await settle();
    harness.detectChanges();
    await settle();
    harness.detectChanges();

    // Defaults to the newest (last) session: sess-2.
    http.expectOne(`/workspaces/api/agents/${agentId}/sessions/sess-2/transcript?limit=500`).flush({
      lines: [
        JSON.stringify({
          type: 'assistant',
          timestamp: '2026-01-01T01:10:00Z',
          message: { content: 'Newest reply in session 2.' },
        }),
      ],
      older: 'cursor-1',
      size: 120,
    });
    await settle();
    harness.detectChanges();

    expect(text()).toContain('Newest reply in session 2.');
    const select = element().querySelector<HTMLSelectElement>('select[aria-label="Session"]');
    expect(select).not.toBeNull();
    expect(select!.value).toBe('sess-2');

    // Load older messages prepends the older chunk.
    button('Load older messages')!.click();
    await settle();
    harness.detectChanges();
    await settle();
    harness.detectChanges();
    http
      .expectOne(
        `/workspaces/api/agents/${agentId}/sessions/sess-2/transcript?limit=500&before=cursor-1`,
      )
      .flush({
        lines: [
          JSON.stringify({
            type: 'user',
            timestamp: '2026-01-01T01:01:00Z',
            message: { content: 'Earlier user question.' },
          }),
        ],
        older: null,
        size: 110,
      });
    await settle();
    harness.detectChanges();

    expect(text().indexOf('Earlier user question.')).toBeGreaterThan(-1);
    expect(text().indexOf('Earlier user question.')).toBeLessThan(
      text().indexOf('Newest reply in session 2.'),
    );
    expect(button('Load older messages')?.closest('div')?.classList.contains('hidden')).toBe(true);

    // Switching sessions loads the chosen session's transcript.
    select!.value = 'sess-1';
    select!.dispatchEvent(new Event('change'));
    await settle();
    harness.detectChanges();
    await settle();
    harness.detectChanges();
    http.expectOne(`/workspaces/api/agents/${agentId}/sessions/sess-1/transcript?limit=500`).flush({
      lines: [
        JSON.stringify({
          type: 'user',
          timestamp: '2026-01-01T00:01:00Z',
          message: { content: 'First session message.' },
        }),
      ],
      older: null,
      size: 90,
    });
    await settle();
    harness.detectChanges();
    expect(text()).toContain('First session message.');

    // No polling occurs for ended agents.
    vi.advanceTimersByTime(TRANSCRIPT_POLL_MS * 3);
    await settle();
    http.expectNone(LOG);
  });

  it('shows empty state when an ended agent has no archived sessions (qits-6025)', async () => {
    agent = { ...AGENT, state: 'OBSOLETE', runState: 'STOPPED' };
    await open();
    http.expectOne(`/workspaces/api/agents/${agentId}/sessions`).flush({ sessions: [] });
    await settle();
    harness.detectChanges();
    expect(text()).toContain('No archived transcript for this agent.');
    expect(element().querySelector('app-prompt-composer')).toBeNull();
  });
});
