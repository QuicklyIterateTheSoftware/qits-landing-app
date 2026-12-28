import type { DeviceEntry } from '$core/nodes/nodes.consumes';
import { networkAccessGoldenMaster, nodesGoldenMaster } from '../../../testing/golden-masters';
import { devicesOf, removalOf, withoutDns } from './devices';
import type { PeerEntry } from './peers.consumes';

// The recorded device of each network; both recordings froze the same id.
const old = networkAccessGoldenMaster<PeerEntry>(
  'a device peer behind an announced private edge',
  'getPeer',
);
const now = nodesGoldenMaster<DeviceEntry>(
  'a device of a person, asked by the person',
  'removeDevice',
);
const active: DeviceEntry = { ...now, removedAt: null };
const ended: PeerEntry = { ...old, status: 'REVOKED' };
const node: PeerEntry = { ...old, id: 'n', kind: 'NODE', management: 'PLATFORM' };

describe('devicesOf', () => {
  it('shows a device that both networks have once, as in the new one', () => {
    for (const peer of [old, ended]) {
      const devices = devicesOf([peer], [active]);
      expect(devices).toHaveLength(1);
      expect(devices[0]).toMatchObject({ name: 'phone', network: 'new', removed: false, peer });
    }
  });

  it('keeps a device that only the old VPN still lets in', () => {
    expect(devicesOf([old], [now])).toMatchObject([
      { name: 'laptop', network: 'old', removed: false },
    ]);
  });

  it('calls a device removed once no network has it', () => {
    expect(devicesOf([ended], [])).toMatchObject([{ network: 'old', removed: true }]);
    expect(devicesOf([ended], [now])).toMatchObject([{ network: 'new', removed: true }]);
  });

  it('leaves the machines of the platform out, and has the newest first', () => {
    const newer = { ...active, id: 'newer', createdAt: '2026-02-01T00:00:00Z' };
    expect(devicesOf([node, old], [newer]).map(({ id }) => id)).toEqual(['newer', old.id]);
  });
});

describe('removalOf', () => {
  const said = (peers: PeerEntry[], entries: DeviceEntry[]) =>
    removalOf(devicesOf(peers, entries)[0]);

  it('says that a phone is signed out, and only of what can be one', () => {
    expect(said([], [{ ...active, managed: true }])).toBe(
      'phone goes offline within seconds, its key never gets in again, and the phone is signed out.',
    );
    expect(said([{ ...old, management: 'CLIENT' }], [])).toBe(
      'laptop goes offline within seconds, its key never gets in again, and if it is a phone, it is signed out.',
    );
    const plain = 'goes offline within seconds, and its key never gets in again.';
    expect(said([{ ...old, management: 'MANUAL' }], [])).toBe(`laptop ${plain}`);
    expect(said([], [{ ...active, managed: false }])).toBe(`phone ${plain}`);
  });
});

describe('withoutDns', () => {
  it('drops the DNS line and nothing else', () => {
    const { config } = nodesGoldenMaster<{ config: string }>(
      'an entrance for devices, asked by the person',
      'getDeviceConnection',
    );
    expect(config).toContain('DNS = 10.231.64.1\n');
    expect(withoutDns(config)).toBe(config.replace('DNS = 10.231.64.1\n', ''));
  });
});
