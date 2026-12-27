import { QitsApiError } from '@qits/angular';
import { nodesGoldenMaster } from '../../../testing/golden-masters';
import {
  conflictsOf,
  describeConflict,
  describeUse,
  parseSwarmSubnet,
  refusedConflicts,
  swarmSubnetLabel,
  switchBlocker,
  switchLabel,
} from './node-subnets';
import type { NodeSubnetsEntry, SubnetsAnswer, SubnetUseEntry } from './nodes.consumes';
import { NODE_SWARM_CREATE } from './nodes.operations';

const answer = (state: string) => nodesGoldenMaster<SubnetsAnswer>(state, 'listSubnets');
const WITHOUT = 'a node without a subnet for a swarm, asked by an admin';
const WITH = 'a node with a subnet for a swarm, asked by an admin';

/** The laptop as `state` recorded it. */
const laptop = (state: string): NodeSubnetsEntry => answer(state).nodes[0];

/** A use of a subnet, derived by hand for the kinds that no recording has. */
const use = (
  kind: string,
  name: string | null = null,
  ...targets: readonly string[]
): SubnetUseEntry => ({
  kind: kind as SubnetUseEntry['kind'],
  subnet: '10.0.0.0/8',
  name,
  nodes: targets.map((target) => ({ target })),
});

describe('swarmSubnetLabel', () => {
  it('names the subnets of the swarm', () => {
    const [, platform] = answer(WITHOUT).nodes;
    expect(swarmSubnetLabel(platform)).toBe('10.0.0.0/8');
    // Derived: a swarm with two ranges.
    const two = { ...platform.swarm!, subnets: ['10.0.0.0/8', '10.1.0.0/16'] };
    expect(swarmSubnetLabel({ ...platform, swarm: two })).toBe('10.0.0.0/8, 10.1.0.0/16');
  });

  it('says "no swarm" only of a node that is known to be in none', () => {
    const node = laptop(WITHOUT);
    expect(swarmSubnetLabel(node)).toBe('no swarm');
    expect(swarmSubnetLabel({ ...node, swarmState: null })).toBe('no swarm');
    expect(swarmSubnetLabel({ ...node, state: 'out-of-date' })).toBe('no swarm');
  });

  it('says "not known" otherwise', () => {
    const [node, platform, spare] = answer(WITHOUT).nodes;
    expect(swarmSubnetLabel(undefined)).toBe('not known');
    expect(swarmSubnetLabel(spare)).toBe('not known');
    const unread = { ...platform.swarm!, subnets: null, networkSize: null };
    expect(swarmSubnetLabel({ ...platform, swarm: unread })).toBe('not known');
    expect(swarmSubnetLabel({ ...node, swarmState: 'pending' })).toBe('not known');
    expect(swarmSubnetLabel({ ...node, state: 'out-of-date', swarmState: null })).toBe('not known');
  });
});

describe('describeUse and describeConflict', () => {
  it.each([
    ['swarm', 'abc', 'of the swarm of workstation, nas'],
    ['new-swarm', null, 'of the new swarm of workstation, nas'],
    ['setting', null, 'saved for workstation, nas'],
    ['network', 'bridge', 'of the Docker network bridge of workstation, nas'],
    ['local-network', 'eth0', 'of the local network eth0 of workstation, nas'],
    ['later-kind', 'x', 'later-kind x of workstation, nas'],
  ])('%s', (kind, name, said) => {
    expect(describeUse(use(kind, name, 'workstation', 'nas'))).toBe(`10.0.0.0/8 ${said}`);
  });

  it('names a VPN, and never fails without a name or a node', () => {
    expect(describeUse(use('vpn', 'nodes'))).toBe('10.0.0.0/8 of the VPN nodes');
    expect(describeUse(use('network'))).toBe('10.0.0.0/8 of the Docker network');
    expect(describeUse(use('swarm'))).toBe('10.0.0.0/8 of the swarm');
    expect(describeUse(use('setting'))).toBe('10.0.0.0/8 saved');
    expect(describeUse(use('later-kind'))).toBe('10.0.0.0/8 later-kind');
  });

  it('says both sides', () => {
    const [conflict] = answer('two swarms whose subnets conflict, asked by an admin').conflicts;
    expect(describeConflict(conflict)).toBe(
      '10.0.0.0/8 of the swarm of laptop overlaps with 10.0.0.0/8 of the swarm of platform',
    );
  });
});

describe('conflictsOf', () => {
  it('keeps those that name the node on either side', () => {
    const { conflicts } = answer('two swarms whose subnets conflict, asked by an admin');
    expect(conflictsOf('laptop', conflicts)).toEqual(conflicts);
    expect(conflictsOf('platform', conflicts)).toEqual(conflicts);
    expect(conflictsOf('spare', conflicts)).toEqual([]);
  });
});

describe('parseSwarmSubnet', () => {
  it('trims, and takes 24 for an empty size', () => {
    expect(parseSwarmSubnet(' 172.16.0.0/20 ', '')).toEqual({
      value: { subnet: '172.16.0.0/20', networkSize: 24 },
    });
    expect(parseSwarmSubnet('172.16.0.1/20', ' 26 ')).toEqual({
      value: { subnet: '172.16.0.1/20', networkSize: 26 },
    });
  });

  it.each(['', '172.16.0.0', '172.16.0/20', 'fd00::/8'])('refuses the subnet "%s"', (subnet) => {
    expect(parseSwarmSubnet(subnet, '24')).toEqual({
      problem: `“${subnet}” is no subnet. Write it as 172.16.0.0/20.`,
    });
  });

  it.each(['/24', '2.5', '-1', 'x'])('refuses the size "%s"', (size) => {
    expect(parseSwarmSubnet('172.16.0.0/20', size)).toEqual({
      problem: `“${size}” is no network size. Write it as 24.`,
    });
  });
});

describe('switchLabel', () => {
  it('says what became of the recorded switches', () => {
    const of = (state: string) => switchLabel(laptop(state).switch!);
    expect(of('a node that is being switched to a swarm, asked by an admin')).toBe(
      'Requested: its agent does it within seconds.',
    );
    expect(of('a node that was switched to a swarm, asked by an admin')).toBe(
      'Done: it manages its own swarm now.',
    );
    expect(of('a node whose switch to a swarm failed, asked by an admin')).toBe(
      'Failed: Docker cannot make the ingress network: operation not supported',
    );
  });

  it('says a running one, and an unknown state as it is', () => {
    const made = laptop('a node that is being switched to a swarm, asked by an admin').switch!;
    const as = (state: string) => switchLabel({ ...made, state: state as typeof made.state });
    expect(as('running')).toBe('Under way.');
    expect(as('later')).toBe('later');
  });
});

describe('switchBlocker', () => {
  it('lets a node with a saved subnet that overlaps with nothing be switched', () => {
    expect(switchBlocker(laptop(WITH))).toBeNull();
    expect(
      switchBlocker(laptop('a node whose switch to a swarm failed, asked by an admin')),
    ).toBeNull();
  });

  it.each([
    [WITHOUT, 'Save a subnet first.'],
    [
      'a node whose subnet for a swarm conflicts, asked by an admin',
      'The saved subnet overlaps with others.',
    ],
    ['a node that is being switched to a swarm, asked by an admin', 'A switch is under way.'],
    ['a node that was switched to a swarm, asked by an admin', 'It is in a swarm already.'],
    [
      'a node without Docker, with a subnet for a swarm, asked by an admin',
      'It has no Docker that answers.',
    ],
  ])('%s', (state, said) => {
    expect(switchBlocker(laptop(state))).toBe(said);
  });

  it('says the first reason that holds', () => {
    const node = laptop(WITH);
    const unreported = 'Its agent has not reported its subnets.';
    expect(switchBlocker(undefined)).toBe(unreported);
    expect(switchBlocker(answer(WITH).nodes.at(-1))).toBe(unreported);
    expect(switchBlocker({ ...node, swarmState: 'active' })).toBe('It is in a swarm already.');
    expect(switchBlocker({ ...node, swarmState: 'locked' })).toBe(
      'Docker reports its swarm as locked.',
    );
  });
});

describe('refusedConflicts', () => {
  const STATE = 'a node whose subnet for a swarm conflicts, asked by an admin';
  const refusal = (body: unknown) => new QitsApiError(409, body, NODE_SWARM_CREATE);

  it('reads them from a subnet-conflict', () => {
    const body = nodesGoldenMaster(STATE, 'createNodeSwarm');
    expect(refusedConflicts(refusal(body))).toHaveLength(2);
  });

  it('has none for any other error', () => {
    expect(refusedConflicts(refusal({ code: 'in-swarm', conflicts: [{}] }))).toEqual([]);
    expect(refusedConflicts(refusal(null))).toEqual([]);
    expect(refusedConflicts(new Error('x'))).toEqual([]);
    expect(refusedConflicts(undefined)).toEqual([]);
  });
});
