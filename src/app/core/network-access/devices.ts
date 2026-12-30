import type { DeviceEntry } from '$core/nodes/nodes.consumes';

/**
 * The Network access page's list of devices (`nodes-control-goservice`): phones, laptops and
 * WireGuard clients.
 */
export interface Device {
  readonly id: string;
  readonly name: string;
  /** The subject of the person it belongs to. */
  readonly owner: string;
  readonly address: string;
  readonly createdAt: string | undefined;
  /** Its entry in nodes-control, removed or not. */
  readonly entry: DeviceEntry;
  /** Whether the device has been removed. */
  readonly removed: boolean;
}

/** The devices of the network, newest first. */
export function devicesOf(entries: readonly DeviceEntry[]): readonly Device[] {
  return entries
    .map((entry): Device => ({
      id: entry.id,
      name: entry.name,
      owner: entry.owner,
      address: entry.address,
      createdAt: entry.createdAt,
      entry,
      removed: !!entry.removedAt,
    }))
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

/** What Remove does, in one sentence. Only the qits app signs in on its device. */
export function removalOf(device: Device): string {
  const gone = `${device.name} goes offline within seconds`;
  const key = 'its key never gets in again';
  if (device.entry.managed) return `${gone}, ${key}, and the phone is signed out.`;
  return `${gone}, and ${key}.`;
}

/** A network that did not take a device out: why, and the status of its answer (none: no answer). */
export interface Refusal {
  readonly why: string;
  readonly status: number | undefined;
}

/** What the network answered to a removal: it is out, it is not there, or a refusal. */
export type RemovalAnswer = 'out' | 'absent' | Refusal;

/** What a removal left open, for a person. */
export interface RemovalLeft {
  readonly text: string;
  /** Whether trying again can help. */
  readonly again: boolean;
}

/** What is not sure after the network was asked to take `device` out, or null when it is out. */
export function removalLeft(device: Device, now: RemovalAnswer): RemovalLeft | null {
  if (now === 'out' || now === 'absent' || device.entry.removedAt) return null;
  const known = now.status !== undefined && now.status >= 400 && now.status < 500;
  const lead = known ? `${device.name} was not removed.` : `${device.name} may not be removed.`;
  return {
    text: `${lead} ${now.why}`,
    again: now.status !== 403,
  };
}

/**
 * A WireGuard config without its `DNS` line: the device then keeps its own DNS for every name.
 */
export function withoutDns(config: string): string {
  return config.replace(/^DNS *=.*\r?\n?/gm, '');
}
