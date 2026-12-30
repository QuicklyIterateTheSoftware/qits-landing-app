import { QitsApiError, QitsOfflineError } from '@qits/angular';
import { harnessName } from '$core/agent-configuration/harness-names';
import { utcMinute } from '$core/projects/release-requests';
import { readableName, sentence } from '$core/work/workers';
import type {
  DeskConversationView,
  DeskHarnessOption,
  DeskRequest,
} from './desk-conversation.consumes';

/** How often the desk is read again while a new one waits: no event and no stream tells what for. */
export const DESK_CHANGE_POLL_MS = 5_000;

/**
 * Whether the service knows the harnesses of the desk and the change at once. One from before
 * qits-5859 says neither, though the types say it does, and would take `force` for a change that waits.
 */
export function knowsHarnesses(desk: DeskConversationView): boolean {
  return Array.isArray(desk.harnesses as unknown);
}

/** `every day` for `24h`, else as the setting is written: `every 12h`. */
export function everyInWords(every: string): string {
  return every === '24h' ? 'every day' : `every ${every}`;
}

/** Which conversation the desk is in and since when; the one that has ended is not its own any more. */
export function conversationInWords(desk: DeskConversationView): string {
  if (desk.request?.ended) return 'The new conversation has no name yet.';
  if (!desk.sessionId) return 'It has no conversation yet.';
  return `Conversation ${desk.sessionId}, ${
    desk.since ? `since ${utcMinute(desk.since)}` : 'it is not known since when'
  }.`;
}

/** From when on the choice of the harness counts, and that it changes nothing now. */
export function choiceInWords(desk: DeskConversationView): string {
  const { newConversationEvery: every, nextDueAt: due, request } = desk;
  const own = every
    ? `, also for the one that starts by itself ${everyInWords(every)}${due ? `, next from ${utcMinute(due)} on` : ''}`
    : '';
  const waiting = request && !request.ended ? ' The new desk that waits now runs it, too.' : '';
  return `Choosing changes nothing now. The choice holds from the next new desk on${own}.${waiting}`;
}

/** Why `option` cannot be used, for the place beside its name: `not signed in`. Empty when it can. */
export function whyNotUsable({ usable, refusal, displayName }: DeskHarnessOption): string {
  if (usable) return '';
  const why = refusal?.trim();
  if (!why) return 'cannot be used now';
  const own = `${displayName} is `;
  return why.startsWith(own) ? why.slice(own.length) : why;
}

const QUOTA_WINDOW_NAMES: Readonly<Record<string, string>> = {
  FIVE_HOUR: '5-hour limit',
  WEEKLY: 'weekly limit',
};

/**
 * Whether `option`'s provider quota is used up now and when it resets, for the place beside its
 * name. Empty when it is not used up, when `quotaUsedUp` is absent (an older service), or when
 * `resetsAt` has already passed.
 */
export function quotaUsedUpInWords(option: DeskHarnessOption, now = Date.now()): string {
  const usedUp = (option as { readonly quotaUsedUp?: DeskHarnessOption['quotaUsedUp'] })
    .quotaUsedUp;
  if (!usedUp) return '';
  if (usedUp.resetsAt) {
    const at = Date.parse(usedUp.resetsAt);
    if (!Number.isNaN(at) && at <= now) return '';
  }
  const windowLabel = usedUp.window ? QUOTA_WINDOW_NAMES[usedUp.window] : undefined;
  const base = windowLabel ? `quota used up (${windowLabel})` : 'quota used up';
  const reset = usedUp.resetsAt
    ? `, resets ${utcMinute(usedUp.resetsAt)}`
    : ', reset time not known';
  return `${base}${reset}`;
}

/** What an open request is, as its first line. */
export function requestInWords(request: DeskRequest): string {
  if (request.ended) return 'The old conversation has ended, and the new desk begins.';
  return request.forced
    ? 'A new desk starts at once, whatever this one does.'
    : 'A new desk starts as soon as nothing is interrupted.';
}

/** Who asked for the new desk, and when. */
export function askedInWords({ askedBy, askedAt }: DeskRequest): string {
  return `Asked for by ${readableName(askedBy)}, ${utcMinute(askedAt)}.`;
}

/** Optional explicit model and effort formatted for display; empty when both are unset. */
export function modelEffortInWords(
  model: string | null | undefined,
  effort: string | null | undefined,
): string {
  return [model?.trim(), effort?.trim()].filter((part): part is string => !!part).join(', ');
}

/** What the desk that is asked for runs; empty while that is not known. */
export function nextRunsInWords(desk: DeskConversationView): string {
  if (!desk.nextHarness) return 'The new desk begins with an empty conversation.';
  const config = modelEffortInWords(desk.nextModel, desk.nextEffort);
  const what = config
    ? `${harnessName(desk.nextHarness)} (${config})`
    : harnessName(desk.nextHarness);
  return `The new desk runs ${what} and begins with an empty conversation.`;
}

/** What "New desk now" does, said beside the button. */
export const NOW_CUTS_OFF =
  '“New desk now” cuts off everything: the running turn, subagents and background commands, and a half-typed prompt of a person.';

/** A desk on Antigravity that does not get going: the page names the way back to Claude Code. */
export function neverBegan({ harness, state, startRefusal }: DeskConversationView): boolean {
  return harness === 'AGY' && (state === 'FAILED' || !!startRefusal);
}

/** Said instead of the controls to somebody without the right. */
export const DESK_READ_ONLY =
  'You can see the desk but not change it. That takes the role qits:admin, qits:admin-agent or qits:desk-admin.';

/** Why a write did not go through, for a person. */
export interface DeskRefusal {
  readonly text: string;
  /** The caller may not change anything here. */
  readonly forbidden?: boolean;
}

/** What was tried. */
export type DeskWrite = 'choose' | 'configure' | 'new' | 'force' | 'keep';

const NOT_DONE: Readonly<Record<DeskWrite, string>> = {
  choose: 'The harness was not changed.',
  configure: 'The model and effort were not saved.',
  new: 'No new desk was asked for.',
  force: 'No new desk was started.',
  keep: 'The new desk was not called off.',
};

/** {@link DeskRefusal} of what the failed run of a write threw: a 409 says why in the service's words. */
export function deskRefusal(write: DeskWrite, failure: unknown): DeskRefusal {
  if (failure instanceof QitsOfflineError) {
    return { text: `${NOT_DONE[write]} This browser is offline.` };
  }
  const status = failure instanceof QitsApiError ? (failure.status ?? 0) : 0;
  if (status === 403) return { text: DESK_READ_ONLY, forbidden: true };
  const said = (
    (failure instanceof QitsApiError ? failure.error : undefined) as
      { readonly message?: unknown } | null | undefined
  )?.message;
  const why = typeof said === 'string' && said.trim() ? ` ${sentence(said.trim())}` : '';
  if (status === 0 || status >= 500) {
    return {
      text: `No answer, so it is not known whether that was done.${why} The page reads the desk again; you can also send it again.`,
    };
  }
  return { text: `${NOT_DONE[write]}${why}` };
}
