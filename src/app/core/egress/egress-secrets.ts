import { QitsApiError } from '@qits/angular';
import { plural } from '$core/artifacts/artifact-listings';
import type { ChipTone } from '$ui/components/chip/chip';
import type { EgressSecret } from './egress-secrets.consumes';

/** Display badge (label and tone) for an egress secret's observed status. */
export interface SecretStatusBadge {
  readonly label: string;
  readonly tone: ChipTone;
}

/** Category of an egress secret entry in `GET /egress/api/secrets` `inventory[]`. */
export type EgressSecretKind = EgressSecret['kind'];

/** Unified inventory split into the page's three category sections, preserving server order. */
export interface GroupedEgressSecrets {
  readonly grantSecrets: readonly EgressSecret[];
  readonly harnessOAuth: readonly EgressSecret[];
  readonly oauthClientSecrets: readonly EgressSecret[];
}

const STATUS_BADGES: Readonly<Record<string, SecretStatusBadge>> = {
  OK: { label: 'OK', tone: 'ok' },
  EXPIRING: { label: 'Expiring', tone: 'waiting' },
  REFUSED: { label: 'Refused', tone: 'failed' },
  MISSING: { label: 'Missing', tone: 'failed' },
  UNKNOWN: { label: 'Unchecked', tone: 'neutral' },
};

const KIND_LABELS: Readonly<Record<EgressSecretKind, string>> = {
  GRANT_SECRET: 'Grant secret',
  HARNESS_OAUTH: 'Harness OAuth',
  OAUTH_CLIENT_SECRET: 'OAuth client',
};

/** Maps an API secret status (`OK`, `EXPIRING`, `REFUSED`, `MISSING`, `UNKNOWN`) to its chip. */
export function secretStatusBadge(status: string | null | undefined): SecretStatusBadge {
  return (status && STATUS_BADGES[status]) || STATUS_BADGES['UNKNOWN'];
}

/** Short chip label for a secret's category (`GRANT_SECRET`, `HARNESS_OAUTH`, `OAUTH_CLIENT_SECRET`). */
export function secretKindLabel(kind: EgressSecretKind): string {
  return KIND_LABELS[kind];
}

/** Partitions `inventory` into the three sections shown on `/system/egress/secrets`. */
export function groupEgressSecrets(inventory: readonly EgressSecret[]): GroupedEgressSecrets {
  const grantSecrets: EgressSecret[] = [];
  const harnessOAuth: EgressSecret[] = [];
  const oauthClientSecrets: EgressSecret[] = [];
  for (const entry of inventory) {
    switch (entry.kind) {
      case 'GRANT_SECRET':
        grantSecrets.push(entry);
        break;
      case 'HARNESS_OAUTH':
        harnessOAuth.push(entry);
        break;
      case 'OAUTH_CLIENT_SECRET':
        oauthClientSecrets.push(entry);
        break;
    }
  }
  return { grantSecrets, harnessOAuth, oauthClientSecrets };
}

/** The DOM element id (and URL fragment `#<name>`) for a secret entry on `/system/egress/secrets`. */
export function secretAnchor(name: string): string {
  return name;
}

/** Button/link label for a secret's token creation URL. */
export function createTokenLabel(provider: string | null | undefined): string {
  switch (provider) {
    case 'github':
      return 'Create the prefilled token on GitHub';
    case 'hetzner':
      return 'Open Hetzner Cloud Console';
    default:
      return 'Create token';
  }
}

/** Summary caption above the list: `2 secrets, 1 refused` / `2 secrets, 1 expiring`. */
export function egressSecretCaption(secrets: readonly Pick<EgressSecret, 'status'>[]): string {
  const count = plural(secrets.length, 'secret');
  const refused = secrets.filter((s) => s.status === 'REFUSED').length;
  const expiring = secrets.filter((s) => s.status === 'EXPIRING').length;
  const missing = secrets.filter((s) => s.status === 'MISSING').length;
  const notes = [
    ...(refused > 0 ? [`${refused} refused`] : []),
    ...(expiring > 0 ? [`${expiring} expiring`] : []),
    ...(missing > 0 ? [`${missing} missing`] : []),
  ];
  return notes.length > 0 ? `${count}, ${notes.join(', ')}` : count;
}

/** Turns a `POST /egress/api/secrets/{secret}/test` error into a concise message for the page. */
export function egressTestRefusal(error: unknown): string {
  if (!(error instanceof QitsApiError)) {
    return 'The stored secret could not be tested.';
  }
  const detail =
    typeof error.error === 'object' &&
    error.error !== null &&
    'error' in error.error &&
    typeof (error.error as { error?: unknown }).error === 'string'
      ? (error.error as { error: string }).error
      : undefined;
  switch (error.status) {
    case 403:
      return 'Testing a stored secret needs an admin role: qits:admin, qits:admin-agent or qits:system.';
    case 404:
      return 'This secret is not declared in the current adopted grant table.';
    case 422:
      return 'This secret is not configured in qits-egress yet.';
    case 502:
      return detail
        ? `The upstream target could not be reached: ${detail}`
        : 'The upstream target could not be reached.';
    default:
      return detail
        ? `The stored secret test failed (${error.status}): ${detail}`
        : `The stored secret test failed (${error.status}).`;
  }
}
