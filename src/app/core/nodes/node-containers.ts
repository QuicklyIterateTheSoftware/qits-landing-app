import { formatBytes } from '$core/artifacts/artifact-listings';
import { utcMinute } from '$core/projects/release-requests';
import type { ChipTone } from '$ui/components/chip/chip';
import type { ContainerEntry, NodeDetails, OrphanEntry } from './nodes.consumes';

/**
 * The words of a node's capabilities, its containers and the orphans (qits-5341), from
 * nodes-control's answers (contract §14). Pure: the pages and patterns only draw them.
 */

/** One thing a node can or cannot do, for a chip, which puts "no" before it when it cannot. */
export interface Capability {
  readonly label: string;
  readonly on: boolean;
}

/** What the agent found out about a node's machine, one chip each. */
export function capabilityList(capabilities: NodeDetails['capabilities']): readonly Capability[] {
  const swarm = capabilities.dockerSwarm;
  return [
    { label: 'gateway', on: capabilities.gateway },
    { label: 'Docker', on: capabilities.docker },
    {
      label: swarm === 'manager' || swarm === 'worker' ? `swarm ${swarm}` : 'swarm',
      on: swarm === 'manager' || swarm === 'worker',
    },
    { label: 'KVM', on: capabilities.kvm },
  ];
}

/** What stands for an architecture that the agent has not reported yet. */
export const NOT_REPORTED = 'not reported yet';

/** The architecture of its Docker, or that it has not reported one. */
export function architectureLabel(capabilities: NodeDetails['capabilities']): string {
  return capabilities.architecture || NOT_REPORTED;
}

/** A container state's chip tone. */
const STATE_TONES: Readonly<Record<string, ChipTone>> = {
  running: 'ok',
  waiting: 'waiting',
  pulling: 'waiting',
  starting: 'waiting',
  restarting: 'waiting',
  stopping: 'waiting',
  ending: 'waiting',
  stopped: 'neutral',
  exited: 'neutral',
  failed: 'failed',
  gone: 'failed',
  'node-away': 'failed',
};

export function containerTone(container: Pick<ContainerEntry, 'state' | 'exitCode'>): ChipTone {
  if (container.state === 'exited' && container.exitCode !== null && container.exitCode !== 0) {
    return 'failed';
  }
  return STATE_TONES[container.state] ?? 'neutral';
}

/** The state in words: `node away` with the state from before, which it most probably still is. */
export function containerStateLabel(
  container: Pick<ContainerEntry, 'state' | 'lastState'>,
): string {
  if (container.state === 'node-away') {
    return container.lastState ? `node away (was ${container.lastState})` : 'node away';
  }
  return container.state;
}

/** Docker's health check, when the image has one; null without one. */
export function healthLabel(container: Pick<ContainerEntry, 'health'>): string | null {
  return container.health === 'none' ? null : container.health;
}

/** How it ended: its exit code and whether it ran out of memory; empty while nothing says so. */
export function endLabel(container: Pick<ContainerEntry, 'exitCode' | 'outOfMemory'>): string {
  const parts: string[] = [];
  if (container.exitCode !== null) parts.push(`exit ${container.exitCode}`);
  if (container.outOfMemory) parts.push('out of memory');
  return parts.join(', ');
}

/** `512 MiB of 2048 MiB`, or the limit alone while the use is not reported. */
export function containerMemory(
  container: Pick<ContainerEntry, 'memoryMb' | 'memoryUsedBytes'>,
): string {
  const limit = `${container.memoryMb} MiB`;
  if (container.memoryUsedBytes === null) return limit;
  return `${Math.round(container.memoryUsedBytes / 1024 / 1024)} MiB of ${limit}`;
}

/** Whether Start can bring it back: it was stopped, ended by itself, failed or is gone. */
export function canStart(container: Pick<ContainerEntry, 'state' | 'wanted'>): boolean {
  if (container.wanted === 'ended') return false;
  return ['stopped', 'exited', 'failed', 'gone'].includes(container.state);
}

/** Whether Stop applies: it is wanted running. A node that is away stops it once it is back. */
export function canStop(container: Pick<ContainerEntry, 'wanted'>): boolean {
  return container.wanted === 'running';
}

/** Whether it can still be given up: not while it is ending already. */
export function canGiveUp(container: Pick<ContainerEntry, 'wanted'>): boolean {
  return container.wanted !== 'ended';
}

/** When an orphan goes by itself: `never` for one that nobody is known to have given up. */
export function deleteAtLabel(orphan: Pick<OrphanEntry, 'deleteAt'>): string {
  return orphan.deleteAt === null ? 'never' : utcMinute(orphan.deleteAt);
}

/** An orphan's size, once it was measured (volumes only). */
export function orphanSize(orphan: Pick<OrphanEntry, 'sizeBytes'>): string {
  return orphan.sizeBytes === null ? '–' : formatBytes(orphan.sizeBytes);
}

/** An orphan's key in a list: a container and a volume may share an id on two nodes. */
export function orphanKey(orphan: Pick<OrphanEntry, 'kind' | 'id' | 'node'>): string {
  return `${orphan.node.target}/${orphan.kind}/${orphan.id}`;
}
