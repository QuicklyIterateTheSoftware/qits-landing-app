/**
 * The Network access page's helpers: its filters, how a refusal reads, and Add device's name rule
 * (qits-2262).
 */

/** The page's filters: what is connected, the visitor's own of it, and what was removed. */
export const PEER_FILTERS = ['all', 'mine', 'removed'] as const;

/** One of {@link PEER_FILTERS}. */
export type PeerFilter = (typeof PEER_FILTERS)[number];

/** The 403 a removal answers a person who may not remove the device. */
export const REMOVE_FORBIDDEN = 'Only an administrator may remove it there.';

/** The 403 an add answers a credential that may not add devices. */
export const ADD_FORBIDDEN = 'Your credential may not add devices.';

/**
 * A device's name, as the service checks it: a DNS label of lower-case letters, digits and inner
 * dashes, at most 63 characters.
 */
export const DEVICE_NAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/** What a name {@link DEVICE_NAME} refuses is told, in the service's own 400 words. */
export const DEVICE_NAME_RULE =
  'name must be a DNS label: lower-case letters, digits and inner dashes, at most 63';

/** Whether `name` is a name the service takes for a device. */
export function isDeviceName(name: string): boolean {
  return DEVICE_NAME.test(name);
}

/**
 * Why an add or removal was refused, for a person: a 400 or a 409 in the service's own words (a
 * bad name or key; a key or a name already active, a full address pool), a 403 `forbidden`.
 */
export function addDeviceRefusal(
  error: unknown,
  httpStatus: number | undefined,
  forbidden: string = ADD_FORBIDDEN,
): string {
  if (httpStatus === 403) return forbidden;
  return messageOf(error) ?? refusedWithout(httpStatus);
}

/** The `message` of a refusal body (`{"message": "..."}`), when it has one. */
function messageOf(error: unknown): string | undefined {
  const message =
    error !== null && typeof error === 'object' && 'message' in error ? error.message : undefined;
  return typeof message === 'string' && message.trim() ? message : undefined;
}

/** A refusal without the service's words: its status, or no answer at all. */
function refusedWithout(httpStatus: number | undefined): string {
  return httpStatus
    ? `The service refused it (HTTP ${httpStatus}).`
    : 'The service is unreachable.';
}
