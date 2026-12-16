import { QitsApiError, QitsOfflineError } from '@qits/angular';

/**
 * Why a target write was refused (qits-2351): the HTTP status (0: no answer), and qits-system's
 * `code` and `message` when its `ErrorBody` carried them (`TARGET_REFUSAL`).
 */
export interface TargetRefusal {
  readonly status: number;
  readonly code?: string;
  readonly message?: string;
  /** The browser was offline: the write was never sent. */
  readonly offline?: boolean;
}

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value : undefined;

/**
 * The refusal a target mutation's failed run threw: a `QitsApiError` carries the status and the
 * error body its `errorConsumes` narrowed (checked here, not trusted: the OpenAPI document types it
 * `unknown`); a `QitsOfflineError` was never sent; anything else (a network failure) is no answer.
 */
export function targetRefusalOf(error: unknown): TargetRefusal {
  if (error instanceof QitsOfflineError) return { status: 0, offline: true };
  if (!(error instanceof QitsApiError)) return { status: 0 };
  const body =
    error.error !== null && typeof error.error === 'object'
      ? (error.error as Record<string, unknown>)
      : {};
  return { status: error.status ?? 0, code: text(body['code']), message: text(body['message']) };
}

/** What each of qits-system's target refusal codes means, in the page's words. */
const CODES: Readonly<Record<string, string>> = {
  TARGET_NAME_TAKEN: 'A target with this name exists.',
  RESERVATIONS_EXCEED_TOTAL: 'The reservations add up to more slots than the target has.',
  MAXIMUM_BELOW_RESERVATION: 'A slot type’s maximum is below its reservation.',
  TARGET_BUSY: 'This target still holds a lease that has not ended.',
  TARGET_UNAVAILABLE: 'The target’s runner is not connected.',
  SIGN_IN_RUNNING: 'A sign-in for this harness is already running.',
  SIGN_IN_NOT_AWAITING_CODE: 'The sign-in is not waiting for a code any more.',
  SIGN_IN_NOT_FOUND: 'This sign-in is gone: start again.',
  UNKNOWN_MIRROR: 'qits-system has no reset for this mirror.',
};

/**
 * qits-system's refusal of slot settings the target's reported memory can never hold (qits-2581,
 * 400). Its message names the limit (`target workstation holds at most 3 WORKSPACE lease(s) of 6 GiB
 * (29.2 GiB less the 8 GiB builder), not 6`), so it is said verbatim rather than as a fixed
 * sentence, and the Edit form shows it beside the reserved slots.
 */
export const SLOTS_EXCEED_MEMORY = 'SLOTS_EXCEED_MEMORY';

/** Whether `refusal` is {@link SLOTS_EXCEED_MEMORY}: the slot settings, not the write, are wrong. */
export const isSlotsRefusal = (refusal: TargetRefusal): boolean =>
  refusal.code === SLOTS_EXCEED_MEMORY;

/**
 * qits-system's refusal of a node memory reserve it cannot read (qits-2939): a 400 with no code,
 * its message naming the reserve (`A node memory reserve is a docker size (…); not "9x"`). Said
 * verbatim under the Edit form's reserve field.
 */
export const isReserveRefusal = (refusal: TargetRefusal): boolean =>
  refusal.status === 400 && !refusal.code && /memory reserve/i.test(refusal.message ?? '');

/**
 * qits-system's refusal of a slots setting it will not take (qits-2940): a 400 with no code, its
 * message naming the setting (`A slots setting is between 0 and 1024, or null for none, not
 * 2000`). Said verbatim under the Edit form's slots ceiling.
 */
export const isSlotsSettingRefusal = (refusal: TargetRefusal): boolean =>
  refusal.status === 400 && !refusal.code && /slots setting/i.test(refusal.message ?? '');

/**
 * Whether `refusal` is about the slots ceiling a Save sent (qits-2940), and so is said under it: a
 * slots setting qits-system will not take, or `RESERVATIONS_EXCEED_TOTAL` when the patch moved the
 * ceiling (`ceilingSent`), since the reservations then exceed the total the new ceiling leaves.
 */
export const isCeilingRefusal = (refusal: TargetRefusal, ceilingSent: boolean): boolean =>
  isSlotsSettingRefusal(refusal) || (ceilingSent && refusal.code === 'RESERVATIONS_EXCEED_TOTAL');

/**
 * qits-system's refusal of release memory above the target's memory less its node memory reserve
 * (qits-3532, on qits-3371's 400). Its message names the limit (`Target lab holds at most 7000 MB
 * of release memory (its memory less its node memory reserve), not 8000`), so it is said verbatim
 * under the Edit form's release memory.
 */
export const RELEASE_MEMORY_EXCEEDS_MEMORY = 'RELEASE_MEMORY_EXCEEDS_MEMORY';

/**
 * Whether `refusal` is about the release memory a Save sent (qits-3532): above the target's memory
 * (`RELEASE_MEMORY_EXCEEDS_MEMORY`), or a value qits-system will not read (a 400 with no code,
 * `A release memory is a whole number of MB, or null for none; not …`).
 */
export const isReleaseMemoryRefusal = (refusal: TargetRefusal): boolean =>
  refusal.code === RELEASE_MEMORY_EXCEEDS_MEMORY ||
  (refusal.status === 400 && !refusal.code && /release memory/i.test(refusal.message ?? ''));

/**
 * A refusal, said for a person (qits-2351), `doing` naming the write ("declare the target"):
 *
 * - `SLOTS_EXCEED_MEMORY` (qits-2581): the service's message verbatim, since it names the limit;
 * - an unreadable node memory reserve (qits-2939), a slots setting out of range (qits-2940) or
 *   release memory qits-system refuses (qits-3532): the service's message verbatim;
 * - a code qits-system names (`TARGET_NAME_TAKEN`, `RESERVATIONS_EXCEED_TOTAL`,
 *   `MAXIMUM_BELOW_RESERVATION`, `TARGET_BUSY`, `TARGET_UNAVAILABLE`, `SIGN_IN_RUNNING`,
 *   `SIGN_IN_NOT_AWAITING_CODE`, `SIGN_IN_NOT_FOUND`, `UNKNOWN_MIRROR`): its own sentence;
 * - 403: the write needs an admin role, which is no error;
 * - 503: commissioning is unavailable right now (switched off, or the runner plane unconfigured),
 *   in the service's words when it sent some;
 * - offline: nothing was sent;
 * - anything else: `Could not <doing> — <status> <message>.`, or that the service is unreachable.
 */
export function explainTargetRefusal(refusal: TargetRefusal, doing: string): string {
  if (refusal.offline) return `Could not ${doing} — this browser is offline; nothing was sent.`;
  if (isSlotsRefusal(refusal)) {
    return refusal.message ?? 'The target’s memory can never hold these slot settings.';
  }
  if (isReserveRefusal(refusal) && refusal.message) return refusal.message;
  if (isSlotsSettingRefusal(refusal) && refusal.message) return refusal.message;
  if (isReleaseMemoryRefusal(refusal)) {
    return refusal.message ?? 'The target’s memory cannot hold this much release memory.';
  }
  const known = refusal.code ? CODES[refusal.code] : undefined;
  if (known) return known;
  if (refusal.status === 403) return 'This needs an admin role.';
  if (refusal.status === 503) {
    return refusal.message
      ? `Commissioning targets is unavailable right now — ${refusal.message}.`
      : 'Commissioning targets is unavailable right now.';
  }
  if (refusal.status === 0) return `Could not ${doing} — the service is unreachable.`;
  const said = refusal.message ? `${refusal.status} ${refusal.message}` : `${refusal.status}`;
  return `Could not ${doing} — ${said}.`;
}

/** The two at once: the failed run's refusal, said for a person. */
export function targetRefusalText(error: unknown, doing: string): string {
  return explainTargetRefusal(targetRefusalOf(error), doing);
}
