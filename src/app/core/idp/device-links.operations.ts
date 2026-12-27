import { qitsOperation } from '@qits/angular';
import { mintDeviceToken } from '../../api/idp';
import { DEVICE_TOKEN_REFUSAL, MINT_DEVICE_TOKEN } from './device-links.consumes';

/**
 * `DEVICE_LINK` (qits-5480): a token that connects one device of the person who asks, and its links.
 * The Network access page's Add device shows it once.
 */
export const DEVICE_LINK = qitsOperation({
  provider: 'qits-idp-service',
  operationId: 'mintDeviceToken',
  method: 'POST',
  call: mintDeviceToken,
  consumes: MINT_DEVICE_TOKEN,
  errorConsumes: DEVICE_TOKEN_REFUSAL,
});
