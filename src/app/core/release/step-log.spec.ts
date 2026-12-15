import { releaseGoldenMasters } from '../../../testing/golden-masters';
import type { ReleaseStepLogPage } from './release-steps.consumes';
import { logLines, NO_LOG, withPage } from './step-log';

const stored = releaseGoldenMasters.body<ReleaseStepLogPage>(
  'a mirrored release request whose build failed',
  'getReleaseRequestStepLog',
);

describe('step log', () => {
  it('adds a live page’s lines to what was read', () => {
    const first = withPage(NO_LOG, { text: 'one\n', next: 'a', truncated: true, source: 'LEASE' });
    const second = withPage(first, { text: 'two\n', next: 'b', truncated: false, source: 'LEASE' });
    expect(second).toEqual({
      text: 'one\ntwo\n',
      next: 'b',
      truncated: false,
      source: 'LEASE',
      status: 'loaded',
    });
    // A page that names no next place keeps the last one.
    expect(withPage(second, { text: '', next: '', truncated: false, source: 'LEASE' }).next).toBe(
      'b',
    );
  });

  it('puts the stored tail in place of what was read live', () => {
    const live = withPage(NO_LOG, { text: 'live\n', next: 'a', truncated: false, source: 'LEASE' });
    const ended = withPage(live, stored);
    expect(ended.text).toBe(stored.text);
    expect(ended.source).toBe('STORED');
  });

  it('splits the lines and shows each one’s time apart', () => {
    const lines = logLines(stored.text ?? '');
    expect(lines.map((line) => line.time)).toEqual(['00:00:00', '00:00:00']);
    expect(lines.map((line) => line.segments.map((segment) => segment.text).join(''))).toEqual([
      '> npm test',
      'Killed',
    ]);
    expect(logLines('no stamp')[0]).toMatchObject({ time: '', at: '' });
    expect(logLines('2026-01-01T10:11:12.123+02:00 x')[0].time).toBe('10:11:12');
  });
});
