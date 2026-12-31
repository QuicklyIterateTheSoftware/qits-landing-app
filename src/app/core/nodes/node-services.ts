import type { ChipTone } from '$ui/components/chip/chip';
import type {
  NodeSwarmRole,
  OrphanEntry,
  ServiceDetails,
  ServiceEntry,
  ServiceName,
  ServiceNetworkEntry,
  ServiceResultEntry,
  ServiceStanding,
  ServiceTaskEntry,
  SwarmEntry,
  SwarmMachine,
  SwarmState,
  TaskNodeEntry,
} from './nodes.consumes';

/**
 * The words of the swarm services (qits-5769), from nodes-control's answers (contract §16). Pure: the
 * pages and patterns only draw them.
 */

/** The consumer whose services are the platform's deployments. */
export const DEPLOYMENTS = 'qits-deployments';

/** What stands for a value that is not there: a service that is being taken over has few yet. */
export const NOTHING = '–';

/** A service's state as its chip's tone. After a rollback it is `running` too: see {@link outcomeTone}. */
const STATE_TONES: Readonly<Record<string, ChipTone>> = {
  running: 'ok',
  waiting: 'waiting',
  pulling: 'waiting',
  updating: 'waiting',
  ending: 'waiting',
  'rolling-back': 'failed',
  degraded: 'failed',
  gone: 'failed',
  'swarm-away': 'failed',
  stopped: 'neutral',
};

export function serviceTone(service: Pick<ServiceEntry, 'state'>): ChipTone {
  return STATE_TONES[service.state] ?? 'neutral';
}

const spoken = (word: string): string => word.replaceAll('-', ' ');

/** The state in words: `swarm away` with the state from before, which it most probably still has. */
export function serviceStateLabel(service: Pick<ServiceEntry, 'state' | 'lastState'>): string {
  return service.state === 'swarm-away' && service.lastState
    ? `swarm away (was ${spoken(service.lastState)})`
    : spoken(service.state);
}

/** What a service is called: its name in Docker, or its application until a takeover is done. */
export function serviceName(service: Pick<ServiceEntry, 'name' | 'application' | 'id'>): string {
  return service.name ?? service.application ?? service.id;
}

/**
 * `1 of 2`: how many tasks run, of those that are wanted. `– of 2` after a change, until the manager
 * reports how many run: that is not known then, and not 0.
 */
export function runningLabel(service: Pick<ServiceEntry, 'running' | 'replicas'>): string {
  return service.replicas === null
    ? NOTHING
    : `${service.running ?? NOTHING} of ${service.replicas}`;
}

/** The memory each task may use. A null one is no limit, once the definition (its image) is known. */
export function memoryLimitLabel(service: Pick<ServiceDetails, 'memoryMb' | 'image'>): string {
  if (service.memoryMb !== null) return `${service.memoryMb} MiB`;
  return service.image === null ? NOTHING : 'no limit';
}

/** A service’s live networks as reported by Docker, or none when live data is absent. */
export function serviceNetworks(
  service: Pick<ServiceDetails, 'live'>,
): readonly ServiceNetworkEntry[] {
  return service.live?.networks ?? [];
}

/**
 * Compact IP summary for a service row: up to two non-empty virtual addresses joined with `, `,
 * with ` +<n>` when more exist, or `null` when no address is assigned.
 */
export function serviceAddressesLabel(service: Pick<ServiceEntry, 'live'>): string | null {
  const addresses = serviceNetworks(service)
    .map(({ address }) => address?.trim())
    .filter((address): address is string => Boolean(address));
  if (!addresses.length) return null;
  if (addresses.length <= 2) return addresses.join(', ');
  return `${addresses[0]}, ${addresses[1]} +${addresses.length - 2}`;
}

/** Full `<name>: <address>` hover tooltip for a service’s assigned network addresses. */
export function serviceNetworksTitle(service: Pick<ServiceEntry, 'live'>): string {
  return serviceNetworks(service)
    .filter(({ address }) => Boolean(address?.trim()))
    .map(({ name, address }) => `${name?.trim() || 'unknown network'}: ${address!.trim()}`)
    .join(', ');
}

const OPERATIONS: Readonly<Record<string, string>> = {
  deploy: 'Deployment',
  restart: 'Restart',
  scale: 'Change of the number of tasks',
  takeover: 'Takeover',
};

/** What was done to the service. */
export function operationLabel(result: Pick<ServiceResultEntry, 'operation'>): string {
  return OPERATIONS[result.operation] ?? result.operation;
}

const OUTCOMES: Readonly<Record<string, { readonly label: string; readonly tone: ChipTone }>> = {
  pending: { label: 'under way', tone: 'waiting' },
  healthy: { label: 'healthy', tone: 'ok' },
  'rolled-back': { label: 'rolled back', tone: 'failed' },
  failed: { label: 'failed', tone: 'failed' },
  superseded: { label: 'overtaken by the next change', tone: 'neutral' },
};

/** How it went. */
export function outcomeLabel(result: Pick<ServiceResultEntry, 'outcome'>): string {
  return OUTCOMES[result.outcome]?.label ?? spoken(result.outcome);
}

/** Red for one that was rolled back or failed, although the service then runs its old version. */
export function outcomeTone(result: Pick<ServiceResultEntry, 'outcome'>): ChipTone {
  return OUTCOMES[result.outcome]?.tone ?? 'neutral';
}

/** Said of a change that replaced no task. */
export const KEPT = 'Nothing changed, the tasks ran on.';

const REASONS: Readonly<Record<string, string>> = {
  'image-missing': 'The registry does not have the image.',
  'registry-refused': 'The registry did not let the machine have the image.',
  'pull-failed': 'The image could not be downloaded.',
  'secrets-lost':
    'The values of its secrets are not there any more, so it has to be requested again.',
  'not-found': 'Something that it needs was not found.',
  refused: 'Docker refused it.',
  unhealthy: 'A new task did not get healthy.',
  timeout: 'It took too long.',
};

/** Why it did not work, in words; null when no known reason was given (`problem` may still say it). */
export function reasonLabel(result: Pick<ServiceResultEntry, 'reason'>): string | null {
  return result.reason === null ? null : (REASONS[result.reason] ?? null);
}

/** Whether a change of the service is not decided yet: the pages then read more often. */
export function isPending(service: {
  readonly result: Pick<ServiceResultEntry, 'outcome'> | null;
}): boolean {
  return service.result?.outcome === 'pending';
}

/** The machine a task is or was on: its node's name, else its host name. */
export function taskNodeLabel(node: TaskNodeEntry | null): string {
  if (!node) return 'nowhere yet';
  return node.target ?? node.hostname ?? 'a machine that left the swarm';
}

/** A task's state in Swarm's words, by colour. */
export function taskTone(task: Pick<ServiceTaskEntry, 'state'>): ChipTone {
  switch (task.state) {
    case 'running':
      return 'ok';
    case 'failed':
    case 'rejected':
    case 'orphaned':
      return 'failed';
    case 'complete':
    case 'shutdown':
    case 'remove':
      return 'neutral';
    default:
      return 'waiting';
  }
}

/**
 * Whether the service was taken over and has had no deployment since: its definition is not known then,
 * and nodes-control hides every value of its environment, as it cannot tell which ones are secret.
 */
export function isWithoutDefinition(service: Pick<ServiceDetails, 'image' | 'name'>): boolean {
  return service.name !== null && service.image === null;
}

/** A swarm's title: Docker names it by an id alone, so its acting manager says which one it is. */
export function swarmTitle(swarm: Pick<SwarmState, 'id' | 'actingManager'>): string {
  return swarm.actingManager ? `Swarm of ${swarm.actingManager.target}` : swarm.id;
}

/** `manager, ready`: a machine's part in the swarm and how it is, as Docker says it. */
export function machineLabel(
  machine: Pick<SwarmMachine, 'role' | 'state' | 'availability'>,
): string {
  const words = [machine.role, machine.state];
  if (machine.availability !== 'active') words.push(machine.availability);
  return words.join(', ');
}

/** One block of the Services page. */
export interface SwarmBlock {
  readonly id: string;
  /** Undefined for services whose swarm no node is in any more. */
  readonly swarm: SwarmEntry | undefined;
  readonly services: readonly ServiceEntry[];
  /** How many services of it nobody has requested any more. */
  readonly orphans: number;
}

/** Whether `orphan` is a service of the swarm that `manager` acts for. */
const isServiceOf = (orphan: OrphanEntry, manager: string | undefined): boolean =>
  orphan.kind === 'service' && orphan.node.target === manager;

/**
 * The blocks: one for each swarm, in the service's order, then one for each swarm that only services
 * name, so that none is left out.
 */
export function swarmBlocks(
  swarms: readonly SwarmEntry[],
  services: readonly ServiceEntry[],
  orphans: readonly OrphanEntry[],
): readonly SwarmBlock[] {
  const known = new Set(swarms.map(({ id }) => id));
  const others = new Set(services.map(({ swarm }) => swarm).filter((id) => !known.has(id)));
  const inSwarm = (id: string) => services.filter(({ swarm }) => swarm === id);
  return [
    ...swarms.map((swarm) => ({
      id: swarm.id,
      swarm,
      services: inSwarm(swarm.id),
      orphans: orphans.filter((orphan) => isServiceOf(orphan, swarm.actingManager?.target)).length,
    })),
    ...[...others].map((id) => ({ id, swarm: undefined, services: inSwarm(id), orphans: 0 })),
  ];
}

/** Whether a node's Docker is in a swarm. */
export function isInSwarm(role: string): boolean {
  return role === 'manager' || role === 'worker';
}

/** Whether `target` is the acting manager or one of the machines of `swarm`. */
export function swarmHasNode(
  swarm: Pick<SwarmEntry, 'actingManager' | 'nodes'>,
  target: string,
): boolean {
  return (
    swarm.actingManager?.target === target ||
    swarm.nodes.some((machine) => machine.node?.target === target)
  );
}

/**
 * The nodes that say they are in a swarm while no swarm has them: their agent is too old to report it,
 * or no manager of that swarm is a node here.
 */
export function unreportedNodes(
  nodes: readonly NodeSwarmRole[],
  swarms: readonly SwarmEntry[],
): readonly NodeSwarmRole[] {
  const reported = new Set(swarms.flatMap(({ nodes }) => nodes.map(({ node }) => node?.target)));
  return nodes.filter(
    ({ target, capabilities }) => isInSwarm(capabilities.dockerSwarm) && !reported.has(target),
  );
}

/**
 * The services that qits-deployments runs through nodes-control, by their name in Docker: how the
 * pages of a deployment and of a component find theirs. While a service moves to another swarm two
 * have its name: the one that is to run counts.
 */
export function deployedByName<T extends ServiceName>(
  services: readonly T[],
): ReadonlyMap<string, T> {
  const byName = new Map<string, T>();
  for (const service of services) {
    const { consumer, name, wanted } = service;
    if (consumer !== DEPLOYMENTS || name === null) continue;
    if (wanted === 'running' || !byName.has(name)) byName.set(name, service);
  }
  return byName;
}

/** The ids of {@link deployedByName}, which address their pages. */
export function serviceIds(services: readonly ServiceName[]): ReadonlyMap<string, string> {
  return new Map([...deployedByName(services)].map(([name, { id }]) => [name, id]));
}

/** How a service is, as a component's tile shows it. */
export interface ServiceChip {
  readonly label: string;
  readonly tone: ChipTone;
}

/**
 * A service's state in one or two words for a component's tile (qits-5959), such as `Running` or
 * `Swarm away`. `Down` is one that has too few tasks and not even one.
 */
export function serviceChip(service: Pick<ServiceStanding, 'state' | 'running'>): ServiceChip {
  const { state, running } = service;
  const words = state === 'degraded' && running === 0 ? 'down' : spoken(state);
  return { label: words.charAt(0).toUpperCase() + words.slice(1), tone: serviceTone(service) };
}

/** Whether the swarm of an orphaned service is away, so that its removal waits for the manager. */
export function waitsForManager(orphan: OrphanEntry, swarms: readonly SwarmState[]): boolean {
  return (
    orphan.state === 'removing' &&
    swarms.some(({ actingManager, away }) => away && isServiceOf(orphan, actingManager?.target))
  );
}
