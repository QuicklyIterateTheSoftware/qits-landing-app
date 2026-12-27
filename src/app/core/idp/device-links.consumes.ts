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

/** A token for a device of the visitor's own, cut to what the page reads. */
export type MintedDeviceToken = Consumed<MintDeviceTokenResponses[201], typeof MINT_DEVICE_TOKEN>;
