import { QitsApiError, QitsOfflineError } from '@qits/angular';
import type { ChipTone } from '$ui/components/chip/chip';
import type { HarnessLoginState, SignInHarness } from '../../api/workspaces';

/** Roles that may start, submit a code to, or cancel a platform-wide harness sign-in (qits-5830). */
export const HARNESS_LOGIN_EDITOR_ROLES = [
  'qits:admin',
  'qits:admin-agent',
  'qits:desk-admin',
] as const;

/**
 * How often an active sign-in is polled (`pollWhile`): `qits-workspaces-goservice` emits no domain
 * event on sign-in state changes, so the page polls until a terminal state and then reloads logins.
 */
export const SIGN_IN_POLL_MS = 2_000;

/** Terminal states of `SignInStatus.state`: nothing will move the flow again. */
export const TERMINAL_SIGN_IN_STATES: ReadonlySet<string> = new Set([
  'COMPLETED',
  'FAILED',
  'CANCELLED',
]);

/** Whether `state` is terminal. */
export function isTerminalSignIn(state: string | null | undefined): boolean {
  return !!state && TERMINAL_SIGN_IN_STATES.has(state);
}

/** Human display name for a sign-in harness wire value (`claude` | `agy`). */
export function signInHarnessLabel(harness: SignInHarness | string): string {
  switch (harness.trim().toLowerCase()) {
    case 'claude':
      return 'Claude Code';
    case 'agy':
      return 'Antigravity';
    default:
      return harness;
  }
}

/** Chip label and tone for `HarnessLoginStatus.state`. */
export function loginStateChip(state: HarnessLoginState | string): {
  readonly label: string;
  readonly tone: ChipTone;
} {
  switch (state) {
    case 'OK':
      return { label: 'Signed in', tone: 'ok' };
    case 'EXPIRING':
      return { label: 'Expiring', tone: 'waiting' };
    case 'FAILED':
      return { label: 'Failed', tone: 'failed' };
    case 'MISSING':
      return { label: 'Signed out', tone: 'failed' };
    case 'UNAVAILABLE':
      return { label: 'Unavailable', tone: 'waiting' };
    default:
      return { label: state || 'Unknown', tone: 'neutral' };
  }
}

/** One-sentence description of a `SignInStatus.state`, with `detail` when provided. */
export function signInSentence(state: string | null | undefined, detail?: string | null): string {
  const why = detail?.trim() ? ` ${detail.trim().replace(/[.!?]?$/, '.')}` : '';
  switch (state) {
    case 'STARTING':
      return 'Starting the sign-in…';
    case 'AWAITING_CODE':
      return 'Open the link, sign in, and paste the code the browser shows.';
    case 'COMPLETED':
      return 'Signed in.';
    case 'FAILED':
      return `The sign-in failed.${why}`;
    case 'CANCELLED':
      return 'The sign-in was cancelled.';
    default:
      return state ? `The sign-in is ${state}.` : '';
  }
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** Extracts a running sign-in id from a `SIGN_IN_RUNNING` refusal message, if present. */
export function runningSignInId(message: string | undefined): string | undefined {
  return message ? UUID.exec(message)?.[0] : undefined;
}

export interface SignInRefusal {
  readonly status: number;
  readonly code?: string;
  readonly message?: string;
  readonly offline?: boolean;
}

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

/** Normalizes a failed sign-in mutation or read error into a {@link SignInRefusal}. */
export function signInRefusalOf(error: unknown): SignInRefusal {
  if (error instanceof QitsOfflineError) return { status: 0, offline: true };
  if (!(error instanceof QitsApiError)) return { status: 0 };
  const body =
    error.error !== null && typeof error.error === 'object'
      ? (error.error as Record<string, unknown>)
      : {};
  return {
    status: error.status ?? 0,
    code: text(body['code']),
    message: text(body['message']),
  };
}

/** Explains a sign-in refusal in plain language for the page. */
export function explainSignInRefusal(refusal: SignInRefusal, doing: string): string {
  if (refusal.offline) return `Could not ${doing} — this browser is offline; nothing was sent.`;
  if (refusal.code === 'SIGN_IN_RUNNING') {
    return 'A sign-in for this harness is already running.';
  }
  if (refusal.status === 403) {
    return 'Changing harness sign-ins needs qits:admin, qits:admin-agent or qits:desk-admin.';
  }
  if (refusal.status === 404) {
    return 'This sign-in is gone: start again.';
  }
  if (refusal.status === 503) {
    return refusal.message
      ? `No healthy node is available to run the sign-in — ${refusal.message}.`
      : 'No healthy node is available to run the sign-in.';
  }
  if (refusal.status === 0) return `Could not ${doing} — the service is unreachable.`;
  const said = refusal.message ? `${refusal.status} ${refusal.message}` : `${refusal.status}`;
  return `Could not ${doing} — ${said}.`;
}
