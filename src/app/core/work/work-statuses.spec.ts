import { BOARD_COLUMNS, formatWorkStatus } from './work-statuses';

describe('board columns', () => {
  it('lists the working statuses left to right, Ready for Dev first, each in its own colour', () => {
    expect(BOARD_COLUMNS.map((c) => c.status)).toEqual([
      'READY_FOR_DEV',
      'IMPLEMENTING',
      'IMPLEMENTED',
      'VERIFYING',
    ]);
    expect(new Set(BOARD_COLUMNS.map((c) => c.body)).size).toBe(4);
    expect(BOARD_COLUMNS[0].label).toBe('Ready for Dev');
  });
});

describe('formatWorkStatus', () => {
  it('lowercases statuses and leaves unblocked items plain', () => {
    expect(formatWorkStatus('REPORTED', false)).toBe('reported');
    expect(formatWorkStatus('READY_FOR_DEV', undefined)).toBe('ready_for_dev');
    expect(formatWorkStatus('IMPLEMENTING', null)).toBe('implementing');
  });

  it('appends (blocked) strictly when blocked is true', () => {
    expect(formatWorkStatus('REPORTED', true)).toBe('reported (blocked)');
    expect(formatWorkStatus('READY_FOR_DEV', true)).toBe('ready_for_dev (blocked)');
    expect(formatWorkStatus('VERIFIED', true)).toBe('verified (blocked)');
  });

  it('replaces underscores with spaces when words is set', () => {
    expect(formatWorkStatus('READY_FOR_DEV', false, { words: true })).toBe('ready for dev');
    expect(formatWorkStatus('READY_FOR_DEV', true, { words: true })).toBe(
      'ready for dev (blocked)',
    );
    expect(formatWorkStatus('IMPLEMENTING', true, { words: true })).toBe('implementing (blocked)');
  });

  it('returns an empty string when status is missing or blank', () => {
    expect(formatWorkStatus(undefined, true)).toBe('');
    expect(formatWorkStatus(null, true)).toBe('');
    expect(formatWorkStatus('  ', true)).toBe('');
  });
});
