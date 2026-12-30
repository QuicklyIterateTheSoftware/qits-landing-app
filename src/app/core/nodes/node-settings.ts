import type { AllowedPort, PublicAddress } from '../../api/nodes';
import { endpoint } from './node-links';

/**
 * What the Nodes pages' forms offer and send (qits-5015): the limits of nodes-control's contract,
 * and the two lists a person types on one line.
 */

/** The memory limit of a node's agent, in MB. */
export const MEMORY = { min: 64, max: 4096, standard: 128 } as const;

/** Default mTLS management port for a public-endpoint node (qits-5995). */
export const PUBLIC_ENDPOINT_PORT = 8443;

/** A name of a node: a DNS label, and no UUID, which would read as an id (nodes-control's contract §25). */
const NAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Why a new node cannot be called `name`; null when it can. Whether another has it, the service knows. */
export function nameProblem(name: string): string | null {
  if (!name) return 'Give the machine a name.';
  if (name.length > 63) return 'A name has 63 characters at most.';
  if (UUID.test(name)) return 'A name cannot look like an id.';
  return NAME.test(name)
    ? null
    : 'A name has only small letters, digits and hyphens, with no hyphen at its start or end.';
}

/**
 * How much memory of a node containers may use, in MiB (nodes-64). Without the setting, the machine
 * keeps `kept` for itself.
 */
export const USABLE_MEMORY = { min: 1, max: 16_777_216, kept: 2048 } as const;

/** A join token's lifetimes; the service takes 5 minutes to a day. */
export const LIFETIMES: readonly { readonly minutes: number; readonly label: string }[] = [
  { minutes: 15, label: '15 minutes' },
  { minutes: 60, label: '1 hour' },
  { minutes: 240, label: '4 hours' },
  { minutes: 1440, label: '1 day' },
];
export const LIFETIME = 60;

/** The whole number `text` holds when it is within `min` and `max`, else null. */
export function wholeNumber(text: string, min: number, max: number): number | null {
  const digits = text.trim();
  if (!/^\d{1,8}$/.test(digits)) return null;
  const value = Number(digits);
  return value >= min && value <= max ? value : null;
}

export const memoryOf = (text: string) => wholeNumber(text, MEMORY.min, MEMORY.max);
export const usableMemoryOf = (text: string) =>
  wholeNumber(text, USABLE_MEMORY.min, USABLE_MEMORY.max);
export const portOf = (text: string) => wholeNumber(text, 1, 65535);

/** What a typed list holds, or why it cannot be read. */
export type Typed<T> = { readonly value: readonly T[] } | { readonly problem: string };

/** The entries of a line, separated by commas or spaces. */
const entries = (line: string) => line.split(/[\s,]+/).filter(Boolean);

/** Allowed ports, as `tcp/22, udp/53`. */
export function parsePorts(line: string): Typed<AllowedPort> {
  const value: AllowedPort[] = [];
  for (const entry of entries(line)) {
    const [, protocol, digits] = /^(tcp|udp)\/(\d+)$/i.exec(entry) ?? [];
    const port = digits ? portOf(digits) : null;
    if (port === null) return { problem: `“${entry}” is no port. Write it as tcp/22 or udp/53.` };
    value.push({ protocol: protocol.toLowerCase() as AllowedPort['protocol'], port });
  }
  return { value };
}

export const portsLine = (ports: readonly AllowedPort[]) =>
  ports.map(({ protocol, port }) => `${protocol}/${port}`).join(', ');

/** Public addresses, as `203.0.113.7:27812, [2001:db8::7]:27812`. The service checks the address. */
export function parseAddresses(line: string): Typed<PublicAddress> {
  const value: PublicAddress[] = [];
  for (const entry of entries(line)) {
    const [, six, four, digits] = /^(?:\[([0-9a-f:.]+)\]|([^\s:[\]]+)):(\d+)$/i.exec(entry) ?? [];
    const port = digits ? portOf(digits) : null;
    if (port === null) {
      return { problem: `“${entry}” is no address with a port. Write it as 203.0.113.7:27812.` };
    }
    value.push({ address: six ?? four, port });
  }
  return { value };
}

export const addressesLine = (addresses: readonly PublicAddress[]) =>
  addresses.map(({ address, port }) => endpoint(address, port)).join(', ');

/** 1 to 8 public IPv4 addresses for a public-endpoint node (qits-5995). */
export function parsePublicIpv4Addresses(line: string): Typed<string> {
  const list = entries(line);
  if (list.length === 0) return { problem: 'Give at least one public IPv4 address.' };
  if (list.length > 8) return { problem: 'At most 8 public IPv4 addresses may be given.' };
  for (const entry of list) {
    const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(entry);
    const valid = match !== null && match.slice(1).every((octet) => Number(octet) <= 255);
    if (!valid) {
      return { problem: `“${entry}” is no IPv4 address. Write it as 203.0.113.10.` };
    }
  }
  return { value: list };
}
