import { describe, expect, it } from 'vitest';
import type { DeviceEntry } from '$core/nodes/nodes.consumes';
import { devicesOf, removalLeft, removalOf, withoutDns } from './devices';

function entry(overrides: Partial<DeviceEntry> = {}): DeviceEntry {
  return {
    id: 'dev-1',
    name: 'pixel-8-pro',
    owner: 'sub-1',
    address: '100.99.0.1',
    managed: true,
    createdAt: '2026-12-20T10:00:00Z',
    lastSeenAt: '2026-12-30T02:12:29Z',
    removedAt: null,
    ...overrides,
  };
}

describe('devices helpers', () => {
  it('sorts devices newest first and flags removed ones', () => {
    const devices = devicesOf([
      entry({
        id: 'old',
        name: 'old',
        createdAt: '2026-12-10T00:00:00Z',
        removedAt: '2026-12-11T00:00:00Z',
      }),
      entry({ id: 'new', name: 'new', createdAt: '2026-12-25T00:00:00Z' }),
    ]);
    expect(devices.map((d) => [d.id, d.removed])).toEqual([
      ['new', false],
      ['old', true],
    ]);
  });

  it('describes removal for managed and unmanaged devices', () => {
    const [managed, manual] = devicesOf([
      entry({ name: 'phone', managed: true }),
      entry({ id: 'dev-2', name: 'laptop', managed: false }),
    ]);
    expect(removalOf(managed)).toContain('phone is signed out');
    expect(removalOf(manual)).not.toContain('signed out');
  });

  it('reports removal outcomes', () => {
    const [device] = devicesOf([entry()]);
    expect(removalLeft(device, 'out')).toBeNull();
    expect(removalLeft(device, 'absent')).toBeNull();
    expect(removalLeft(device, { why: 'forbidden', status: 403 })).toEqual({
      text: 'pixel-8-pro was not removed. forbidden',
      again: false,
    });
    expect(removalLeft(device, { why: 'The service is unreachable.', status: undefined })).toEqual({
      text: 'pixel-8-pro may not be removed. The service is unreachable.',
      again: true,
    });
  });

  it('strips DNS line from WireGuard config', () => {
    const config = '[Interface]\nPrivateKey = k\nDNS = 100.99.0.1\nAddress = 100.99.0.2/32\n';
    expect(withoutDns(config)).toBe('[Interface]\nPrivateKey = k\nAddress = 100.99.0.2/32\n');
  });
});
