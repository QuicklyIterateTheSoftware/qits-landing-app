import type { CliDownload, MintedDeviceToken } from './device-links.consumes';

export type { CliDownload };

/** How long a link connects a device: it is used at once, with the phone at hand. */
export const LINK_TTL = '1h';

/** A link that connects one device, as the page shows it. */
export interface DeviceLink {
  readonly url: string;
  /** Whether a device outside the private network can open it. */
  readonly public: boolean;
  readonly expiresAt: string | undefined;
  /** Newest CLI binaries and their SHA-256 hashes, when available. */
  readonly cliDownloads: readonly CliDownload[];
}

/** The link to show: the public one while the public page is open, else the private one. */
export function deviceLinkOf(minted: MintedDeviceToken | undefined): DeviceLink | null {
  const open = !!minted?.publicOpen && !!minted.publicUrl;
  const url = open ? minted?.publicUrl : minted?.privateUrl;
  return url
    ? {
        url,
        public: open,
        expiresAt: minted?.expiresAt,
        cliDownloads: minted?.cliDownloads ?? [],
      }
    : null;
}

/** Why the idp made no link, for a person: its own words where it has some. */
export function linkRefusal(body: unknown, status: number | undefined): string {
  if (status === 401) return 'Your session ended. Sign in again.';
  const words =
    body !== null && typeof body === 'object' && 'error_description' in body
      ? body.error_description
      : undefined;
  if (typeof words === 'string' && words) return words;
  return status ? `The link was refused (${status}).` : 'The idp could not be reached.';
}
