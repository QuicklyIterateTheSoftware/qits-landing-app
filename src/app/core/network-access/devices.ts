import type { DeviceEntry } from '$core/nodes/nodes.consumes';
import { managementOf } from './peers';
import type { PeerEntry } from './peers.consumes';

/**
 * The Network access page's one list of devices (qits-5348): phones, laptops and WireGuard clients
 * of the old VPN (qits-network-access) and of the new network (nodes-control). A phone that moved
 * keeps its id, so its two entries are one device.
 */
export interface Device {
  readonly id: string;
  readonly name: string;
  /** The subject of the person it belongs to. */
  readonly owner: string;
  readonly address: string;
  readonly createdAt: string | undefined;
  /** Its entry in the old VPN, ended or not. */
  readonly peer: PeerEntry | undefined;
  /** Its entry in the new network, removed or not. */
  readonly entry: DeviceEntry | undefined;
  /** Which of the two is shown, and that one. */
  readonly network: 'old' | 'new';
  readonly shown: PeerEntry | DeviceEntry;
  /** In no network any more. */
  readonly removed: boolean;
}

const isActive = (peer: PeerEntry | undefined): boolean => peer?.status === 'ACTIVE';

/**
 * The devices of both networks, newest first. One that is in the new network is shown with that
 * entry: its old one may have ended with the move, which is no removal. One that only the old VPN
 * still lets in is shown as there.
 */
export function devicesOf(
  peers: readonly PeerEntry[],
  entries: readonly DeviceEntry[],
): readonly Device[] {
  const old = new Map(
    peers
      .filter((peer) => managementOf(peer) !== 'PLATFORM')
      .map((peer) => [peer.id ?? '', peer] as const),
  );
  const moved = new Set(entries.map(({ id }) => id));
  const devices = [
    ...entries.map((entry) => {
      const peer = old.get(entry.id);
      return peer && entry.removedAt && isActive(peer) ? ofPeer(peer, entry) : ofEntry(entry, peer);
    }),
    ...[...old.values()].filter(({ id }) => !moved.has(id ?? '')).map((peer) => ofPeer(peer)),
  ];
  return devices.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

function ofPeer(peer: PeerEntry, entry?: DeviceEntry): Device {
  return {
    id: peer.id ?? '',
    name: peer.name ?? '',
    owner: peer.ownerUserId ?? '',
    address: peer.tunnelIp ?? '',
    createdAt: peer.createdAt,
    peer,
    entry,
    network: 'old',
    shown: peer,
    removed: !isActive(peer),
  };
}

function ofEntry(entry: DeviceEntry, peer: PeerEntry | undefined): Device {
  return {
    id: entry.id,
    name: entry.name,
    owner: entry.owner,
    address: entry.address,
    createdAt: entry.createdAt,
    peer,
    entry,
    network: 'new',
    shown: entry,
    removed: !!entry.removedAt,
  };
}

/**
 * What Remove does, in one sentence. Only the qits app signs in on its device: at the new network it
 * is the one that keeps its config itself; in the old VPN a computer with the CLI does so too.
 */
export function removalOf(device: Device): string {
  const gone = `${device.name} goes offline within seconds`;
  const key = 'its key never gets in again';
  if (device.entry?.managed) return `${gone}, ${key}, and the phone is signed out.`;
  if (device.peer && managementOf(device.peer) === 'CLIENT') {
    return `${gone}, ${key}, and if it is a phone, it is signed out.`;
  }
  return `${gone}, and ${key}.`;
}

/**
 * A WireGuard config without its `DNS` line: the device then keeps its own DNS for every name.
 */
export function withoutDns(config: string): string {
  return config.replace(/^DNS *=.*\r?\n?/gm, '');
}
