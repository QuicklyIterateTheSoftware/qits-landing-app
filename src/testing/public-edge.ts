import type {
  PublicEdge as Edge,
  PublicPath as Path,
} from '$core/deployments/deployments.consumes';

/**
 * Answers of qits-deployments' `getPublicEdge` (qits-5261) for the plain and the screenshot specs.
 * The pinned golden masters do not hold the operation yet, so these are written by its document. They
 * hold only what the app reads (`GET_PUBLIC_EDGE`), so a field the service drops is not missed here. The
 * recording to come, `a public ingress with a path that is down`, takes the place of `differing` in the
 * screenshot spec; it has no case for an edge that does not answer.
 */

/** The clock of the specs that show how long ago something was. */
export const EDGE_NOW = new Date('2026-12-25T10:00:00Z');

const path = (host: string, at: string, application: string, over: Partial<Path> = {}): Path => ({
  host: `${host}.public.example.test`,
  path: at,
  url: `https://${host}.public.example.test:8443${at}`,
  project: host,
  application,
  expected: true,
  onDemand: false,
  live: true,
  difference: 'none',
  liveSince: '2026-12-24T08:01:10Z',
  differenceSince: null,
  requests: 0,
  requestsPerSecond: 0,
  lastRequestAt: null,
  refused: false,
  ...over,
});

const JOIN = path('nodes', '/join', 'nodes-control', {
  requests: 12_304,
  requestsPerSecond: 0.42,
  lastRequestAt: '2026-12-25T09:57:30Z',
});
const DOWNLOAD = path('nodes', '/download', 'nodes-control');
const HOOKS = path('mail', '/hooks', 'mail-relay', {
  live: false,
  difference: 'down',
  liveSince: null,
  differenceSince: '2026-12-25T09:46:00Z',
  requests: 87,
  lastRequestAt: '2026-12-25T09:45:12Z',
});
const OLD = path('mail', '/old', 'mail-relay', {
  expected: false,
  difference: 'undeclared',
  differenceSince: '2026-12-25T09:30:00Z',
  requests: 3,
  requestsPerSecond: 0.004,
  lastRequestAt: '2026-12-25T09:58:59Z',
});

/** Its application does not have it: another one has the path. */
const TAKEN = path('nodes', '/taken', 'nodes-web', {
  expected: false,
  live: false,
  liveSince: null,
  requests: null,
  requestsPerSecond: null,
  refused: true,
});

/** Its service opens it only while somebody needs it (qits-5479), and nobody does. */
const DOOR = path('qits', '/connect', 'qits-idp-goservice', {
  onDemand: true,
  live: false,
  liveSince: null,
});

const answered = (paths: Path[]): Edge => ({
  state: 'ok',
  askedAt: '2026-12-25T09:59:45Z',
  edgeStartedAt: '2026-12-24T08:00:00Z',
  port: 8443,
  paths,
});

/** The edge could not be asked: each path as last seen, its state unknown. */
const unasked = (state: Edge['state'], askedAt: string | null, paths: Path[]): Edge => ({
  state,
  askedAt,
  edgeStartedAt: askedAt && '2026-12-24T08:00:00Z',
  port: 8443,
  paths: paths.map((each) => ({
    ...each,
    live: null,
    difference: 'unknown',
    differenceSince: null,
    ...(askedAt ? {} : { requests: null, requestsPerSecond: null, lastRequestAt: null }),
  })),
});

const ALL = [JOIN, DOWNLOAD, TAKEN, HOOKS, OLD];

export const PUBLIC_EDGES = {
  /** A path that is down, one undeclared, one its application does not have, the rest as declared. */
  differing: answered(ALL),
  /** Everything as declared. */
  agreeing: answered([JOIN, DOWNLOAD]),
  /** One path is closed until somebody needs it: as declared, too. */
  closed: answered([JOIN, DOOR]),
  /** One path for two applications, while one hands it over to the other. */
  handover: answered([
    { ...JOIN, expected: false, difference: 'undeclared', refused: true },
    { ...JOIN, application: 'nodes-next', live: false, difference: 'down', requests: null },
  ]),
  /** It answered two hours ago for the last time. */
  unreachable: unasked('unreachable', '2026-12-25T08:00:00Z', ALL),
  /** Its version does not know the question, so it never answered. */
  unsupported: unasked('unsupported', null, [JOIN, DOWNLOAD, TAKEN]),
  /** None is deployed. */
  absent: unasked('absent', null, [JOIN, DOWNLOAD]),
  /** Nothing declared, nothing served. */
  empty: answered([]),
} satisfies Record<string, Edge>;

export type PublicEdgeCase = keyof typeof PUBLIC_EDGES;
