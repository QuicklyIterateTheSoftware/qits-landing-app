import type { DeviceEntry } from '$core/nodes/nodes.consumes';
import { networkAccessGoldenMaster, nodesGoldenMaster } from '../../../testing/golden-masters';
import { devicesOf, type RemovalAnswer, removalLeft, removalOf, withoutDns } from './devices';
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

  it('does not call a phone removed whose old entry ended with its move', () => {
    const moved = { ...ended, revokeReason: 'MOVED' };
    expect(devicesOf([moved], [])).toMatchObject([{ removed: false, moved: true }]);
    expect(devicesOf([moved], [active])).toMatchObject([
      { network: 'new', removed: false, moved: false },
    ]);
    expect(devicesOf([moved], [now])).toMatchObject([
      { network: 'new', removed: true, moved: false },
    ]);
    expect(devicesOf([{ ...ended, revokeReason: 'REVOKED' }], [])).toMatchObject([
      { removed: true, moved: false },
    ]);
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
    expect(said([{ ...ended, revokeReason: 'MOVED' }], [])).toContain('the phone is signed out.');
    expect(said([{ ...old, management: 'CLIENT' }], [])).toBe(
      'laptop goes offline within seconds, its key never gets in again, and if it is a phone, it is signed out.',
    );
    const plain = 'goes offline within seconds, and its key never gets in again.';
    expect(said([{ ...old, management: 'MANUAL' }], [])).toBe(`laptop ${plain}`);
    expect(said([], [{ ...active, managed: false }])).toBe(`phone ${plain}`);
  });
});

describe('removalLeft', () => {
  const left = (
    peers: PeerEntry[],
    entries: DeviceEntry[],
    inOld: RemovalAnswer,
    inNew: RemovalAnswer,
  ) => removalLeft(devicesOf(peers, entries)[0], inOld, inNew);
  const refused = { why: 'No.', status: 409 };
  const silent = { why: 'Away.', status: undefined };
  const forbidden = { why: 'Forbidden.', status: 403 };
  const moved = { ...ended, revokeReason: 'MOVED' };

  it('is nothing once both have it out, or never had it', () => {
    expect(left([old], [active], 'out', 'out')).toBeNull();
    expect(left([old], [], 'out', 'absent')).toBeNull();
    expect(left([old], [], 'out', null)).toBeNull();
  });

  it('says "still" only of a network that has it and refused', () => {
    expect(left([old], [active], refused, 'out')).toEqual({
      text: 'phone is not removed everywhere. The old VPN still lets it in: No.',
      again: true,
    });
    expect(left([old], [active], silent, 'out')?.text).toBe(
      'phone may not be removed everywhere. The old VPN may still let it in: Away.',
    );
    expect(left([], [active], refused, 'out')?.text).toContain('The old VPN may still let it in');
    expect(left([old], [], 'out', refused)?.text).toContain('The new network may still let it in');
    expect(left([old], [active], 'out', refused)?.text).toContain('The new network still lets');
  });

  it('knows nothing of the old VPN from a 403 without its list', () => {
    expect(left([], [active], forbidden, 'out')).toEqual({
      text:
        'phone is out of the new network. If it is in the old VPN too, an administrator has to ' +
        'remove it there: you cannot see that here.',
      again: false,
    });
    expect(left([], [active], forbidden, silent)).toMatchObject({ again: true });
    expect(left([old], [active], forbidden, 'out')).toMatchObject({ again: false });
  });

  it('does not count a refusal where the device was out already', () => {
    expect(left([moved], [active], silent, 'out')).toBeNull();
    expect(left([old], [now], 'out', silent)).toBeNull();
    // For who does not see it at the nodes, ending the old entry is the only way.
    expect(left([moved], [], silent, 'absent')).toEqual({
      text: 'laptop may not be removed everywhere. The new network may still let it in: Away.',
      again: true,
    });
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
