import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { commands, page, userEvent } from 'vitest/browser';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { DomainEvents, EVENT_SOURCE } from '$core/events/domain-events';
import { WEB_SOCKET, WEB_SOCKET_OPEN, type WebSocketLike } from '$core/platform/web-socket';
import type { OpenedContextFields } from '$core/ui-builder/opened-context';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { AgentDialog } from './agent-dialog';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const STATE = 'a project whose agents qits-workspaces runs';

/** What the UI builder shows, as the page hands it: a DATA freeze, nothing selected. */
const CONTEXT: OpenedContextFields = {
  repository: 'qits-landing-app',
  route: 'projects/:slug/repositories',
  manifestVersion: '2026.1114.15822',
  freeze: { file: 'loaded.html', kind: 'DATA', viewport: 'DESKTOP', colorScheme: 'LIGHT' },
  asked: { viewport: 'DESKTOP', colorScheme: 'LIGHT', network: null },
  selection: null,
};

/** A socket the spec drives by hand. */
class FakeSocket implements WebSocketLike {
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readyState = 0;
  readonly sent: string[] = [];
  constructor(readonly url: string) {}
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = WEB_SOCKET_OPEN;
    this.onopen?.(new Event('open'));
  }
  deliver(text: string) {
    this.onmessage?.(new MessageEvent('message', { data: text }));
  }
}

/** The event stream the app opens, fed by hand. */
interface FakeStream {
  onmessage: ((message: { data: string }) => void) | null;
  onerror: (() => void) | null;
  readyState: number;
  close(): void;
}

/**
 * Screenshots of the agent dialog (qits-2157, qits-2499, qits-2495) on qits-projects' "a project
 * whose agents qits-workspaces runs": the `ui-builder` agent IDLE on its command, its start answering
 * its entry of that list. The terminal's socket is a fake (`WEB_SOCKET`) that opens when told and
 * delivers a few lines of the Claude TUI, raw terminal text no golden master records; the event
 * stream (`EVENT_SOURCE`, the transport seam) is fed a `NamedAgentStateChanged` by hand.
 *
 * - `agent-idle`: the agent Idle, its terminal attached and showing its output.
 * - `agent-starting`: the agent relaunching, as the event says it (STARTING, no command yet): the
 *   terminal detaches and its place says the agent is starting. The list read again after the
 *   event is left unanswered, so the dialog shows what the event said.
 * - `agent-desk`: the desk's dialog (no Insert page context), its terminal attached.
 * - `agent-context-loading`: the terminal attached, but `contextLoading` true (qits-2545): Insert
 *   page context disabled and its hint says the page is still loading.
 */
describe('AgentDialog (screenshots)', () => {
  let http: HttpTestingController;
  let sockets: FakeSocket[];
  let streams: FakeStream[];

  beforeEach(async () => {
    sockets = [];
    streams = [];
    // Chromium rings the button a dialog focuses on opening after a key, not after a click, and an
    // earlier spec file in this page may have left either. A key press makes it the ring always.
    await userEvent.keyboard('{Shift}');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideTestPlatformOrigins({ workspaces: 'https://workspaces.test' }),
        {
          provide: EVENT_SOURCE,
          useValue: () => {
            const stream: FakeStream = {
              onmessage: null,
              onerror: null,
              readyState: 1,
              close: () => {},
            };
            streams.push(stream);
            return stream;
          },
        },
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
        {
          provide: WEB_SOCKET,
          useValue: (url: string) => {
            const socket = new FakeSocket(url);
            sockets.push(socket);
            return socket;
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    // The list read again after an event (`agent-starting`): left open on purpose.
    http.match((req) => req.url.endsWith('/agents'));
    http.verify();
  });

  /** The dialog open on the recorded project, started, its agents answered. */
  async function shown(agent = 'ui-builder', contextLoading = false) {
    const agents: { agents: { name: string }[] } = await goldenMaster(STATE, 'listAgents');
    const started = agents.agents.find((entry) => entry.name === agent)!;
    const fixture = TestBed.createComponent(AgentDialog);
    const projectId = 'contract-00000001';
    fixture.componentRef.setInput('projectId', projectId);
    fixture.componentRef.setInput('agent', agent);
    fixture.componentRef.setInput(
      'title',
      agent === 'desk' ? 'Front desk agent' : 'UI builder agent',
    );
    fixture.componentRef.setInput('context', agent === 'desk' ? null : CONTEXT);
    fixture.componentRef.setInput('contextLoading', contextLoading);
    fixture.detectChanges();
    for (let i = 0; i < 3; i++) {
      await settle();
      TestBed.tick();
    }
    // The recorded start is the ui-builder's: the desk's dialog sets it aside and waits for the list.
    http.expectOne(`/projects/api/projects/${projectId}/agents/${agent}/start`).flush(started);
    for (let i = 0; i < 3; i++) {
      await settle();
      TestBed.tick();
    }
    http.expectOne(`/projects/api/projects/${projectId}/agents`).flush(agents);
    for (let i = 0; i < 3; i++) {
      await settle();
      TestBed.tick();
    }
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const dialog = page.elementLocator(element.querySelector('dialog')!);
    const run = async () => {
      for (let i = 0; i < 3; i++) {
        await settle();
        TestBed.tick();
      }
      fixture.detectChanges();
    };
    return { fixture, element, dialog, projectId, run };
  }

  /** The socket open, with a few lines of the Claude TUI on it. */
  async function attach(run: () => Promise<void>, agent = 'ui-builder') {
    const { agents } = await goldenMaster(STATE, 'listAgents');
    const { agentId } = agents.find((entry: { name: string }) => entry.name === agent);
    expect(sockets.map((socket) => socket.url)).toEqual([
      `wss://workspaces.test/workspaces/agent/${agentId}/tui`,
    ]);
    sockets[0].open();
    sockets[0].deliver(
      '\x1b[1m> \x1b[0mPitch a calmer header.\r\n\r\n' +
        '● Pitched one snapshot: the header without its banner.\r\n\r\n' +
        '\x1b[2m? for shortcuts\x1b[0m\r\n',
    );
    await run();
  }

  it('shows the agent idle, its terminal attached with its output', async () => {
    const { dialog, run } = await shown();
    await attach(run);
    await expect.element(dialog.getByText('Idle', { exact: true })).toBeVisible();
    await expect.element(dialog.getByRole('status').first()).toHaveTextContent('Attached');
    await expect
      .element(dialog.getByRole('group', { name: 'UI builder agent terminal' }))
      .toMatchTextContent(/Pitched one snapshot/);
    await expect.element(dialog.getByRole('button', { name: 'Insert page context' })).toBeEnabled();
    await commands.parkPointer();
    await expect.element(dialog).toMatchScreenshot('agent-idle', { kind: 'DATA' });
  });

  it('disables Insert page context while the page’s own context is still loading (qits-2545)', async () => {
    const { dialog, run } = await shown('ui-builder', true);
    await attach(run);
    await expect.element(dialog.getByText('Idle', { exact: true })).toBeVisible();
    await expect
      .element(dialog.getByRole('button', { name: 'Insert page context' }))
      .toBeDisabled();
    await expect
      .element(dialog.getByText('The page is still loading what it shows.'))
      .toBeVisible();
    await commands.parkPointer();
    await expect.element(dialog).toMatchScreenshot('agent-context-loading', { kind: 'DATA' });
  });

  it('shows the agent starting, without a terminal, as its state event says', async () => {
    const { dialog, run } = await shown();
    await attach(run);
    // The stream opens after `DomainEvents`' reopen debounce.
    await new Promise((resolve) => setTimeout(resolve, 250));
    streams.at(-1)!.onmessage?.({
      data: JSON.stringify({
        name: 'NamedAgentStateChanged',
        payload: JSON.stringify({
          projectId: 'qits',
          agentName: 'ui-builder',
          state: 'STARTING',
          commandId: null,
        }),
      }),
    });
    await run();
    await expect.element(dialog.getByText('Starting', { exact: true })).toBeVisible();
    await expect
      .element(dialog.getByText('The agent is starting: its terminal shows here once it is up.'))
      .toBeVisible();
    expect(sockets[0].readyState).toBe(3);
    await commands.parkPointer();
    await expect.element(dialog).toMatchScreenshot('agent-starting', { kind: 'DATA' });
  });

  it('shows the desk’s dialog, its terminal attached, with no page context to insert', async () => {
    const { dialog, run } = await shown('desk');
    await attach(run, 'desk');
    await expect.element(dialog.getByText('Front desk agent', { exact: true })).toBeVisible();
    await expect.element(dialog.getByRole('status').first()).toHaveTextContent('Attached');
    expect(dialog.getByRole('button', { name: 'Insert page context' }).query()).toBeNull();
    await commands.parkPointer();
    await expect.element(dialog).toMatchScreenshot('agent-desk', { kind: 'DATA' });
  });

  it('forwards Escape inside the focused terminal without closing the dialog, while Escape outside closes it (qits-6045)', async () => {
    const { fixture, element, run } = await shown();
    await attach(run);
    await expect
      .poll(() => element.querySelector<HTMLTextAreaElement>('textarea.xterm-helper-textarea'))
      .not.toBeNull();
    let closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);

    const textarea = element.querySelector<HTMLTextAreaElement>('textarea.xterm-helper-textarea')!;
    textarea.focus();
    const esc = new KeyboardEvent('keydown', {
      key: 'Escape',
      keyCode: 27,
      which: 27,
      bubbles: true,
      cancelable: true,
    });
    textarea.dispatchEvent(esc);
    await run();
    expect(esc.defaultPrevented).toBe(true);
    expect(closed).toBe(0);
    expect(sockets[0].sent).toContain(JSON.stringify({ type: 'data', data: '\x1b' }));

    // Focus moved outside the terminal: Escape closes the dialog.
    element.querySelector<HTMLButtonElement>('button.close')!.focus();
    element
      .querySelector('dialog')!
      .dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
    await run();
    expect(closed).toBe(1);
  });
});
