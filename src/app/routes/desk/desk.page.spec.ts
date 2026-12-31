import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { DomainEvents } from '$core/events/domain-events';
import { NEVER } from 'rxjs';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient } from '../../api/projects/client/client.gen';
import { WEB_SOCKET } from '$core/platform/web-socket';
import { goldenMaster } from '../../../testing/golden-masters';
import { DESK_RUNS } from '../../../testing/desk-conversation';
import { DeskPage } from './desk.page';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** The empty note: always rendered, hidden by class while there are messages. */
const empty = (element: HTMLElement) =>
  Array.from(element.querySelectorAll('p')).find((p) =>
    p.textContent?.includes('No desk trigger messages yet'),
  );

/**
 * A local fixture shaped exactly like qits-projects-service's committed golden master
 * `golden-masters/a-project-whose-desk-received-a-trigger-message/listDeskTriggerMessages.json`
 * (provider state "a project whose desk received a trigger message", operation
 * `listDeskTriggerMessages`), which has not reached `@qits/projects-golden-masters` yet — see
 * `desk.operations.pact.spec.ts`. Flushed here instead of read from the package, as the pact
 * spec's file comment says to.
 */
const DELIVERED_MESSAGE = {
  id: '00000000-0000-4000-8000-000000000002',
  state: 'DELIVERED',
  openedAt: '2026-01-01T00:00:00Z',
  closedAt: '2026-01-01T00:00:00Z',
  acceptedAt: '2026-01-01T00:00:00Z',
  attempts: 1,
  lastStatus: 200,
  lastDetail: null,
  commandId: 'desk-command-1',
  queuePosition: null,
  message:
    'You are the delivery desk of project contract-00000001. Run `qits help guide` and follow your brief. Its guide-hash is 0000000000000000: re-read the guide only when that differs from the hash you last read. Then act on what happened below.',
  events: [
    {
      source: 'work-verified',
      itemRef: 'contract-00000001-1580',
      projectSlug: 'contract-00000001',
      label: 'Desk triggers read door',
      cause: 'tok-workspace-agent-contract',
      eventId: '00000000-0000-4000-8000-000000000004',
      occurredAt: '2026-01-01T00:00:00Z',
    },
    {
      source: 'approval-needed',
      itemRef: 'contract-service-rr-7',
      // Its id does not say the project.
      projectSlug: 'nodes',
      label: 'Release qits-1580; waits on manual-review: a person approves',
      cause: 'fold 5eed5eed',
      eventId: '00000000-0000-4000-8000-000000000006',
      occurredAt: '2026-01-01T00:00:00Z',
    },
    {
      source: 'desk-mentioned',
      itemRef: 'contract-00000001-1660',
      projectSlug: 'contract-00000001',
      label: "Desk triggers; from qits-1580's agent",
      cause: 'comment 00000000',
      commentId: '00000000-0000-4000-8000-000000000008',
      eventId: '00000000-0000-4000-8000-000000000009',
      occurredAt: '2026-01-01T00:00:00Z',
    },
  ],
};

/** An OWED window: closed, not yet taken, one failed attempt and why. */
const OWED_MESSAGE = {
  id: '00000000-0000-4000-8000-000000000007',
  state: 'OWED',
  openedAt: '2026-01-02T00:00:00Z',
  closedAt: '2026-01-02T00:15:00Z',
  acceptedAt: null,
  attempts: 2,
  lastStatus: 503,
  lastDetail: 'no connected daemon',
  commandId: null,
  queuePosition: null,
  message: 'You are the delivery desk of project contract-00000001.',
  events: [
    {
      source: 'work-verified',
      itemRef: 'contract-00000001-1581',
      projectSlug: 'contract-00000001',
      label: 'Another ticket',
      cause: null,
      eventId: '00000000-0000-4000-8000-000000000009',
      occurredAt: '2026-01-02T00:00:00Z',
    },
  ],
};

describe('DeskPage', () => {
  let http: HttpTestingController;
  /** The agent dialog's terminal sockets, by URL (qits-2495). */
  let sockets: string[];

  beforeEach(() => {
    sockets = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'desk', component: DeskPage }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        // The open issues follow the domain events: a stream that never delivers.
        { provide: DomainEvents, useValue: { on: () => NEVER } },
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
        // The agent dialog's terminal (qits-2495): a socket that never opens.
        {
          provide: WEB_SOCKET,
          useValue: (url: string) => {
            sockets.push(url);
            return {
              onopen: null,
              onmessage: null,
              onclose: null,
              onerror: null,
              readyState: 0,
              send: () => {},
              close: () => {},
            };
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** The page, with no open issue; the desk of `qits`' trigger messages asked for and returned unanswered. */
  async function render() {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/desk');
    harness.fixture.detectChanges();
    await settle();
    TestBed.tick();
    await settle();
    http.expectOne('/projects/api/projects/qits/front-desk/conversation').flush(DESK_RUNS);
    await settle();
    TestBed.tick();
    await settle();
    for (const req of http.match('/projects/api/agent-capabilities')) {
      req.flush({ harnesses: [] });
    }
    http.expectOne('/projects/api/work?archetype=ISSUE&status=OPEN').flush({ entities: [] });
    const request = http.expectOne('/projects/api/projects/qits/desk-triggers');
    const answered = async () => {
      await settle();
      harness.fixture.detectChanges();
    };
    return { element: harness.routeNativeElement as HTMLElement, request, answered };
  }

  it('opens the desk agent’s dialog from the header’s Agent action, with no page context', async () => {
    const { element, request, answered } = await render();
    request.flush({ messages: [] });
    await answered();
    const action = [
      ...element.querySelectorAll<HTMLButtonElement>('[data-page-actions] button'),
    ].find((button) => button.textContent?.trim() === 'Agent')!;
    action.click();
    // The dialog starts the agent after its first render (`afterNextRender`): an app tick.
    const run = async () => {
      for (let i = 0; i < 3; i++) {
        TestBed.tick();
        await answered();
      }
    };
    await run();
    const agents = 'a project whose named agent is running';
    // The recorded start is the ui-builder's: the desk's dialog sets it aside for the list.
    http
      .expectOne('/projects/api/projects/qits/agents/desk/start')
      .flush(goldenMaster(agents, 'startAgent'));
    await run();
    http
      .expectOne('/projects/api/projects/qits/agents')
      .flush(goldenMaster('a project whose agents qits-workspaces runs', 'listAgents'));
    await run();
    const dialog = element.querySelector('dialog');
    expect(dialog?.querySelector('h2')?.textContent).toBe('Front desk agent');
    expect(dialog?.querySelector('.agent-state')?.textContent?.trim()).toBe('Idle');
    expect(dialog?.querySelector('button.insert-context')).toBeNull();
    expect(dialog?.querySelector('textarea')).toBeNull();
    expect(sockets).toHaveLength(1);
    expect(sockets[0]).toMatch(/\/workspaces\/agent\/00000000-0000-4000-8000-000000000004\/tui$/);
  });

  it('lists a message, its badge, times, and each line’s source, linked item, label and cause', async () => {
    const { element, request, answered } = await render();
    request.flush({ messages: [DELIVERED_MESSAGE] });
    await answered();
    const rows = element.querySelectorAll('ui-spinner > ul > li');
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.querySelector('ui-chip')?.textContent?.trim()).toBe('delivered');
    expect(row.textContent).toContain('2026-01-01 00:00 UTC');
    const lines = row.querySelectorAll('ul li');
    expect(lines).toHaveLength(3);
    expect(lines[0].textContent).toContain('work-verified');
    expect(lines[0].textContent).toContain('Desk triggers read door');
    expect(lines[0].textContent).toContain('tok-workspace-agent-contract');
    const workTrigger = lines[0].querySelector<HTMLButtonElement>(
      'qits-work-ref button.qits-work-ref',
    )!;
    expect(workTrigger.textContent?.trim()).toBe('contract-00000001-1580');
    workTrigger.click();
    TestBed.tick();
    expect(lines[0].querySelector('qits-work-ref a.qits-work-ref-link')?.getAttribute('href')).toBe(
      '/work/detail/contract-00000001-1580',
    ); // no comment, no fragment
    const requestLink = lines[1].querySelector('a');
    expect(requestLink?.textContent?.trim()).toBe('contract-service-rr-7');
    expect(requestLink?.getAttribute('href')).toBe('/releases/requests/contract-service-rr-7');
    expect(lines[2].textContent).toContain('comment 00000000');
    const commentTrigger = lines[2].querySelector<HTMLButtonElement>(
      'qits-work-ref button.qits-work-ref',
    )!;
    commentTrigger.click();
    TestBed.tick();
    expect(lines[2].querySelector('qits-work-ref a.qits-work-ref-link')?.getAttribute('href')).toBe(
      `/work/detail/contract-00000001-1660#comment-00000000-0000-4000-8000-000000000008`,
    );
    // Accepted: no attempts/refusal line shown.
    const attemptsLine = Array.from(row.querySelectorAll('span')).find((span) =>
      span.textContent?.includes('attempt'),
    );
    expect(attemptsLine?.classList.contains('hidden')).toBe(true);
    // The exact message text, in a collapsible <details>/<pre>.
    const details = row.querySelector('details');
    expect(details?.classList.contains('hidden')).toBe(false);
    expect(details?.hasAttribute('open')).toBe(false);
    expect(details?.querySelector('pre')?.textContent).toBe(DELIVERED_MESSAGE.message);
    expect(empty(element)?.classList.contains('hidden')).toBe(true);
  });

  /** The page with one delivered message of `lines`; its rendered lines. */
  async function renderLines(...lines: { itemRef: string; projectSlug: string }[]) {
    const { element, request, answered } = await render();
    const events = lines.map((line, i) => ({
      source: 'wait',
      label: 'What was waited for: matched',
      cause: null,
      eventId: `line-${i}`,
      ...line,
    }));
    request.flush({ messages: [{ ...DELIVERED_MESSAGE, events }] });
    await answered();
    return [...element.querySelectorAll('ui-spinner > ul > li ul li')];
  }

  it.each([
    '01a2b4d1-d290-7a75-8161-67be6b3d2f01',
    'target qits-laptop',
    'agent 01a2b554',
    'error 01a2b554',
    'suggestion 01a2b554',
    'work item 01a2b4d1-d290-7a75-8161-67be6b3d2f01',
    'release request qfoo-rr-3',
    'branch main',
    'worker-2',
  ])('shows “%s” as text, not as a link', async (itemRef) => {
    const [line] = await renderLines({ itemRef, projectSlug: 'qits' });
    expect(line.textContent).toContain(itemRef);
    expect(line.querySelector('a')).toBeNull();
  });

  it('shows the source and the label only for a line without an item', async () => {
    const [line] = await renderLines({ itemRef: '', projectSlug: 'qits' });
    expect(line.querySelector('a')).toBeNull();
    const shown = [...line.children].filter((child) => !child.classList.contains('hidden'));
    expect(shown.map((child) => child.textContent?.trim())).toEqual([
      'wait',
      '(What was waited for: matched)',
    ]);
  });

  it('links a work item and a release request of another project into that project', async () => {
    const [item, releaseRequest] = await renderLines(
      { itemRef: 'qprgs-12', projectSlug: 'qprgs' },
      { itemRef: 'qprgs-rr-277', projectSlug: 'qprgs' },
    );
    item.querySelector<HTMLButtonElement>('qits-work-ref button.qits-work-ref')!.click();
    TestBed.tick();
    expect(item.querySelector('qits-work-ref a.qits-work-ref-link')?.getAttribute('href')).toBe(
      '/work/detail/qprgs-12',
    );
    expect(releaseRequest.querySelector('a')?.getAttribute('href')).toBe(
      '/releases/requests/qprgs-rr-277',
    );
  });

  it('shows attempts and the last refusal while a message is not yet accepted', async () => {
    const { element, request, answered } = await render();
    request.flush({ messages: [OWED_MESSAGE] });
    await answered();
    const row = element.querySelector('ui-spinner > ul > li')!;
    expect(row.querySelector('ui-chip')?.textContent?.trim()).toBe('owed');
    const attemptsLine = Array.from(row.querySelectorAll('span')).find((span) =>
      span.textContent?.includes('attempt'),
    );
    expect(attemptsLine?.classList.contains('hidden')).toBe(false);
    expect(attemptsLine?.textContent).toContain('2 attempts');
    expect(attemptsLine?.textContent).toContain('503');
    expect(attemptsLine?.textContent).toContain('no connected daemon');
    // No cause on this line: hidden rather than shown empty.
    const line = row.querySelector('ul li')!;
    const cause = Array.from(line.querySelectorAll('span')).find(
      (span) => span.textContent === OWED_MESSAGE.events[0].cause,
    );
    expect(cause).toBeUndefined();
  });

  it('says there are no desk trigger messages yet', async () => {
    const { element, request, answered } = await render();
    request.flush({ messages: [] });
    await answered();
    expect(element.querySelectorAll('ui-spinner > ul > li')).toHaveLength(0);
    expect(empty(element)?.classList.contains('hidden')).toBe(false);
  });

  it('says the list could not be read, and reads it again on Retry', async () => {
    const { element, request, answered } = await render();
    request.flush(null, { status: 500, statusText: 'Server Error' });
    await answered();
    const failure = element.querySelector(
      'ui-load-failure:not(app-open-issues *, app-desk-conversation *)',
    )!;
    expect(failure.classList.contains('hidden')).toBe(false);
    expect(failure.textContent).toContain('could not be read');
    expect(
      element
        .querySelector('ui-spinner:not(app-desk-conversation *)')
        ?.classList.contains('hidden'),
    ).toBe(true);
    failure.querySelector('button')!.click();
    await settle();
    const again = http.expectOne('/projects/api/projects/qits/desk-triggers');
    again.flush({ messages: [DELIVERED_MESSAGE] });
    await answered();
    expect(failure.classList.contains('hidden')).toBe(true);
    expect(element.querySelectorAll('ui-spinner > ul > li')).toHaveLength(1);
  });
});
