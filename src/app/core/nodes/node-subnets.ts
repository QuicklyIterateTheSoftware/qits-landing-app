import { QitsApiError } from '@qits/angular';
import type { NodeSubnetsEntry, SubnetConflictEntry, SubnetUseEntry } from './nodes.consumes';

/** The Docker subnets of the nodes in words, and what a page may do with them (qits-5336). */

/** The last switch of a node to a swarm. */
type Switch = NonNullable<NodeSubnetsEntry['switch']>;

/** What is typed for a swarm of a node, as the service takes it. */
export interface SwarmSubnetInput {
  readonly subnet: string;
  readonly networkSize: number;
}

/** A network's prefix length when the size is left empty, as the service has it. */
const DEFAULT_NETWORK_SIZE = 24;

/** The subnets of the node's swarm; "no swarm" only when it is known to be in none. */
export function swarmSubnetLabel(entry: NodeSubnetsEntry | undefined): string {
  if (!entry || entry.state === 'missing') return 'not known';
  if (entry.swarm) return entry.swarm.subnets?.join(', ') || 'not known';
  const none =
    entry.swarmState === 'inactive' || (entry.swarmState === null && entry.state === 'current');
  return none ? 'no swarm' : 'not known';
}

/** One use of a subnet, as `10.0.0.0/8 of the swarm of workstation`. */
export function describeUse(use: SubnetUseEntry): string {
  const nodes = use.nodes.map(({ target }) => target).join(', ');
  const of = nodes ? ` of ${nodes}` : '';
  const name = use.name ? ` ${use.name}` : '';
  const what = (): string => {
    switch (use.kind as string) {
      case 'swarm':
        return `of the swarm${of}`;
      case 'new-swarm':
        return `of the new swarm${of}`;
      case 'setting':
        return nodes ? `saved for ${nodes}` : 'saved';
      case 'network':
        return `of the Docker network${name}${of}`;
      case 'local-network':
        return `of the local network${name}${of}`;
      case 'vpn':
        return `of the VPN${name}`;
      default:
        // A new kind of the service's (contract §18.4): shown as it is.
        return `${use.kind}${name}${of}`;
    }
  };
  return `${use.subnet} ${what()}`;
}

/** Both sides of a conflict in one line. */
export const describeConflict = ({ first, second }: SubnetConflictEntry): string =>
  `${describeUse(first)} overlaps with ${describeUse(second)}`;

/** The conflicts that name the node `target` on either side. */
export const conflictsOf = (
  target: string,
  conflicts: readonly SubnetConflictEntry[],
): readonly SubnetConflictEntry[] =>
  conflicts.filter(({ first, second }) =>
    [...first.nodes, ...second.nodes].some((node) => node.target === target),
  );

/**
 * A typed subnet and network size, the size 24 when left empty. Only the form is checked here: the
 * service keeps the finer rules, and its refusal (400) says them.
 */
export function parseSwarmSubnet(
  subnet: string,
  networkSize: string,
): { readonly value: SwarmSubnetInput } | { readonly problem: string } {
  const prefix = subnet.trim();
  if (!/^(\d{1,3}\.){3}\d{1,3}\/\d{1,2}$/.test(prefix)) {
    return { problem: `“${prefix}” is no subnet. Write it as 172.16.0.0/20.` };
  }
  const size = networkSize.trim();
  if (size && !/^\d+$/.test(size)) {
    return { problem: `“${size}” is no network size. Write it as 24.` };
  }
  return { value: { subnet: prefix, networkSize: size ? Number(size) : DEFAULT_NETWORK_SIZE } };
}

/** What has become of a switch. */
export function switchLabel({ state, problem }: Switch): string {
  switch (state as string) {
    case 'requested':
      return 'Requested: its agent does it within seconds.';
    case 'running':
      return 'Under way.';
    case 'done':
      return 'Done: it manages its own swarm now.';
    case 'failed':
      return `Failed: ${problem ?? 'not known'}`;
    default:
      return state;
  }
}

/**
 * Why "Switch to swarm" cannot be pressed for the node, or null. The service refuses more than this
 * knows (the platform's machine, other nodes' reports), and says so when pressed.
 */
export function switchBlocker(entry: NodeSubnetsEntry | undefined): string | null {
  if (!entry || entry.state === 'missing') return 'Its agent has not reported its subnets.';
  const { swarm, swarmState, setting, settingConflicts } = entry;
  if (swarm || swarmState === 'active') return 'It is in a swarm already.';
  if (swarmState === null) return 'It has no Docker that answers.';
  if (swarmState !== 'inactive') return `Docker reports its swarm as ${swarmState}.`;
  const state: string | undefined = entry.switch?.state;
  if (state === 'requested' || state === 'running') return 'A switch is under way.';
  if (!setting) return 'Save a subnet first.';
  return settingConflicts.length ? 'The saved subnet overlaps with others.' : null;
}

/** The conflicts of a switch refused as `subnet-conflict`; none for any other error. */
export function refusedConflicts(error: unknown): readonly SubnetConflictEntry[] {
  if (!(error instanceof QitsApiError)) return [];
  const body = error.error as { code?: string; conflicts?: SubnetConflictEntry[] } | null;
  return body?.code === 'subnet-conflict' ? (body.conflicts ?? []) : [];
}
