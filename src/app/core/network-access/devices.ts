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
  /** Its old entry ended with the move, and its new one is not in the answers: unread, or not for the visitor. */
  readonly moved: boolean;
}

/** Why the clean-up of qits-network-access ends the old entry of a phone that moved. */
const MOVED = 'MOVED';

const isActive = (peer: PeerEntry | undefined): boolean => peer?.status === 'ACTIVE';

/**
 * The devices of both networks, newest first. One that is in the new network is shown with that
 * entry: its old one may have ended with the move, which is no removal. One that only the old VPN
 * still lets in is shown as there, and one whose old entry says that it moved is not removed.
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
    removed: !isActive(peer) && peer.revokeReason !== MOVED,
    moved: !entry && !isActive(peer) && peer.revokeReason === MOVED,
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
    moved: false,
  };
}

/**
 * What Remove does, in one sentence. Only the qits app signs in on its device: at the new network it
 * is the one that keeps its config itself; in the old VPN a computer with the CLI does so too.
 */
export function removalOf(device: Device): string {
  const gone = `${device.name} goes offline within seconds`;
  const key = 'its key never gets in again';
  // Only the app moves its phone.
  if (device.entry?.managed || device.moved) return `${gone}, ${key}, and the phone is signed out.`;
  if (device.peer && managementOf(device.peer) === 'CLIENT') {
    return `${gone}, ${key}, and if it is a phone, it is signed out.`;
  }
  return `${gone}, and ${key}.`;
}

/** A network that did not take a device out: why, and the status of its answer (none: no answer). */
export interface Refusal {
  readonly why: string;
  readonly status: number | undefined;
}

/** What a network answered to a removal: it is out, it is not there, a refusal; null: not asked. */
export type RemovalAnswer = 'out' | 'absent' | Refusal | null;

/** What a removal left open, for a person. */
export interface RemovalLeft {
  readonly text: string;
  /** Whether trying again can help. */
  readonly again: boolean;
}

/**
 * What is not sure after both networks were asked to take `device` out, or null when it is out. It
 * says "still" only of a network that is known to have the device and refused; one that gave no
 * answer may have done it.
 */
export function removalLeft(
  device: Device,
  old: RemovalAnswer,
  now: RemovalAnswer,
): RemovalLeft | null {
  const refused = (answer: RemovalAnswer) =>
    answer !== null && typeof answer === 'object' ? answer : null;
  const known = ({ status }: Refusal) => status !== undefined && status >= 400 && status < 500;
  const { peer, entry, name } = device;
  const inNew = entry?.removedAt ? null : refused(now);
  let inOld = refused(old);
  const sentences: string[] = [];
  let still = false;
  let unseen = false;
  const add = (network: string, refusal: Refusal, had: boolean) => {
    const sure = had && known(refusal);
    still ||= sure;
    sentences.push(`${network} ${sure ? 'still lets' : 'may still let'} it in: ${refusal.why}`);
  };
  if (inOld && peer && !isActive(peer)) {
    // Its old entry lets nothing in any more; ending it was the way to the new one.
    if (now !== 'out' && !inNew) add('The new network', inOld, false);
    else inOld = null;
  } else if (inOld && !peer && inOld.status === 403) {
    unseen = true;
    sentences.push(
      'If it is in the old VPN too, an administrator has to remove it there: you cannot see that here.',
    );
  } else if (inOld) add('The old VPN', inOld, !!peer);
  if (inNew) add('The new network', inNew, !!entry);
  if (sentences.length === 0) return null;
  const lead = still
    ? `${name} is not removed everywhere.`
    : unseen && !inNew
      ? `${name} is out of the new network.`
      : `${name} may not be removed everywhere.`;
  return {
    text: [lead, ...sentences].join(' '),
    again: [inOld, inNew].some((refusal) => refusal !== null && refusal.status !== 403),
  };
}

/**
 * A WireGuard config without its `DNS` line: the device then keeps its own DNS for every name.
 */
export function withoutDns(config: string): string {
  return config.replace(/^DNS *=.*\r?\n?/gm, '');
}
