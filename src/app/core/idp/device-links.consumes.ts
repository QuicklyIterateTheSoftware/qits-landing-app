import type { MintDeviceTokenResponses } from '../../api/idp';
import type { Consumed } from '@qits/angular';

/**
 * What the Network access page reads of qits-idp's device tokens (qits-5480):
 * `device-links.operations.ts` declares it as `consumes`, and the pact spec binds the same list. The
 * bare `token` is not read: the links carry it.
 */
export const MINT_DEVICE_TOKEN = ['expiresAt', 'privateUrl', 'publicUrl', 'publicOpen'] as const;

/** A refusal's body: the idp's OAuth error, with its words for a person. */
export const DEVICE_TOKEN_REFUSAL = ['error', 'error_description'] as const;

/** One CLI binary and its SHA-256 hash, as the idp reports it when qits-artifacts is reachable (qits-6004). */
export interface CliDownload {
  readonly platform: string;
  readonly version: string;
  readonly sha256: string;
}

/**
 * A token for a device of the visitor's own, cut to what the page reads.
 * `cliDownloads` is optional on the wire (omitted when qits-artifacts is unavailable or in the
 * golden master recording), so it is not listed in `MINT_DEVICE_TOKEN`.
 */
export type MintedDeviceToken = Consumed<
  MintDeviceTokenResponses[201],
  typeof MINT_DEVICE_TOKEN
> & {
  readonly cliDownloads?: readonly CliDownload[];
};
