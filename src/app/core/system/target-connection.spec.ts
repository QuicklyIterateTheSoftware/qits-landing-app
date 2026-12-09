import { connectionChip, connectionLine, connectionStateOf } from './target-connection';

const NOW = Date.parse('2026-12-09T13:00:00Z');
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

describe('a target’s connection (qits-3630)', () => {
  it('reads a connected target: Connected, ok, since when and its runner', () => {
    const row = {
      connected: true,
      connectionState: 'CONNECTED',
      connectedSince: minutesAgo(5),
      runnerVersion: '2026.1209.1',
    };
    expect(connectionStateOf(row)).toBe('CONNECTED');
    expect(connectionChip(row)).toEqual({ label: 'Connected', tone: 'ok' });
    expect(connectionLine(row, NOW)).toBe('Connected since 5m ago · runner 2026.1209.1');
  });

  it('reads an upgrading target as Upgrading, not Disconnected, though it takes no new leases', () => {
    const row = {
      connected: false,
      connectionState: 'UPGRADING',
      upgradingFrom: '2026.1208.1',
      upgradingTo: '2026.1209.1',
      upgradingSince: minutesAgo(2),
      runnerVersion: '2026.1208.1',
      lastSeenAt: minutesAgo(0),
    };
    expect(connectionStateOf(row)).toBe('UPGRADING');
    expect(connectionChip(row)).toEqual({ label: 'Upgrading', tone: 'waiting' });
    expect(connectionLine(row, NOW)).toBe(
      'Upgrading runner from 2026.1208.1 to 2026.1209.1 since 2m ago · finishes its leases first, takes no new ones',
    );
  });

  it('says an upgrade without its versions or time as far as it is known', () => {
    expect(
      connectionLine({ connectionState: 'UPGRADING', runnerVersion: '2026.1208.1' }, NOW),
    ).toBe('Upgrading runner from 2026.1208.1 · finishes its leases first, takes no new ones');
    expect(connectionLine({ connectionState: 'UPGRADING', upgradingSince: null }, NOW)).toBe(
      'Upgrading runner · finishes its leases first, takes no new ones',
    );
  });

  it('reads a disconnected target: Disconnected, neutral, when last seen or never', () => {
    const row = {
      connected: false,
      connectionState: 'DISCONNECTED',
      lastSeenAt: minutesAgo(180),
      runnerVersion: '2026.1209.1',
    };
    expect(connectionStateOf(row)).toBe('DISCONNECTED');
    expect(connectionChip(row)).toEqual({ label: 'Disconnected', tone: 'neutral' });
    expect(connectionLine(row, NOW)).toBe('Last seen 3h ago · runner 2026.1209.1');
    expect(connectionLine({ connectionState: 'DISCONNECTED' }, NOW)).toBe('Never connected');
  });

  it('falls back to connected from a service that sends no connectionState', () => {
    expect(connectionStateOf({ connected: true })).toBe('CONNECTED');
    expect(connectionStateOf({ connected: false })).toBe('DISCONNECTED');
    expect(connectionStateOf({})).toBe('DISCONNECTED');
    expect(connectionStateOf({ connected: true, connectionState: null })).toBe('CONNECTED');
    expect(connectionStateOf({ connected: true, connectionState: 'SOMETHING_NEW' })).toBe(
      'CONNECTED',
    );
    expect(connectionChip({ connected: false })).toEqual({
      label: 'Disconnected',
      tone: 'neutral',
    });
  });
});
