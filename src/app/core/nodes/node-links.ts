import type { DirectEntry, NodeEntry, NodePathEntry, SuggestionEntry } from './nodes.consumes';

/**
 * How two nodes reach each other, worked out from what nodes-control answers (qits-5015): the
 * overview's lines and list, and a node's own.
 */

/**
 * - `direct`: a direct connection is in use;
 * - `gateway`: the packets go to or through a gateway;
 * - `broken`: nothing gets through, or a defined direct connection does not work;
 * - `suggested`: a test found a direct connection that nobody has decided on;
 * - `unknown`: a direct connection is defined and neither node has reported a path.
 */
export type LinkState = 'direct' | 'gateway' | 'broken' | 'suggested' | 'unknown';

/** One pair of nodes, by their targets' names. */
export interface NodeLink {
  /** The two names, sorted: the pair, whichever of them calls. */
  readonly key: string;
  /** The one that calls, of a direct or suggested connection; else the first by name. */
  readonly from: string;
  readonly to: string;
  readonly state: LinkState;
  /** The gateway in use, by name; one of the two when it is a gateway itself. */
  readonly gateway: string | null;
  /** Why the direct connection is not in use, in the agent's words. */
  readonly problem: string | null;
  /** Since when the path is as it is. */
  readonly since: string | null;
  readonly direct: DirectEntry | null;
  readonly suggestion: SuggestionEntry | null;
}

/** The key of a pair. A target's name holds no space. */
export const pairKey = (one: string, other: string): string => [one, other].sort().join(' ');

interface Found {
  paths: NodePathEntry[];
  direct: DirectEntry | null;
  suggestion: SuggestionEntry | null;
}

/**
 * Every pair that has a path, a direct connection or an open suggestion, by name.
 *
 * Nodes are matched by their target's name, in every answer: a name is unique in qits-system, and it
 * is what the page's addresses hold. `paths` are the reports by the node that made them. The two
 * sides of a pair report each for itself, and one working direction is enough (the contract's 8.1),
 * so a side that has a direct connection speaks for the pair, and the other's failure is none.
 */
export function nodeLinks(
  paths: ReadonlyMap<string, readonly NodePathEntry[]>,
  directs: readonly DirectEntry[],
  suggestions: readonly SuggestionEntry[],
): readonly NodeLink[] {
  const pairs = new Map<string, Found>();
  const pair = (one: string, other: string): Found => {
    const key = pairKey(one, other);
    const found = pairs.get(key) ?? { paths: [], direct: null, suggestion: null };
    pairs.set(key, found);
    return found;
  };
  for (const direct of directs) pair(direct.caller.target, direct.callee.target).direct = direct;
  // The caller's own report first: it is the side that knows why a call fails.
  const callers = new Set(directs.map((d) => `${d.caller.target} ${d.callee.target}`));
  for (const [node, reported] of paths) {
    for (const path of reported) {
      const peer = path.peer.target;
      if (peer === node) continue;
      const found = pair(node, peer).paths;
      if (callers.has(`${node} ${peer}`)) found.unshift(path);
      else found.push(path);
    }
  }
  for (const suggestion of suggestions) {
    if (suggestion.state !== 'open') continue;
    pair(suggestion.caller.target, suggestion.callee.target).suggestion = suggestion;
  }
  return [...pairs]
    .map(([key, found]) => linkOf(key, found))
    .sort((a, b) => a.key.localeCompare(b.key));
}

function linkOf(key: string, { paths, direct, suggestion }: Found): NodeLink {
  const inUse =
    paths.find((path) => path.way === 'direct') ??
    paths.find((path) => path.way === 'gateway') ??
    paths[0];
  const problem = paths.find((path) => path.problem)?.problem ?? null;
  const open = direct ? null : suggestion;
  const [first, second] = key.split(' ');
  const ends = direct ?? open;
  let state: LinkState;
  if (inUse?.way === 'direct') state = 'direct';
  else if (inUse?.way === 'none' || (direct && problem)) state = 'broken';
  else if (open) state = 'suggested';
  else if (inUse) state = 'gateway';
  else state = 'unknown';
  return {
    key,
    from: ends?.caller.target ?? first,
    to: ends?.callee.target ?? second,
    state,
    gateway: inUse?.way === 'gateway' ? (inUse.gateway?.target ?? null) : null,
    problem: state === 'direct' ? null : problem,
    since: inUse?.since ?? null,
    direct,
    suggestion: open,
  };
}

/** The states, in a word. */
export const LINK_LABELS: Readonly<Record<LinkState, string>> = {
  direct: 'direct',
  gateway: 'gateway',
  broken: 'broken',
  suggested: 'suggested',
  unknown: 'no report',
};

/** `address:port`, an IPv6 address in brackets; the address alone without a port. */
export function endpoint(address: string, port: number | null | undefined): string {
  if (!port) return address;
  return `${address.includes(':') ? `[${address}]` : address}:${port}`;
}

/** Which way the pair's packets take now, as a sentence. */
export function wayOf(link: NodeLink): string {
  if (link.state === 'direct') return `${link.from} and ${link.to} are connected directly.`;
  if (link.gateway === link.from || link.gateway === link.to) {
    return `Connected at the public address of ${link.gateway}.`;
  }
  if (link.gateway) return `Connected through the gateway ${link.gateway}.`;
  if (link.state === 'broken') return 'Not connected.';
  return 'No path reported yet.';
}

/** The direct connection that is defined, as a sentence; empty without one. */
export function directOf(link: NodeLink): string {
  const { direct } = link;
  if (!direct) return '';
  const to = endpoint(direct.address, direct.dialledPort ?? direct.port);
  const gone =
    direct.addressState === 'no-longer-reported'
      ? `, an address that ${link.to} no longer reports`
      : '';
  return `Direct connection: ${link.from} calls ${link.to} at ${to}${gone}.`;
}

/** What a suggestion proposes, as a sentence. */
export function suggestionOf(suggestion: SuggestionEntry): string {
  const { caller, callee, address, port, roundTripMicros } = suggestion;
  const answer = `${Number((roundTripMicros / 1000).toPrecision(2))} ms`;
  return `${caller.target} can call ${callee.target} directly at ${endpoint(address, port)}. A test was answered in ${answer}.`;
}

/** Whether a node is a standalone public-ingress host without WireGuard, Docker or agent (qits-5995). */
export function isPublicEndpoint(node: Pick<NodeEntry, 'kind'>): boolean {
  return node.kind === 'public-endpoint';
}

/** A node that joined and has a public address passes packets on for others. */
export function isGateway(node: Pick<NodeEntry, 'kind' | 'joinedAt' | 'publicAddresses'>): boolean {
  return node.kind !== 'public-endpoint' && !!node.joinedAt && node.publicAddresses.length > 0;
}

/** Whether other nodes can call `node` at one of the addresses it reported. */
export function canBeCalled(node: Pick<NodeEntry, 'report'>): boolean {
  return !!node.report && !node.report.wsl2Nat && node.report.addresses.length > 0;
}

/** Why a target has no name in the network, or null. */
export function nameProblemOf(node: Pick<NodeEntry, 'nameProblem'>): string | null {
  switch (node.nameProblem) {
    case 'not-a-dns-label':
      return 'It has no name in the network: the name of its target may hold only letters, digits and hyphens.';
    case 'in-use':
      return 'It has no name in the network: another node still has it.';
    default:
      return null;
  }
}
