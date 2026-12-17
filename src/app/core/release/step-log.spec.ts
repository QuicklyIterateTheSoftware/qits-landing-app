import { releaseGoldenMasters } from '../../../testing/golden-masters';
import type { ReleaseStepLogPage } from './release-steps.consumes';
import { logLines, NO_LOG, plainLog, shownLines, withPage, type StepLogState } from './step-log';

const stored = releaseGoldenMasters.body<ReleaseStepLogPage>(
  'a mirrored release request whose build failed',
  'getReleaseRequestStepLog',
);

/** A page of the log, LEASE unless said otherwise. */
const page = (text: string, more: Partial<ReleaseStepLogPage> = {}): ReleaseStepLogPage => ({
  text,
  next: '',
  truncated: false,
  source: 'LEASE',
  cut: false,
  ...more,
});

/** Each shown line's text, its time and colours left out. */
const texts = (state: StepLogState) =>
  shownLines(state).map((line) => line.segments.map((segment) => segment.text).join(''));

describe('step log', () => {
  it('adds a live page’s whole lines to what was read, and keeps where the next page starts', () => {
    const first = withPage(NO_LOG, page('one\n', { next: 'a', truncated: true }));
    const second = withPage(first, page('two\n', { next: 'b' }));
    expect(texts(second)).toEqual(['one', 'two']);
    expect(second).toMatchObject({
      next: 'b',
      truncated: false,
      source: 'LEASE',
      status: 'loaded',
    });
    // A page that names no next place keeps the last one.
    expect(withPage(second, page('')).next).toBe('b');
  });

  it('holds the start of a line until its end comes, and parses each line once', () => {
    const first = withPage(NO_LOG, page('one\ntw', { next: 'a' }));
    expect(first.lines.map((line) => line.key)).toEqual([0]);
    expect(first.partial).toBe('tw');
    // The line still being written is shown, last.
    expect(texts(first)).toEqual(['one', 'tw']);
    const second = withPage(first, page('o\nthree\n', { next: 'b' }));
    expect(texts(second)).toEqual(['one', 'two', 'three']);
    expect(second.partial).toBe('');
    // The lines read before are the same objects: nothing is parsed again.
    expect(second.lines[0]).toBe(first.lines[0]);
    expect(second.lines.map((line) => line.key)).toEqual([0, 1, 2]);
  });

  it('puts the stored log in place of what was read live, then adds its later pages', () => {
    const live = withPage(NO_LOG, page('live\n', { next: '120' }));
    const ended = withPage(live, { ...stored, truncated: true, next: 'stored:40' });
    expect(texts(ended)).toEqual(['> npm test', 'Killed']);
    expect(ended).toMatchObject({ source: 'STORED', next: 'stored:40', truncated: true });
    const rest = withPage(
      ended,
      page('2026-01-01T00:00:01Z exit 137\n', { source: 'STORED', cut: true }),
    );
    expect(texts(rest)).toEqual(['> npm test', 'Killed', 'exit 137']);
    expect(rest).toMatchObject({ truncated: false, cut: true, next: 'stored:40' });
  });

  it('says a live page is never cut', () => {
    expect(withPage(NO_LOG, page('x\n', { cut: true })).cut).toBe(false);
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

  it('gives the log as plain text, its stamps kept and its colours taken out', () => {
    const state = withPage(
      NO_LOG,
      page('2026-01-01T00:00:00Z \u001b[31mred\u001b[0m\nplain\n\u001b[1mbold', { next: 'a' }),
    );
    expect(plainLog(state)).toBe('2026-01-01T00:00:00Z red\nplain\nbold');
  });
});
