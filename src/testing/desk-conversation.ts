import type { FrontDeskConversation, FrontDeskConversationRequest } from '../app/api/projects';

/**
 * Answers of qits-projects about the desk's conversation (qits-5859), typed by its document, for the
 * plain specs: also what its recordings do not have, such as a desk that does not start. The
 * screenshots and the pact use the recordings.
 */
const CLAUDE = {
  harness: 'CLAUDE',
  displayName: 'Claude Code',
  usable: true,
  refusal: null,
  quotaUsedUp: null,
  model: null,
  effort: null,
} as const;
const AGY = {
  harness: 'AGY',
  displayName: 'Antigravity',
  usable: true,
  refusal: null,
  quotaUsedUp: null,
  model: null,
  effort: null,
} as const;

/** On Claude Code, idle, a day's conversation, and nobody has chosen another harness. */
export const DESK_RUNS: FrontDeskConversation = {
  sessionId: 'desk-session-1',
  since: '2026-12-29T04:00:00Z',
  newConversationEvery: '24h',
  nextDueAt: '2026-12-30T04:00:00Z',
  request: null,
  harness: 'CLAUDE',
  model: null,
  effort: null,
  state: 'IDLE',
  startRefusal: null,
  nextHarness: 'CLAUDE',
  nextModel: null,
  nextEffort: null,
  nextHarnessChosen: false,
  nextHarnessRefusal: null,
  harnesses: [CLAUDE, AGY],
};

/** {@link DESK_RUNS} with an open request, for the desk's turn unless `over` says something else. */
export const deskWaits = (
  over: Partial<FrontDeskConversationRequest> = {},
  desk: Partial<FrontDeskConversation> = {},
): FrontDeskConversation => ({
  ...DESK_RUNS,
  state: 'BUSY',
  nextDueAt: null,
  ...desk,
  request: {
    askedAt: '2026-12-29T10:15:00Z',
    askedBy: 'kim.lee',
    waitsFor: 'WORKING',
    waitsForText: 'the desk works: its turn must end first',
    forced: false,
    ended: false,
    ...over,
  },
});

/** On Antigravity, which began no turn and so has no conversation: the case of the way back. */
export const DESK_DEAD: FrontDeskConversation = {
  ...DESK_RUNS,
  sessionId: null,
  since: null,
  nextDueAt: null,
  harness: 'AGY',
  state: 'FAILED',
  startRefusal: 'Antigravity has begun no turn within 3 minutes',
  nextHarness: 'AGY',
  nextHarnessChosen: true,
};

/** Antigravity is chosen, and nobody is signed in to it. */
export const DESK_SIGNED_OUT: FrontDeskConversation = {
  ...DESK_RUNS,
  nextHarness: 'AGY',
  nextHarnessChosen: true,
  nextHarnessRefusal: 'Antigravity is not signed in',
  harnesses: [CLAUDE, { ...AGY, usable: false, refusal: 'Antigravity is not signed in' }],
};

/** `desk` as a qits-projects from before qits-5859 answers it. */
export function beforeHarnesses(desk: FrontDeskConversation): object {
  const { sessionId, since, newConversationEvery, nextDueAt, request } = desk;
  if (!request) return { sessionId, since, newConversationEvery, nextDueAt, request };
  const { askedAt, askedBy, waitsFor, waitsForText } = request;
  return {
    sessionId,
    since,
    newConversationEvery,
    nextDueAt,
    request: { askedAt, askedBy, waitsFor, waitsForText },
  };
}
