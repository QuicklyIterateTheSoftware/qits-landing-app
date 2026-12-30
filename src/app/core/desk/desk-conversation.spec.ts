import { QitsApiError, QitsOfflineError } from '@qits/angular';
import {
  beforeHarnesses,
  DESK_DEAD,
  DESK_RUNS,
  DESK_SIGNED_OUT,
  deskWaits,
} from '../../../testing/desk-conversation';
import {
  askedInWords,
  choiceInWords,
  conversationInWords,
  DESK_READ_ONLY,
  deskRefusal,
  knowsHarnesses,
  modelEffortInWords,
  nextRunsInWords,
  quotaUsedUpInWords,
  requestInWords,
  whyNotUsable,
} from './desk-conversation';
import type { DeskConversationView } from './desk-conversation.consumes';
import { DESK_CONVERSATION_NEW } from './desk.operations';

describe('the words about the desk', () => {
  it('says which conversation it is in, and names no ended one as its own', () => {
    expect(conversationInWords(DESK_RUNS)).toBe(
      'Conversation desk-session-1, since 2026-12-29 04:00 UTC.',
    );
    expect(conversationInWords({ ...DESK_RUNS, since: null })).toBe(
      'Conversation desk-session-1, it is not known since when.',
    );
    expect(conversationInWords(DESK_DEAD)).toBe('It has no conversation yet.');
    expect(conversationInWords(deskWaits({ ended: true }))).toBe(
      'The new conversation has no name yet.',
    );
  });

  it.each([
    [
      DESK_RUNS,
      'Choosing changes nothing now. The choice holds from the next new desk on, also for the one that starts by itself every day, next from 2026-12-30 04:00 UTC on.',
    ],
    [
      { ...DESK_RUNS, newConversationEvery: null, nextDueAt: null },
      'Choosing changes nothing now. The choice holds from the next new desk on.',
    ],
    [
      deskWaits({}, { newConversationEvery: '12h' }),
      'Choosing changes nothing now. The choice holds from the next new desk on, also for the one that starts by itself every 12h. The new desk that waits now runs it, too.',
    ],
    [
      deskWaits({ ended: true }, { newConversationEvery: null }),
      'Choosing changes nothing now. The choice holds from the next new desk on.',
    ],
  ])('says from when on the choice holds (%#)', (desk, words) => {
    expect(choiceInWords(desk)).toBe(words);
  });

  it('says beside a harness why it cannot be used', () => {
    const [claude, agy] = DESK_SIGNED_OUT.harnesses;
    expect(whyNotUsable(claude)).toBe('');
    expect(whyNotUsable(agy)).toBe('not signed in');
    expect(whyNotUsable({ ...agy, refusal: 'No node offers it' })).toBe('No node offers it');
    expect(whyNotUsable({ ...agy, refusal: null })).toBe('cannot be used now');
  });

  it('says beside a harness when its quota is used up and when it resets', () => {
    const [claude] = DESK_RUNS.harnesses;
    const now = Date.parse('2026-12-30T10:00:00Z');
    expect(quotaUsedUpInWords(claude, now)).toBe('');
    // Degrades cleanly when quotaUsedUp is absent (older service).
    const { quotaUsedUp: _omitted, ...older } = claude;
    expect(quotaUsedUpInWords(older as typeof claude, now)).toBe('');
    expect(
      quotaUsedUpInWords(
        { ...claude, quotaUsedUp: { window: 'WEEKLY', resetsAt: '2027-01-03T20:00:00Z' } },
        now,
      ),
    ).toBe('quota used up (weekly limit), resets 2027-01-03 20:00 UTC');
    expect(
      quotaUsedUpInWords(
        { ...claude, quotaUsedUp: { window: 'FIVE_HOUR', resetsAt: '2026-12-30T14:30:00Z' } },
        now,
      ),
    ).toBe('quota used up (5-hour limit), resets 2026-12-30 14:30 UTC');
    expect(
      quotaUsedUpInWords({ ...claude, quotaUsedUp: { window: null, resetsAt: null } }, now),
    ).toBe('quota used up, reset time not known');
    expect(
      quotaUsedUpInWords(
        { ...claude, quotaUsedUp: { window: 'FIVE_HOUR', resetsAt: '2026-12-30T09:59:00Z' } },
        now,
      ),
    ).toBe('');
  });

  it('says what an open request is, and who asked', () => {
    const line = (over: object) => requestInWords(deskWaits(over).request!);
    expect(line({})).toBe('A new desk starts as soon as nothing is interrupted.');
    expect(line({ forced: true })).toBe('A new desk starts at once, whatever this one does.');
    expect(line({ forced: true, ended: true })).toBe(
      'The old conversation has ended, and the new desk begins.',
    );
    const asked = (askedBy: string) => askedInWords(deskWaits({ askedBy }).request!);
    expect(asked('the schedule')).toBe('Asked for by the schedule, 2026-12-29 10:15 UTC.');
    expect(asked('tok-workspace-agent-1')).toBe('Asked for by an agent, 2026-12-29 10:15 UTC.');
  });

  it('formats optional model and effort overrides', () => {
    expect(modelEffortInWords(null, null)).toBe('');
    expect(modelEffortInWords('  ', '')).toBe('');
    expect(modelEffortInWords('gemini-4-neon', null)).toBe('gemini-4-neon');
    expect(modelEffortInWords(null, 'medium')).toBe('medium');
    expect(modelEffortInWords('gemini-4-neon', 'medium')).toBe('gemini-4-neon, medium');
  });

  it('names the harness of the next desk where it is known', () => {
    expect(nextRunsInWords(DESK_SIGNED_OUT)).toContain('runs Antigravity and begins');
    expect(
      nextRunsInWords({
        ...DESK_RUNS,
        nextHarness: 'AGY',
        nextModel: 'gemini-4-neon',
        nextEffort: 'medium',
      }),
    ).toBe(
      'The new desk runs Antigravity (gemini-4-neon, medium) and begins with an empty conversation.',
    );
    expect(nextRunsInWords({ ...DESK_RUNS, nextHarness: null })).toBe(
      'The new desk begins with an empty conversation.',
    );
  });

  it('tells a service from before the harnesses', () => {
    expect(knowsHarnesses(DESK_RUNS)).toBe(true);
    expect(knowsHarnesses(beforeHarnesses(DESK_RUNS) as DeskConversationView)).toBe(false);
  });
});

describe('deskRefusal', () => {
  const failed = (status: number, error?: unknown) =>
    new QitsApiError(status, error, DESK_CONVERSATION_NEW);

  it.each([
    [
      'choose',
      failed(409, {
        error: 'NO_HARNESS_USABLE',
        message: 'Antigravity is not signed in, so the desk’s next conversation cannot run on it.',
      }),
      'The harness was not changed. Antigravity is not signed in, so the desk’s next conversation cannot run on it.',
    ],
    [
      'new',
      failed(409, { message: 'The desk has no conversation yet, so there is none to replace.' }),
      'No new desk was asked for. The desk has no conversation yet, so there is none to replace.',
    ],
    ['force', failed(409, { message: 'too old' }), 'No new desk was started. too old.'],
    [
      'configure',
      failed(400, { message: 'harness required' }),
      'The model and effort were not saved. harness required.',
    ],
    ['keep', failed(400), 'The new desk was not called off.'],
    [
      'force',
      failed(503),
      'No answer, so it is not known whether that was done. The page reads the desk again; you can also send it again.',
    ],
    ['new', new QitsOfflineError('offline'), 'No new desk was asked for. This browser is offline.'],
  ] as const)('says why it did not go through (%s, %#)', (write, failure, text) => {
    expect(deskRefusal(write, failure)).toEqual({ text });
  });

  it('knows a missing right', () => {
    expect(deskRefusal('new', failed(403, { message: 'no' }))).toEqual({
      text: DESK_READ_ONLY,
      forbidden: true,
    });
  });
});
