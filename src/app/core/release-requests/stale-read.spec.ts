import { QitsApiError } from '@qits/angular';
import { RELEASE_REQUEST } from './release-request.operations';
import { clockSeconds, staleReadNote } from './stale-read';

describe('clockSeconds', () => {
  it('gives the time of day in UTC to the second', () => {
    expect(clockSeconds(Date.parse('2026-12-25T09:04:05.678Z'))).toBe('09:04:05 UTC');
  });

  it('gives nothing for no time', () => {
    expect(clockSeconds(undefined)).toBe('');
    expect(clockSeconds(Number.NaN)).toBe('');
  });
});

describe('staleReadNote', () => {
  const at = Date.parse('2026-12-25T14:05:09Z');

  it('says when the request was read, and the status and message of the read again', () => {
    const error = new QitsApiError(503, { message: 'The store is down' }, RELEASE_REQUEST);
    expect(staleReadNote(at, error)).toBe(
      'This page shows the request as last read at 14:05:09 UTC; reading it again failed ' +
        '(503 The store is down).',
    );
  });

  it('says the service was unreachable when the read again threw no answer', () => {
    expect(staleReadNote(at, new TypeError('Failed to fetch'))).toBe(
      'This page shows the request as last read at 14:05:09 UTC; reading it again failed ' +
        '(the service is unreachable).',
    );
  });

  it('leaves out the time it does not know', () => {
    expect(staleReadNote(undefined, new QitsApiError(500, undefined, RELEASE_REQUEST))).toBe(
      'This page shows the request as last read; reading it again failed (500).',
    );
  });
});
