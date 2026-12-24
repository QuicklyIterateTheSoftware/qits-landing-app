import { nodesGoldenMaster } from '../../../testing/golden-masters';
import {
  canBeCalled,
  directOf,
  endpoint,
  isGateway,
  nameProblemOf,
  nodeLinks,
  suggestionOf,
  wayOf,
} from './node-links';
import type { DirectEntry, NodeEntry, NodePathEntry, SuggestionEntry } from './nodes.consumes';

const NODES = 'nodes, asked by an admin';
const SUGGESTED = 'a suggested direct connection, asked by an admin';
const [recordedPath] = nodesGoldenMaster<NodePathEntry[]>(NODES, 'listNodePaths');
const [recordedDirect] = nodesGoldenMaster<DirectEntry[]>(NODES, 'listDirectConnections');
const [recordedSuggestion] = nodesGoldenMaster<SuggestionEntry[]>(SUGGESTED, 'listSuggestions');

const ref = (target: string) => ({ id: target, target });
const path = (peer: string, over: Partial<NodePathEntry>): NodePathEntry => ({
  ...recordedPath,
  peer: ref(peer),
  gateway: null,
  problem: null,
  ...over,
});
const direct = (caller: string, callee: string): DirectEntry => ({
  ...recordedDirect,
  caller: ref(caller),
  callee: ref(callee),
});
const reports = (entries: Record<string, NodePathEntry[]>) => new Map(Object.entries(entries));

describe('nodeLinks', () => {
  it('has the recorded pair as broken, with the agent’s reason and the gateway in use', () => {
    const [link, ...more] = nodeLinks(reports({ laptop: [recordedPath] }), [recordedDirect], []);
    expect(more).toEqual([]);
    expect(link).toMatchObject({
      key: 'laptop platform',
      from: 'laptop',
      to: 'platform',
      state: 'broken',
      gateway: 'platform',
      problem: 'no answer from 192.168.1.5:27812',
    });
    expect(wayOf(link)).toBe('Connected at the public address of platform.');
    expect(directOf(link)).toBe('Direct connection: laptop calls platform at 192.168.1.5:27812.');
  });

  it('makes one pair of the two sides’ reports', () => {
    const links = nodeLinks(
      reports({
        a: [path('b', { way: 'gateway', gateway: ref('g') })],
        b: [path('a', { way: 'gateway', gateway: ref('g') })],
      }),
      [],
      [],
    );
    expect(links).toHaveLength(1);
    expect(links[0].state).toBe('gateway');
    expect(wayOf(links[0])).toBe('Connected through the gateway g.');
  });

  it('is direct once one side is, and the other side’s failure is no error', () => {
    const [link] = nodeLinks(
      reports({
        b: [path('a', { way: 'gateway', gateway: ref('g'), problem: 'no answer' })],
        a: [path('b', { way: 'direct' })],
      }),
      [direct('a', 'b')],
      [],
    );
    expect(link).toMatchObject({ state: 'direct', problem: null, gateway: null });
    expect(wayOf(link)).toBe('a and b are connected directly.');
  });

  it('gives the caller’s reason when both sides have one', () => {
    const [link] = nodeLinks(
      reports({
        a: [path('b', { way: 'gateway', gateway: ref('g'), problem: 'of the called' })],
        b: [path('a', { way: 'gateway', gateway: ref('g'), problem: 'of the caller' })],
      }),
      [direct('b', 'a')],
      [],
    );
    expect(link).toMatchObject({ state: 'broken', from: 'b', to: 'a', problem: 'of the caller' });
  });

  it('is broken when nothing gets through, and unknown while nobody has reported', () => {
    const [none] = nodeLinks(reports({ a: [path('b', { way: 'none' })] }), [], []);
    expect(none.state).toBe('broken');
    expect(wayOf(none)).toBe('Not connected.');
    const [silent] = nodeLinks(reports({}), [direct('a', 'b')], []);
    expect(silent.state).toBe('unknown');
    expect(wayOf(silent)).toBe('No path reported yet.');
  });

  it('is not broken while a new direct connection has no failure yet', () => {
    const [link] = nodeLinks(
      reports({ a: [path('b', { way: 'gateway', gateway: ref('g') })] }),
      [direct('a', 'b')],
      [],
    );
    expect(link.state).toBe('gateway');
    expect(link.direct).not.toBeNull();
  });

  it('shows an open suggestion, the caller first, and no decided one', () => {
    const [link] = nodeLinks(reports({}), [], [recordedSuggestion]);
    expect(link).toMatchObject({
      key: 'laptop nas',
      from: 'laptop',
      to: 'nas',
      state: 'suggested',
    });
    expect(suggestionOf(recordedSuggestion)).toBe(
      'laptop can call nas directly at 192.168.1.5:27812. A test was answered in 0.85 ms.',
    );
    const accepted = nodesGoldenMaster<SuggestionEntry[]>(
      'a suggestion that was accepted, asked by an admin',
      'listSuggestions',
    );
    expect(nodeLinks(reports({}), [], accepted)).toEqual([]);
  });

  it('ignores a node’s report of itself', () => {
    expect(nodeLinks(reports({ platform: [recordedPath] }), [], [])).toEqual([]);
  });
});

describe('a node', () => {
  const [laptop, platform, spare] = nodesGoldenMaster<NodeEntry[]>(NODES, 'listNodes');

  it('is a gateway when it joined and has a public address', () => {
    expect([laptop, platform, spare].map(isGateway)).toEqual([false, true, false]);
    expect(isGateway({ ...platform, joinedAt: null })).toBe(false);
  });

  it('can be called at a reported address, but not behind WSL2’s host', () => {
    expect([platform, spare].map(canBeCalled)).toEqual([true, false]);
    expect(canBeCalled({ report: { ...platform.report!, wsl2Nat: true } })).toBe(false);
  });

  it('says why it has no name', () => {
    expect(nameProblemOf(laptop)).toBeNull();
    expect(nameProblemOf({ nameProblem: 'in-use' })).toContain('another node');
    expect(nameProblemOf({ nameProblem: 'not-a-dns-label' })).toContain('letters, digits');
  });
});

it('writes an IPv6 endpoint with brackets', () => {
  expect(endpoint('2001:db8::7', 27812)).toBe('[2001:db8::7]:27812');
  expect(endpoint('192.168.1.5', null)).toBe('192.168.1.5');
});
