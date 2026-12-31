import { QitsApiError } from '@qits/angular';
import type { ChipTone } from '$ui/components/chip/chip';
import type { CliDownload } from './device-links.consumes';
import type {
  IdpDevice,
  IdpInvitation,
  IdpPasskey,
  MintedInvitation,
  ServiceClient,
} from './idp-admin.consumes';

/** The all-zero AAGUID reported by platform/software authenticators. */
export const SOFTWARE_KEY_AAGUID = '00000000-0000-0000-0000-000000000000';

/** One-time invitation link held in memory only while the admin copies it. */
export interface InvitationLink {
  readonly url: string;
  readonly isPublic: boolean;
  readonly expiresAt: string;
  readonly cliDownloads: readonly CliDownload[];
}

/** Label and chip tone for each invitation state. */
export const INVITATION_STATES: Readonly<
  Record<NonNullable<IdpInvitation['state']>, { readonly label: string; readonly tone: ChipTone }>
> = {
  OPEN: { label: 'Open', tone: 'waiting' },
  USED: { label: 'Used', tone: 'ok' },
  EXPIRED: { label: 'Expired', tone: 'neutral' },
  REVOKED: { label: 'Revoked', tone: 'neutral' },
};

/** HTTP status from a `QitsApiError` (directly or as an `Error.cause`). */
export function errorStatus(error: unknown): number | undefined {
  if (error instanceof QitsApiError) return error.status;
  if (error instanceof Error && error.cause instanceof QitsApiError) return error.cause.status;
  return undefined;
}

/** HTTP status of a failed `qitsResource`, or undefined while not in error. */
export function readErrorStatus(read: { status(): string; error(): unknown }): number | undefined {
  return read.status() === 'error' ? errorStatus(read.error()) : undefined;
}

/** Sorts service clients alphabetically by `clientId`. */
export function sortServiceClients(clients: readonly ServiceClient[]): readonly ServiceClient[] {
  return [...clients].sort((a, b) => (a.clientId ?? '').localeCompare(b.clientId ?? ''));
}

/** Picks the public URL when the public door answered, else the private URL. */
export function invitationLinkOf(minted: MintedInvitation | undefined): InvitationLink | null {
  if (!minted) return null;
  const isPublic = !!minted.publicOpen && !!minted.publicUrl;
  const url = isPublic ? minted.publicUrl : minted.privateUrl;
  if (!url) return null;
  return {
    url,
    isPublic,
    expiresAt: minted.expiresAt ?? '',
    cliDownloads: minted.cliDownloads ?? [],
  };
}

/** Human-readable description of who an invitation or device token is for. */
export function invitationPurpose(
  invitation: Pick<IdpInvitation, 'purpose' | 'username' | 'deviceName'>,
): string {
  const who =
    invitation.purpose === 'DEVICE'
      ? `A device of ${invitation.username ?? 'a deleted user'}`
      : 'A new person';
  return invitation.deviceName ? `${who} (${invitation.deviceName})` : who;
}

/** Display label for a credential family's `kind`, falling back to `clientId`. */
export function deviceKindLabel(device: Pick<IdpDevice, 'kind' | 'clientId'>): string {
  switch (device.kind) {
    case 'cli':
      return 'Command line';
    case 'workstation':
      return 'Git workstation';
    case 'android':
      return 'Android app';
    case 'spa':
    case 'dev_spa':
      return 'Web browser';
    default:
      return device.clientId ?? '';
  }
}

/** `Software key` for the all-zero AAGUID, else the raw AAGUID. */
export function passkeyAuthenticator(passkey: Pick<IdpPasskey, 'aaguid'>): string {
  return passkey.aaguid === SOFTWARE_KEY_AAGUID ? 'Software key' : (passkey.aaguid ?? '');
}

/** First 12 characters of the passkey's credential id with an ellipsis. */
export function passkeyKeyPreview(passkey: Pick<IdpPasskey, 'credentialId'>): string {
  const id = passkey.credentialId ?? '';
  return `${id.slice(0, 12)}…`;
}

/**
 * Failure copy for passkey removal: relays the server's `error_description` on 409 (last passkey
 * without a password), with a plain fallback; uses a single opaque sentence for all other failures.
 */
export function passkeyRemovalFailure(error: unknown): string {
  const apiError =
    error instanceof QitsApiError
      ? error
      : error instanceof Error && error.cause instanceof QitsApiError
        ? error.cause
        : undefined;
  if (apiError?.status === 409) {
    const body = apiError.error as { error_description?: unknown } | null | undefined;
    if (typeof body?.error_description === 'string' && body.error_description) {
      return body.error_description;
    }
    return 'This is your only way to sign in. Set a password or add another passkey first.';
  }
  return 'That passkey could not be removed. Reload the page and try again.';
}
