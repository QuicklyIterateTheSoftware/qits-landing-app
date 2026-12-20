import type { Kind, MintTokenRequest, State } from '../../api/onboarding';
import type { AuditEntry } from './onboarding.consumes';

/**
 * The Onboarding page's pure parts (qits-4234): the kinds and states it offers, the TTL choices,
 * the mint's body, the refusals in the page's words, and the audit's order.
 */

/** The kinds a token is minted for, in the order the form offers them. */
export const TOKEN_KINDS: readonly Kind[] = ['DEVICE', 'WORKSTATION', 'PERSON', 'TARGET'];

/** The states a token can be in, in the order the Tokens filter offers them. */
export const TOKEN_STATES: readonly State[] = ['ACTIVE', 'REDEEMED', 'EXPIRED', 'REVOKED'];

/** Each kind, for a person: what the token buys a tunnel for. */
export const KIND_LABELS: Readonly<Record<Kind, string>> = {
  DEVICE: 'Device (a phone, a tablet)',
  WORKSTATION: 'Workstation (a laptop with the qits CLI)',
  PERSON: 'Person (a new user)',
  TARGET: 'Target (a node joining qits-system)',
};

/**
 * The app a DEVICE token is for, a presentation choice only (the mint's body does not carry it):
 * the qits app enrolls by scanning the redeem page's QR code from inside the app, so its answer is
 * a two-step wizard (install the app, then enroll it); the stock WireGuard app's device opens the
 * redeem page with the phone's camera instead.
 */
export type DeviceApp = 'QITS' | 'WIREGUARD';

/** One app a DEVICE token can be for, and its label. */
export interface DeviceAppChoice {
  readonly app: DeviceApp;
  readonly label: string;
}

/** The apps a DEVICE token can be for, the qits app first (and by default). */
export const DEVICE_APPS: readonly DeviceAppChoice[] = [
  { app: 'QITS', label: 'qits app' },
  { app: 'WIREGUARD', label: 'WireGuard app' },
];

/** The app a DEVICE token is for until another is chosen. */
export const DEFAULT_DEVICE_APP: DeviceApp = 'QITS';

/** One TTL the form offers: the Go duration sent, and its label. */
export interface TtlChoice {
  readonly ttl: string;
  readonly label: string;
}

/** The TTLs offered, 1h to 7d (the service's QITS_ONBOARDING_MAX_TTL, 168h). */
export const TTL_CHOICES: readonly TtlChoice[] = [
  { ttl: '1h', label: '1 hour' },
  { ttl: '6h', label: '6 hours' },
  { ttl: '12h', label: '12 hours' },
  { ttl: '24h', label: '24 hours' },
  { ttl: '48h', label: '2 days' },
  { ttl: '72h', label: '3 days' },
  { ttl: '168h', label: '7 days' },
];

/** The TTL the form starts with: the service's own default. */
export const DEFAULT_TTL = '24h';

/** The longest label the service takes. */
export const LABEL_MAX = 64;

/** What the mint form holds. */
export interface MintForm {
  readonly kind: Kind;
  readonly label: string;
  readonly ttl: string;
  readonly targetId: string;
}

/** Why `form` cannot be minted yet, or null when it can. */
export function mintBlocked(form: MintForm): string | null {
  const label = form.label.trim();
  if (!label) return 'Give the token a label: whom or what it is for.';
  if (label.length > LABEL_MAX) return `A label is at most ${LABEL_MAX} characters.`;
  if (form.kind === 'TARGET' && !form.targetId) return 'Choose the target the token is for.';
  return null;
}

/** The mint's body: a TARGET's carries its target, no other kind does. */
export function mintBody(form: MintForm): MintTokenRequest {
  return {
    kind: form.kind,
    label: form.label.trim(),
    ttl: form.ttl,
    ...(form.kind === 'TARGET' ? { targetId: form.targetId } : {}),
  };
}

/** The 403 a read answers a credential that may not read the tokens or the audit. */
export const READ_FORBIDDEN =
  'Reading onboarding tokens needs qits:admin, qits:system or qits:agent.';

/** The 403 a mint answers a credential that may not mint. */
export const MINT_FORBIDDEN = 'Minting a token needs qits:admin or qits:system.';

/** The 403 a revoke answers a credential that may not revoke. */
export const REVOKE_FORBIDDEN = 'Revoking a token needs qits:admin or qits:system.';

/** The service's refusal body: its code and its own words. */
interface Refusal {
  readonly error?: string;
  readonly detail?: string;
}

function refusalOf(body: unknown): Refusal {
  return body !== null && typeof body === 'object' ? (body as Refusal) : {};
}

/** Why a mint was refused, for a person: the 403 by role, else the service's own words. */
export function mintRefusal(body: unknown, status: number | undefined): string {
  if (status === 403) return MINT_FORBIDDEN;
  const { detail } = refusalOf(body);
  if (status === 502) {
    return detail
      ? `qits-system could not be asked: ${detail}`
      : 'qits-system could not say whether the target exists. Try again.';
  }
  if (detail) return detail;
  return status ? `The mint was refused (${status}).` : 'qits-onboarding could not be reached.';
}

/** Why a revoke was refused, for a person. */
export function revokeRefusal(body: unknown, status: number | undefined): string {
  if (status === 403) return REVOKE_FORBIDDEN;
  if (status === 409) return 'The token is no longer active, so there is nothing to revoke.';
  if (status === 404) return 'The token no longer exists.';
  const { detail } = refusalOf(body);
  if (detail) return detail;
  return status ? `The revoke was refused (${status}).` : 'qits-onboarding could not be reached.';
}

/** The audit, newest first (the service answers so; a tie keeps its order). */
export function newestFirst(entries: readonly AuditEntry[]): readonly AuditEntry[] {
  const time = (entry: AuditEntry) => {
    const at = Date.parse(entry.at ?? '');
    return Number.isNaN(at) ? 0 : at;
  };
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => time(b.entry) - time(a.entry) || a.index - b.index)
    .map(({ entry }) => entry);
}

/** The first eight characters of an id, enough to tell rows apart. */
export function shortId(id: string | null | undefined): string {
  return id ? id.slice(0, 8) : '';
}
