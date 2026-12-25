import type { GetPublicEdgeResponses } from '../app/api/deployments';

type Edge = GetPublicEdgeResponses[200];
type Path = Edge['paths'][number];

/**
 * Answers of qits-deployments' `getPublicEdge` (qits-5261) for the plain and the screenshot specs.
 * The pinned golden masters do not hold the operation yet, so these are written by its document and typed
 * by the generated client. The recording to come, `a public ingress with a path that is down`, takes the
 * place of `differing` in the screenshot spec; it has no case for an edge that does not answer.
 */

/** The clock of the specs that show how long ago something was. */
export const EDGE_NOW = new Date('2026-12-25T10:00:00Z');

const path = (host: string, at: string, application: string, over: Partial<Path> = {}): Path => ({
  host: `${host}.public.example.test`,
  path: at,
  url: `https://${host}.public.example.test:8443${at}`,
  project: host,
  application,
  endpointId: '00000000-0000-4000-8000-000000000001',
  expected: true,
  live: true,
  difference: 'none',
  liveSince: '2026-12-24T08:01:10Z',
  differenceSince: null,
  requests: 0,
  requestsPerSecond: 0,
  lastRequestAt: null,
  refused: false,
  refusedBy: null,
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
  endpointId: null,
  expected: false,
  difference: 'undeclared',
  differenceSince: '2026-12-25T09:30:00Z',
  requests: 3,
  requestsPerSecond: 0.004,
  lastRequestAt: '2026-12-25T09:58:59Z',
});
const REFUSED = path('mail', '/admin', 'mail-relay', {
  expected: false,
  live: false,
  liveSince: null,
  refused: true,
  refusedBy: 'ada',
});

/** Refused by no person: another application has the path. */
const TAKEN = path('nodes', '/taken', 'nodes-web', {
  expected: false,
  live: false,
  liveSince: null,
  requests: null,
  requestsPerSecond: null,
  refused: true,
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

const ALL = [JOIN, DOWNLOAD, TAKEN, HOOKS, OLD, REFUSED];

export const PUBLIC_EDGES = {
  /** One host as declared, one with a path that is down, one undeclared and one refused. */
  differing: answered(ALL),
  /** Everything as declared. */
  agreeing: answered([JOIN, DOWNLOAD]),
  /** One path for two applications, while one hands it over to the other. */
  handover: answered([
    { ...JOIN, expected: false, difference: 'undeclared', refused: true },
    { ...JOIN, application: 'nodes-next', live: false, difference: 'down', requests: null },
  ]),
  /** It answered two hours ago for the last time. */
  unreachable: unasked('unreachable', '2026-12-25T08:00:00Z', ALL),
  /** Its version does not know the question, so it never answered. */
  unsupported: unasked('unsupported', null, [JOIN, DOWNLOAD, REFUSED]),
  /** None is deployed. */
  absent: unasked('absent', null, [JOIN, DOWNLOAD]),
  /** Nothing declared, nothing served. */
  empty: answered([]),
} satisfies Record<string, Edge>;

export type PublicEdgeCase = keyof typeof PUBLIC_EDGES;
