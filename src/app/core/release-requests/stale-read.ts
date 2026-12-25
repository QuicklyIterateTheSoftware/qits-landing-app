import { describeRefusal } from './release-request-model';
import { refusedBy } from './release-request-writes';

/**
 * What a release request's page says while it shows an answer that a later read could not replace
 * (qits-5166): `qitsResource` keeps the value of a failed reload and says why in `reloadError`.
 */

const pad = (value: number) => value.toString().padStart(2, '0');

/** A moment's time of day in UTC to the second, `14:05:09 UTC`; `''` for one that is no time. */
export function clockSeconds(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms)) return '';
  const at = new Date(ms);
  return `${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}:${pad(at.getUTCSeconds())} UTC`;
}

/**
 * The note over a request shown as last read at `readAt` (ms) after the read again failed with
 * `error` (usually a `QitsApiError`): its status and the service's message, or that the service
 * could not be reached.
 */
export function staleReadNote(readAt: number | undefined, error: unknown): string {
  const { status, message } = refusedBy(error);
  const at = clockSeconds(readAt);
  return (
    `This page shows the request as last read${at ? ` at ${at}` : ''}; reading it again failed ` +
    `(${describeRefusal(status, message)}).`
  );
}
