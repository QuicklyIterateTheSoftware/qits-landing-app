import { nodesGoldenMaster } from '../../../testing/golden-masters';
import {
  isWithoutDefinition,
  machineLabel,
  outcomeTone,
  reasonLabel,
  runningLabel,
  serviceChip,
  serviceIds,
  serviceName,
  serviceStateLabel,
  serviceTone,
  swarmBlocks,
  swarmHasNode,
  swarmTitle,
  taskNodeLabel,
  taskTone,
  unreportedNodes,
  waitsForManager,
} from './node-services';
import type {
  NodeSwarmRole,
  OrphanEntry,
  ServiceDetails,
  ServiceEntry,
  SwarmEntry,
} from './nodes.consumes';

const NO_SERVICES = 'a swarm without services, asked by an admin';
const TAKEN_OVER = 'a service that was taken over, asked by an admin';
const TAKING_OVER = 'a service that is being taken over, asked by an admin';
const SERVICE_ORPHAN = 'a service that nobody requested, asked by an admin';

// The rows below are derived from recordings: each changes the fields that its test is about.
const [SWARM] = nodesGoldenMaster(NO_SERVICES, 'listSwarms') as SwarmEntry[];
const [SERVICE] = nodesGoldenMaster(TAKEN_OVER, 'listServices') as ServiceEntry[];
const [ORPHAN] = nodesGoldenMaster(SERVICE_ORPHAN, 'listOrphans') as OrphanEntry[];

describe('the words of the swarm services', () => {
  it.each([
    ['running', 'ok'],
    ['waiting', 'waiting'],
    ['pulling', 'waiting'],
    ['updating', 'waiting'],
    ['ending', 'waiting'],
    ['rolling-back', 'failed'],
    ['degraded', 'failed'],
    ['gone', 'failed'],
    ['swarm-away', 'failed'],
    ['stopped', 'neutral'],
  ] as const)('draws the state %s as %s', (state, tone) => {
    expect(serviceTone({ state })).toBe(tone);
  });

  it('says the state from before while the swarm is away', () => {
    expect(serviceStateLabel({ state: 'swarm-away', lastState: 'rolling-back' })).toBe(
      'swarm away (was rolling back)',
    );
    expect(serviceStateLabel({ state: 'swarm-away', lastState: null })).toBe('swarm away');
  });

  it.each([
    ['healthy', 'ok'],
    ['pending', 'waiting'],
    ['rolled-back', 'failed'],
    ['failed', 'failed'],
    ['superseded', 'neutral'],
  ] as const)('draws the result %s as %s', (outcome, tone) => {
    expect(outcomeTone({ outcome })).toBe(tone);
  });

  it('counts the running tasks of the wanted ones', () => {
    expect(runningLabel({ running: 1, replicas: 2 })).toBe('1 of 2');
    expect(runningLabel({ running: 0, replicas: 3 })).toBe('0 of 3');
    // Not known until the manager reports the change (qits-5893).
    expect(runningLabel({ running: null, replicas: 3 })).toBe('– of 3');
    expect(runningLabel({ running: null, replicas: null })).toBe('–');
  });

  it('says a known reason in words, and nothing of one it does not know', () => {
    expect(reasonLabel({ reason: 'image-missing' })).toBe('The registry does not have the image.');
    expect(reasonLabel({ reason: 'new-one' })).toBeNull();
    expect(reasonLabel({ reason: null })).toBeNull();
  });

  it('names a service that is being taken over by its application', () => {
    const taking = nodesGoldenMaster(TAKING_OVER, 'getService') as ServiceDetails;
    expect(taking.name).toBeNull();
    expect(serviceName(taking)).toBe(taking.application);
    expect(isWithoutDefinition(taking)).toBe(false);
    expect(isWithoutDefinition(SERVICE)).toBe(true);
  });

  it('names a swarm by its acting manager, or by its id without one', () => {
    expect(swarmTitle(SWARM)).toBe('Swarm of laptop');
    expect(swarmTitle({ ...SWARM, actingManager: null })).toBe(SWARM.id);
  });

  it('says a machine’s role and state, and its availability when it takes no tasks', () => {
    const machine = { role: 'worker', state: 'down', availability: 'drain' };
    expect(machineLabel(machine)).toBe('worker, down, drain');
    expect(machineLabel({ ...machine, availability: 'active' })).toBe('worker, down');
  });

  it('names a task’s machine as well as it can', () => {
    expect(taskNodeLabel({ target: 'laptop', hostname: 'laptop.example.org' })).toBe('laptop');
    expect(taskNodeLabel({ target: null, hostname: 'nas.example.org' })).toBe('nas.example.org');
    expect(taskNodeLabel(null)).toBe('nowhere yet');
    expect(taskTone({ state: 'rejected' })).toBe('failed');
    expect(taskTone({ state: 'preparing' })).toBe('waiting');
    expect(taskTone({ state: 'complete' })).toBe('neutral');
  });
});

describe('swarmBlocks', () => {
  const other: SwarmEntry = { ...SWARM, id: 'other', actingManager: { target: 'nas' } };

  it('puts each service and each orphaned service in its own swarm', () => {
    const blocks = swarmBlocks(
      [SWARM, other],
      [SERVICE, { ...SERVICE, id: 'b', swarm: 'other' }],
      [ORPHAN, { ...ORPHAN, id: 'v', kind: 'volume' }],
    );
    expect(blocks.map(({ id }) => id)).toEqual([SWARM.id, 'other']);
    expect(blocks.map(({ services }) => services.map(({ id }) => id))).toEqual([
      [SERVICE.id],
      ['b'],
    ]);
    expect(blocks.map(({ orphans }) => orphans)).toEqual([1, 0]);
  });

  it('leaves out no service whose swarm nobody is in any more', () => {
    const blocks = swarmBlocks([], [SERVICE], []);
    expect(blocks).toEqual([
      { id: SERVICE.swarm, swarm: undefined, services: [SERVICE], orphans: 0 },
    ]);
  });
});

describe('swarmHasNode', () => {
  it('matches the acting manager and worker members, and rejects non-members or null node refs', () => {
    const swarm: Pick<SwarmEntry, 'actingManager' | 'nodes'> = {
      actingManager: { target: 'mgr-1' },
      nodes: [
        {
          id: 'm1',
          hostname: 'mgr-1.local',
          role: 'manager',
          state: 'ready',
          availability: 'active',
          node: { target: 'mgr-1' },
        },
        {
          id: 'w1',
          hostname: 'worker-1.local',
          role: 'worker',
          state: 'ready',
          availability: 'active',
          node: { target: 'worker-1' },
        },
        {
          id: 'ghost',
          hostname: 'ghost.local',
          role: 'worker',
          state: 'down',
          availability: 'active',
          node: null,
        },
      ],
    };
    expect(swarmHasNode(swarm, 'mgr-1')).toBe(true);
    expect(swarmHasNode(swarm, 'worker-1')).toBe(true);
    expect(swarmHasNode(swarm, 'other')).toBe(false);
    expect(swarmHasNode({ actingManager: null, nodes: swarm.nodes.slice(2) }, 'ghost')).toBe(false);
    // Acting manager match works even if nodes[] omits it.
    expect(swarmHasNode({ actingManager: { target: 'mgr-only' }, nodes: [] }, 'mgr-only')).toBe(
      true,
    );
  });
});

describe('unreportedNodes', () => {
  const node = (target: string, dockerSwarm: 'none' | 'manager' | 'worker'): NodeSwarmRole => ({
    target,
    capabilities: { dockerSwarm },
  });

  it('names the nodes in a swarm that no swarm lists', () => {
    const nodes = [
      node('laptop', 'manager'),
      node('platform', 'worker'),
      node('nas', 'manager'),
      node('spare', 'none'),
    ];
    expect(unreportedNodes(nodes, [SWARM]).map(({ target }) => target)).toEqual(['nas']);
  });
});

describe('serviceChip', () => {
  it.each([
    ['running', 1, 'Running', 'ok'],
    ['updating', 1, 'Updating', 'waiting'],
    ['rolling-back', 1, 'Rolling back', 'failed'],
    ['degraded', 1, 'Degraded', 'failed'],
    ['degraded', 0, 'Down', 'failed'],
    ['stopped', 0, 'Stopped', 'neutral'],
    ['swarm-away', 1, 'Swarm away', 'failed'],
  ] as const)('%s with %s running reads %s', (state, running, label, tone) =>
    expect(serviceChip({ state, running })).toEqual({ label, tone }),
  );
});

describe('serviceIds', () => {
  const service = { consumer: 'qits-deployments', wanted: 'running' } as const;

  it('finds the services of the deployments by their name', () => {
    const ids = serviceIds([
      { ...service, id: 'a', name: 'dev-a' },
      { ...service, id: 'b', name: 'dev-b', consumer: 'somebody-else' },
      { ...service, id: 'c', name: null },
    ]);
    expect([...ids]).toEqual([['dev-a', 'a']]);
  });

  it('takes the one that is to run when two have a name', () => {
    const running = { ...service, id: 'new', name: 'dev-a' };
    const ended = { ...service, id: 'old', name: 'dev-a', wanted: 'ended' } as const;
    expect(serviceIds([running, ended]).get('dev-a')).toBe('new');
    expect(serviceIds([ended, running]).get('dev-a')).toBe('new');
  });
});

describe('waitsForManager', () => {
  it('holds for a service that is being removed while its swarm is away', () => {
    const removing: OrphanEntry = { ...ORPHAN, state: 'removing' };
    const away = { ...SWARM, away: true };
    expect(waitsForManager(removing, [away])).toBe(true);
    expect(waitsForManager(removing, [SWARM])).toBe(false);
    expect(waitsForManager(ORPHAN, [away])).toBe(false);
    expect(waitsForManager({ ...removing, kind: 'volume' }, [away])).toBe(false);
  });
});
