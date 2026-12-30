import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { DomainEvents } from '$core/events/domain-events';
import { DESK_CHANGE_POLL_MS, DESK_READ_ONLY } from '$core/desk/desk-conversation';
import { NEVER } from 'rxjs';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import type { FrontDeskConversation } from '../../../api/projects';
import {
  beforeHarnesses,
  DESK_DEAD,
  DESK_RUNS,
  DESK_SIGNED_OUT,
  deskWaits,
} from '../../../../testing/desk-conversation';
import { FakeLiveStreams } from '../../../../testing/live-release';
import { DeskConversation } from './desk-conversation';

const CONVERSATION = '/projects/api/projects/qits/front-desk/conversation';
const HARNESS = '/projects/api/projects/qits/front-desk/harness';
const CAPABILITIES = '/projects/api/agent-capabilities';
const CAPABILITY_ANSWER = {
  harnesses: [
    {
      harness: 'CLAUDE',
      displayName: 'Claude Code',
      imageVersion: '1',
      harnessVersion: '1',
      models: ['sonnet', 'opus'],
      modelsEnumerated: false,
      effortSupported: true,
      effortLevels: ['low', 'medium', 'high'],
      shipped: false,
      probeFailed: false,
      probeDetail: null,
      reportedAt: '2026-12-30T00:00:00Z',
    },
    {
      harness: 'AGY',
      displayName: 'Antigravity',
      imageVersion: '1',
      harnessVersion: '1',
      models: ['gemini-4-neon', 'gemini-4-carbon'],
      modelsEnumerated: true,
      effortSupported: true,
      effortLevels: ['low', 'medium', 'high'],
      shipped: false,
      probeFailed: false,
      probeDetail: null,
      reportedAt: '2026-12-30T00:00:00Z',
    },
  ],
};

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('DeskConversation', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<DeskConversation>;
  let streams: FakeLiveStreams;
  /** The polls that run now, called by hand in place of waiting. */
  let polls: Map<unknown, () => void>;
  let visibility: DocumentVisibilityState;

  beforeEach(() => {
    polls = new Map();
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    const start = globalThis.setInterval;
    const stop = globalThis.clearInterval;
    vi.spyOn(globalThis, 'setInterval').mockImplementation(((run: () => void, every: number) => {
      if (every !== DESK_CHANGE_POLL_MS) return start(run, every);
      const timer = start(() => undefined, 1 << 30);
      polls.set(timer, run);
      return timer;
    }) as typeof setInterval);
    vi.spyOn(globalThis, 'clearInterval').mockImplementation(((timer: never) => {
      polls.delete(timer);
      stop(timer);
    }) as typeof clearInterval);
    streams = new FakeLiveStreams();
    streams.exist = false;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        { provide: DomainEvents, useValue: { on: () => NEVER } },
        streams.provider,
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    fixture.destroy();
    vi.restoreAllMocks();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const textOf = (node: Element | null | undefined) =>
    node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const draw = async () => {
    for (let turn = 0; turn < 3; turn++) {
      TestBed.tick();
      await settle();
      fixture.detectChanges();
    }
  };
  const shown = (selector: string) => {
    const found = [...element().querySelectorAll(selector)].find(
      (each) => !each.closest('.hidden'),
    );
    return found && textOf(found);
  };
  const buttons = () =>
    [...element().querySelectorAll('button')].filter((each) => !each.closest('.hidden'));
  const labels = () => buttons().map(textOf);
  const press = async (label: string) => {
    const found = buttons().find((each) => textOf(each) === label);
    if (!found) throw new Error(`no button "${label}" in ${labels().join(', ')}`);
    found.click();
    await draw();
  };
  const radios = () =>
    [...element().querySelectorAll<HTMLInputElement>('input[type=radio]')].map(
      ({ value, checked }) => `${value}${checked ? ' on' : ''}`,
    );
  const choose = async (harness: string) => {
    element().querySelector<HTMLInputElement>(`input[value=${harness}]`)!.click();
    await draw();
  };
  const reading = () => http.expectOne({ method: 'GET', url: CONVERSATION });
  const flushCapabilities = async () => {
    for (const req of http.match({ method: 'GET', url: CAPABILITIES })) {
      req.flush(CAPABILITY_ANSWER);
    }
    await draw();
  };
  const answer = async (request: TestRequest, body: object) => {
    request.flush(body);
    await draw();
    await flushCapabilities();
  };
  const refuse = async (request: TestRequest, status: number, body: object | null = null) => {
    request.flush(body, { status, statusText: 'Refused' });
    await draw();
  };
  const start = async () => {
    fixture = TestBed.createComponent(DeskConversation);
    await draw();
  };
  const open = async (desk: object = DESK_RUNS) => {
    await start();
    await answer(reading(), desk);
  };
  const poll = async () => {
    polls.forEach((run) => run());
    await draw();
  };
  const show = async (state: DocumentVisibilityState) => {
    visibility = state;
    document.dispatchEvent(new Event('visibilitychange'));
    await draw();
  };

  // Criterion 1.
  it('shows the harness, the conversation, since when it runs, and its state', async () => {
    await open();
    expect(shown('[data-harness]')).toBe('Claude Code');
    expect(shown('[data-state]')).toBe('Idle');
    expect(shown('[data-conversation]')).toBe(
      'Conversation desk-session-1, since 2026-12-29 04:00 UTC.',
    );
    expect(shown('[data-start-refusal]')).toBeUndefined();
    expect(shown('[data-request]')).toBeUndefined();
    expect(labels()).toEqual(['New desk', 'New desk now']);
    // What the second one cuts off is said before it is pressed.
    expect(shown('[data-buttons-hint]')).toBe(
      '“New desk” waits until nothing is interrupted. “New desk now” cuts off everything: the running turn, subagents and background commands, and a half-typed prompt of a person.',
    );
    expect(shown('[data-way-back]')).toBeUndefined();
  });

  it('names the way back only for a desk on Antigravity that does not get going', async () => {
    await open({ ...DESK_DEAD, harness: 'CLAUDE' });
    expect(shown('[data-start-refusal]')).toBeDefined();
    expect(shown('[data-way-back]')).toBeUndefined();
  });

  it.each([
    ['STOPPED', 'Stopped'],
    ['STARTING', 'Starting'],
    ['BUSY', 'Working'],
    ['FAILED', 'Failed'],
  ] as const)('says the state %s in a word', async (state, word) => {
    await open({ ...DESK_RUNS, state });
    expect(shown('[data-state]')).toBe(word);
  });

  it('says that the state is not known, and still offers everything', async () => {
    await open({ ...DESK_RUNS, state: null, harness: null, nextHarness: null });
    expect(shown('[data-harness]')).toBeUndefined();
    expect(shown('[data-state]')).toBeUndefined();
    expect(shown('[data-state-unknown]')).toContain('is not known');
    expect(labels()).toEqual(['New desk', 'New desk now']);
    expect(radios()).toEqual(['CLAUDE', 'AGY']);
  });

  // Criteria 2 and 3.
  it('sends a choice at once, ends nothing, and says from when on it holds', async () => {
    await open();
    expect(radios()).toEqual(['CLAUDE on', 'AGY']);
    expect(shown('[data-not-chosen]')).toContain('Nobody has chosen one');
    expect(shown('[data-choice]')).toContain(
      'Choosing changes nothing now. The choice holds from the next new desk on, also for the one that starts by itself every day, next from 2026-12-30 04:00 UTC on.',
    );
    await choose('AGY');
    const sent = http.expectOne({ method: 'PUT', url: HARNESS });
    expect(sent.request.body).toEqual({ harness: 'AGY' });
    // Nothing else can be sent until it is known which harness a new desk would run.
    expect(buttons().every(({ disabled }) => disabled)).toBe(true);
    await answer(sent, { ...DESK_RUNS, nextHarness: 'AGY', nextHarnessChosen: true });
    expect(radios()).toEqual(['CLAUDE', 'AGY on']);
    expect(shown('[data-harness]')).toBe('Claude Code');
    expect(shown('[data-not-chosen]')).toBeUndefined();
    expect(buttons().some(({ disabled }) => disabled)).toBe(false);
  });

  it('says beside a harness that it is not signed in, and that no new desk can begin', async () => {
    await open(DESK_SIGNED_OUT);
    const options = [
      ...element().querySelectorAll('[data-harnesses] label:has(input[type=radio])'),
    ].map(textOf);
    expect(options).toEqual(['Claude Code', 'Antigravity – not signed in']);
    expect(shown('[data-next-refusal]')).toBe(
      'No new desk can begin now, also not by itself: Antigravity is not signed in. Choose the other one, or sign it in.',
    );
  });

  it('says beside a harness when its quota is used up, and still lets it be chosen', async () => {
    const [claude, agy] = DESK_RUNS.harnesses;
    const futureReset = '2099-01-03T20:00:00Z';
    const withQuota: FrontDeskConversation = {
      ...DESK_DEAD,
      harnesses: [{ ...claude, quotaUsedUp: { window: 'WEEKLY', resetsAt: futureReset } }, agy],
    };
    await open(withQuota);
    const options = [
      ...element().querySelectorAll('[data-harnesses] label:has(input[type=radio])'),
    ].map(textOf);
    expect(options).toEqual([
      'Claude Code – quota used up (weekly limit), resets 2099-01-03 20:00 UTC',
      'Antigravity',
    ]);
    expect(shown('[data-quota-used-up]')).toBe(
      '– quota used up (weekly limit), resets 2099-01-03 20:00 UTC',
    );
    const claudeRadio = element().querySelector<HTMLInputElement>('input[value=CLAUDE]')!;
    expect(claudeRadio.disabled).toBe(false);
    await choose('CLAUDE');
    const sent = http.expectOne({ method: 'PUT', url: HARNESS });
    expect(sent.request.body).toEqual({ harness: 'CLAUDE' });
    await answer(sent, { ...withQuota, nextHarness: 'CLAUDE' });
    expect(radios()).toEqual(['CLAUDE on', 'AGY']);
  });

  it('degrades cleanly when quotaUsedUp is absent on harness options', async () => {
    const olderHarnesses = DESK_RUNS.harnesses.map(({ quotaUsedUp: _q, ...rest }) => rest);
    await open({ ...DESK_RUNS, harnesses: olderHarnesses });
    const options = [
      ...element().querySelectorAll('[data-harnesses] label:has(input[type=radio])'),
    ].map(textOf);
    expect(options).toEqual(['Claude Code', 'Antigravity']);
    expect(shown('[data-quota-used-up]')).toBeUndefined();
  });

  // Criterion 9.
  it('goes back to the set harness when the chosen one is refused, with the reason', async () => {
    await open();
    await choose('AGY');
    await refuse(http.expectOne({ method: 'PUT', url: HARNESS }), 409, {
      error: 'NO_HARNESS_USABLE',
      message: "Antigravity is not signed in, so the desk's next conversation cannot run on it.",
    });
    await answer(reading(), DESK_RUNS);
    expect(radios()).toEqual(['CLAUDE on', 'AGY']);
    expect(shown('[data-refused]')).toBe(
      "The harness was not changed. Antigravity is not signed in, so the desk's next conversation cannot run on it.",
    );
  });

  // Criterion 6.
  it('asks for a new desk, says what it waits for, and takes it back', async () => {
    await open();
    await press('New desk');
    const asked = http.expectOne({ method: 'POST', url: CONVERSATION });
    expect(asked.request.body).toBeNull();
    await answer(asked, deskWaits());
    expect(shown('[data-request-kind]')).toBe(
      'A new desk starts as soon as nothing is interrupted.',
    );
    expect(shown('[data-waits-for]')).toBe(
      'It waits for this: the desk works: its turn must end first.',
    );
    expect(shown('[data-asked]')).toBe('Asked for by kim.lee, 2026-12-29 10:15 UTC.');
    expect(labels()).toEqual(['Keep this desk', 'New desk now']);
    expect(shown('[data-buttons-hint]')).toMatch(/^“New desk now” cuts off everything/);
    expect(document.activeElement?.hasAttribute('data-request')).toBe(true);
    await press('Keep this desk');
    await answer(http.expectOne({ method: 'DELETE', url: CONVERSATION }), DESK_RUNS);
    expect(shown('[data-request]')).toBeUndefined();
    expect(shown('[data-said]')).toBe('This desk stays.');
    expect(labels()).toEqual(['New desk', 'New desk now']);
  });

  it('does not offer to keep a desk whose conversation has ended', async () => {
    await open(deskWaits({ ended: true, waitsFor: null, forced: true }, { state: 'STARTING' }));
    expect(shown('[data-request-kind]')).toBe(
      'The old conversation has ended, and the new desk begins.',
    );
    expect(shown('[data-waits-for]')).toBeUndefined();
    expect(shown('[data-conversation]')).toBe('The new conversation has no name yet.');
    expect(labels()).toEqual(['New desk now']);
  });

  // Criterion 7.
  it('asks before a new desk now, and names what is lost and what stays', async () => {
    await open(deskWaits());
    await press('New desk now');
    http.expectNone({ method: 'POST', url: CONVERSATION });
    expect([...element().querySelectorAll('[data-lost] li')].map(textOf)).toEqual([
      'the turn that runs now, with all it has not written down,',
      'its subagents and its commands in the background,',
      'a half-typed prompt and an open dialog.',
    ]);
    expect(shown('[data-stays]')).toContain('Its waits, its notes and everything that is open');
    expect(shown('[data-next-runs]')).toBe(
      'The new desk runs Claude Code and begins with an empty conversation. That cannot be taken back.',
    );
    await press('Cancel');
    expect(shown('[data-asking]')).toBeUndefined();
    await press('New desk now');
    await press('End it and start a new one');
    const forced = http.expectOne({ method: 'POST', url: CONVERSATION });
    expect(forced.request.body).toEqual({ force: true });
    await answer(
      forced,
      deskWaits({ forced: true, waitsForText: 'the daemon cannot be reached', waitsFor: 'X' }),
    );
    expect(shown('[data-asking]')).toBeUndefined();
    expect(shown('[data-request-kind]')).toBe('A new desk starts at once, whatever this one does.');
  });

  // Criterion 21: with a desk that never began.
  it('leads back from a dead desk: Claude Code, then a new desk now', async () => {
    await open(DESK_DEAD);
    expect(shown('[data-state]')).toBe('Failed');
    expect(shown('[data-start-refusal]')).toBe(
      'It does not start: Antigravity has begun no turn within 3 minutes.',
    );
    expect(shown('[data-conversation]')).toBe('It has no conversation yet.');
    expect(shown('[data-way-back]')).toBe(
      'The way back: choose Claude Code, then press “New desk now”.',
    );
    // A change that waits needs a conversation: qits-projects refuses it without.
    expect(labels()).toEqual(['New desk now']);
    await choose('CLAUDE');
    const back: FrontDeskConversation = { ...DESK_DEAD, nextHarness: 'CLAUDE' };
    await answer(http.expectOne({ method: 'PUT', url: HARNESS }), back);
    await press('New desk now');
    expect(shown('[data-next-runs]')).toContain('The new desk runs Claude Code');
    await press('End it and start a new one');
    await answer(
      http.expectOne({ method: 'POST', url: CONVERSATION }),
      deskWaits({ forced: true, ended: true, waitsFor: null }, { ...back, state: 'STARTING' }),
    );
    expect(labels()).toEqual(['New desk now']);
  });

  it('takes the question back when a new desk came meanwhile', async () => {
    await open(deskWaits());
    await press('New desk now');
    await poll();
    await answer(reading(), { ...DESK_RUNS, sessionId: 'desk-session-2' });
    expect(shown('[data-asking]')).toBeUndefined();
    expect(shown('[data-said]')).toBe('The desk has changed meanwhile, so nothing was sent.');
  });

  it.each([
    ['New desk', 'No new desk was asked for.', []],
    ['New desk now', 'No new desk was started.', ['End it and start a new one']],
  ])('says why %s was refused', async (label, what, then) => {
    await open();
    await press(label);
    for (const next of then) await press(next);
    await refuse(http.expectOne({ method: 'POST', url: CONVERSATION }), 409, {
      message: 'qits-workspaces is too old for this',
    });
    await answer(reading(), DESK_RUNS);
    expect(shown('[data-refused]')).toBe(`${what} qits-workspaces is too old for this.`);
  });

  it('says that nobody knows whether it was done when no answer comes, and reads again', async () => {
    await open();
    await press('New desk');
    await refuse(http.expectOne({ method: 'POST', url: CONVERSATION }), 502);
    await answer(reading(), deskWaits());
    expect(shown('[data-refused]')).toContain('it is not known whether that was done');
    expect(shown('[data-request]')).toBeDefined();
  });

  // Criterion 8, as the page shows it.
  it.each([
    ['choosing', async () => choose('AGY'), 'PUT', HARNESS],
    ['asking', async () => press('New desk'), 'POST', CONVERSATION],
  ])(
    'shows the state and no buttons without the right to write (%s)',
    async (_, act, method, url) => {
      await open();
      await act();
      await refuse(http.expectOne({ method, url }), 403, { message: 'no' });
      await answer(reading(), DESK_RUNS);
      expect(shown('[data-read-only]')).toBe(DESK_READ_ONLY);
      expect(shown('[data-harness]')).toBe('Claude Code');
      expect(labels()).toEqual([]);
      expect(radios()).toEqual(['CLAUDE on', 'AGY']);
      expect(element().querySelector('fieldset')?.disabled).toBe(true);
      expect(shown('[data-refused]')).toBeUndefined();
    },
  );

  it('reads again every few seconds while a change waits, and only then', async () => {
    await open();
    expect(polls.size).toBe(0);
    await press('New desk');
    await answer(http.expectOne({ method: 'POST', url: CONVERSATION }), deskWaits());
    expect(polls.size).toBe(1);
    await poll();
    // A slow answer is waited for.
    await poll();
    await answer(reading(), deskWaits({ waitsForText: 'a dialog is open' }));
    expect(shown('[data-waits-for]')).toBe('It waits for this: a dialog is open.');
    await poll();
    await answer(reading(), { ...DESK_RUNS, sessionId: 'desk-session-2' });
    expect(shown('[data-conversation]')).toContain('desk-session-2');
    expect(polls.size).toBe(0);
  });

  it('does not poll in a hidden page, and reads once when it is shown again', async () => {
    await open(deskWaits());
    await show('hidden');
    expect(polls.size).toBe(0);
    await show('visible');
    expect(polls.size).toBe(1);
    await answer(reading(), deskWaits());
  });

  it('follows the live stream of the desk for its state', async () => {
    streams.exist = true;
    await start();
    // The read waits for the stream, so that it misses no change.
    http.expectNone(CONVERSATION);
    const [stream] = streams.open('agent=desk');
    stream.tell({ kind: 'ready' });
    await draw();
    await answer(reading(), DESK_RUNS);
    stream.tell({ kind: 'agent', row: { agentName: 'desk', state: 'BUSY' } });
    await draw();
    await answer(reading(), { ...DESK_RUNS, state: 'BUSY' });
    expect(shown('[data-state]')).toBe('Working');
    expect(polls.size).toBe(0);
  });

  it('says that the desk could not be read, and keeps an older answer', async () => {
    await start();
    await refuse(reading(), 503, { message: 'the database is away.' });
    expect(shown('ui-load-failure')).toContain('The desk could not be read: the database is away.');
    await press('Retry');
    await answer(reading(), deskWaits());
    expect(shown('ui-load-failure')).toBeUndefined();
    await poll();
    await refuse(reading(), 500);
    expect(shown('ui-load-failure')).toContain('What you see is from before.');
    expect(labels()).toContain('New desk now');
  });

  it('works with a service from before the harnesses, without what that does not know', async () => {
    await open(beforeHarnesses(DESK_RUNS));
    expect(shown('[data-conversation]')).toContain('desk-session-1');
    expect(shown('[data-state-unknown]')).toBeUndefined();
    expect(shown('[data-harnesses]')).toBeUndefined();
    expect(shown('[data-older]')).toContain('come with its next version');
    // It would take `force` for a change that waits.
    expect(labels()).toEqual(['New desk']);
    await press('New desk');
    await answer(
      http.expectOne({ method: 'POST', url: CONVERSATION }),
      beforeHarnesses(deskWaits()),
    );
    expect(shown('[data-waits-for]')).toContain('its turn must end first');
    expect(labels()).toEqual(['Keep this desk']);
  });

  it('shows active model/effort and saves per-harness overrides with keepHarness', async () => {
    await open({
      ...DESK_RUNS,
      harness: 'AGY',
      model: 'gemini-4-neon',
      effort: 'medium',
      nextHarness: 'AGY',
      nextModel: 'gemini-4-neon',
      nextEffort: 'medium',
      nextHarnessChosen: true,
      harnesses: [
        { ...DESK_RUNS.harnesses[0], model: null, effort: 'medium' },
        { ...DESK_RUNS.harnesses[1], model: 'gemini-4-neon', effort: 'medium' },
      ],
    });
    expect(shown('[data-running-config]')).toBe('(gemini-4-neon, medium)');

    // Edit Claude Code effort to high and save with keepHarness: true
    const claudeEffort = element().querySelector<HTMLSelectElement>(
      'select[name="desk-effort-CLAUDE"]',
    )!;
    claudeEffort.value = 'high';
    claudeEffort.dispatchEvent(new Event('change'));
    await draw();

    const saveBtn = element().querySelector<HTMLButtonElement>('[data-save-harness="CLAUDE"]')!;
    expect(saveBtn).toBeTruthy();
    saveBtn.click();
    await draw();

    const sent = http.expectOne({ method: 'PUT', url: HARNESS });
    expect(sent.request.body).toEqual({
      harness: 'CLAUDE',
      model: '',
      effort: 'high',
      keepHarness: true,
    });
    await answer(sent, {
      ...DESK_RUNS,
      harness: 'AGY',
      model: 'gemini-4-neon',
      effort: 'medium',
      nextHarness: 'AGY',
      nextModel: 'gemini-4-neon',
      nextEffort: 'medium',
      nextHarnessChosen: true,
      harnesses: [
        { ...DESK_RUNS.harnesses[0], model: null, effort: 'high' },
        { ...DESK_RUNS.harnesses[1], model: 'gemini-4-neon', effort: 'medium' },
      ],
    });
    expect(shown('[data-said]')).toBe('Saved Claude Code settings.');
    expect(element().querySelector('[data-save-harness="CLAUDE"]')).toBeNull();
  });
});
