import {
  browserZone,
  instantOf,
  scheduleDays,
  scheduleValid,
  scheduleWindow,
  shortDay,
  WEEK_DAYS,
} from './schedule';

describe('schedule helpers', () => {
  it('lists all seven days in week order and shortens each to three letters', () => {
    expect(WEEK_DAYS).toEqual([
      'MONDAY',
      'TUESDAY',
      'WEDNESDAY',
      'THURSDAY',
      'FRIDAY',
      'SATURDAY',
      'SUNDAY',
    ]);
    expect(shortDay('MONDAY')).toBe('Mon');
    expect(shortDay('SATURDAY')).toBe('Sat');
    expect(shortDay('ab')).toBe('ab');
  });

  it('says a schedule’s days, or Every day when empty or all seven', () => {
    expect(scheduleDays([])).toBe('Every day');
    expect(scheduleDays(null)).toBe('Every day');
    expect(scheduleDays(WEEK_DAYS)).toBe('Every day');
    expect(scheduleDays(['SATURDAY'])).toBe('Sat');
    expect(scheduleDays(['MONDAY', 'FRIDAY'])).toBe('Mon, Fri');
  });

  it('says a schedule’s window and zone, marking next-day and whole-day spans', () => {
    expect(scheduleWindow({ start: '22:00', end: '06:00', zone: 'Europe/Berlin' })).toBe(
      '22:00–06:00 (next day) Europe/Berlin',
    );
    expect(scheduleWindow({ start: '08:00', end: '08:00', zone: 'UTC' })).toBe(
      '08:00–08:00 (whole day) UTC',
    );
    expect(scheduleWindow({ start: '08:00', end: '12:00', zone: 'UTC' })).toBe('08:00–12:00 UTC');
  });

  it('parses a datetime-local string into an ISO instant, or undefined when unreadable', () => {
    expect(instantOf('')).toBeUndefined();
    expect(instantOf('   ')).toBeUndefined();
    expect(instantOf('not a time')).toBeUndefined();
    expect(instantOf('2099-01-01T00:00')).toBe(new Date('2099-01-01T00:00').toISOString());
  });

  it('returns a non-empty IANA time zone from the browser', () => {
    expect(browserZone().length).toBeGreaterThan(0);
  });

  it('validates HH:mm start/end times and a non-empty zone', () => {
    expect(scheduleValid({ start: '22:00', end: '06:00', zone: 'Europe/Berlin' })).toBe(true);
    expect(scheduleValid({ start: '25:00', end: '06:00', zone: 'Europe/Berlin' })).toBe(false);
    expect(scheduleValid({ start: '22:00', end: '6:00', zone: 'Europe/Berlin' })).toBe(false);
    expect(scheduleValid({ start: '22:00', end: '06:00', zone: '  ' })).toBe(false);
  });
});
