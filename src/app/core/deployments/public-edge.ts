import { QitsApiError } from '@qits/angular';
import { formatInstant, formatRelativeTime } from '$core/release-requests/release-request-model';
import type { ChipTone } from '$ui/components/chip/chip';
import type { PublicEdge, PublicPath } from './deployments.consumes';

/**
 * How the Public page (qits-5261) says what the public ingress serves. Two rules hold everywhere:
 * the ingress's own state is what is shown, what is declared only marks a difference; and what is
 * unknown (`known` false: it could not be asked, or this read failed) is said to be unknown, never
 * to be down.
 */

/** How often the page reads again while it is visible: no event announces what the ingress does. */
export const PUBLIC_EDGE_POLL_MS = 30_000;

/**
 * The events after which what is declared and deployed may be another: a deployment that went live
 * or failed. A refusal sends none.
 */
export const PUBLIC_EDGE_EVENTS = ['DeploymentActive', 'DeploymentFailed'] as const;

/** Who may read the page, and who may refuse a path and open it again (qits-deployments' roles). */
export const EDGE_READ_FORBIDDEN =
  'Reading what is public needs qits:admin, qits:admin-agent, qits:desk-admin, qits:desk or qits:agent.';
export const ENDPOINT_FORBIDDEN =
  'Only a person may do this, with their own sign-in and qits:admin or qits:admin-agent.';

/** A path's state, as its chip says it. */
export type PathState =
  | 'live'
  | 'down'
  | 'undeclared'
  | 'refused'
  | 'still served'
  | 'not public'
  | 'not served'
  | 'unknown';

export const PATH_TONES: Readonly<Record<PathState, ChipTone>> = {
  live: 'ok',
  down: 'failed',
  undeclared: 'waiting',
  refused: 'neutral',
  'still served': 'waiting',
  'not public': 'neutral',
  'not served': 'neutral',
  unknown: 'neutral',
};

/** The border of a path's box: one that differs from what is declared stands out. */
export function pathBox(state: PathState): string {
  if (!isDifference(state)) return 'border-line';
  return state === 'down'
    ? 'border-danger-line border-l-4 border-l-danger'
    : 'border-warning-line border-l-4 border-l-warning';
}

/**
 * Whether a person refused `path`: only that is theirs to take back. `refused` without a name is
 * qits-deployments' own reason (another application has the path, a limit is reached), which goes away
 * by itself.
 */
export const refusedByPerson = (path: PublicPath): boolean => path.refused && !!path.refusedBy;

/** What tells rows apart: during a hand-over one host and path is there for two applications. */
export const pathKey = ({ host, path, application }: PublicPath): string =>
  `${host} ${path} ${application}`;

/**
 * The one word for `path`. That it is refused, by a person or not, is qits-deployments' own
 * knowledge, so it is always known.
 */
export function pathState(path: PublicPath, known: boolean): PathState {
  if (path.refused)
    return known && path.live ? 'still served' : path.refusedBy ? 'refused' : 'not public';
  if (!known || typeof path.live !== 'boolean') return 'unknown';
  if (path.difference === 'down') return 'down';
  if (path.difference === 'undeclared') return 'undeclared';
  return path.live ? 'live' : 'not served';
}

/** Whether the ingress does other than what is declared for a path in `state`. */
export const isDifference = (state: PathState): boolean =>
  state === 'down' || state === 'undeclared' || state === 'still served';

/** An instant with how long ago it was, for a sentence. */
const at = (iso: string) => `${formatInstant(iso)} (${formatRelativeTime(iso)})`;

const since = (iso: string | null | undefined) => (iso ? ` since ${at(iso)}` : '');

/** What `path`'s state means, since when, in one or two sentences. */
export function pathSentence(path: PublicPath, known: boolean): string {
  const by = path.refusedBy
    ? `Refused by ${path.refusedBy}.`
    : 'Its application does not have the path: another one has it, or a limit is reached.';
  switch (pathState(path, known)) {
    case 'live':
      return `Live${since(path.liveSince)}.`;
    case 'down':
      return `Down${since(path.differenceSince)}: it is declared and deployed, but no service answers for it at the edge.`;
    case 'undeclared':
      return `Served${since(path.differenceSince ?? path.liveSince)}, but no deployed release declares it.`;
    case 'still served':
      return `${by} The edge still serves it${since(path.differenceSince)}.`;
    case 'refused':
    case 'not public':
      return known
        ? `${by} It is not public.`
        : `${by} Whether the edge still serves it is not known.`;
    case 'not served':
      return 'Not served, and not expected to be: the release that declares it is not deployed.';
    case 'unknown':
      return 'Whether it is live is not known.';
  }
}

/** The paths of one public host. */
export interface PublicHost {
  readonly host: string;
  readonly paths: readonly PublicPath[];
}

/** `paths` by public host, hosts and paths in alphabetical order. */
export function byHost(paths: readonly PublicPath[]): readonly PublicHost[] {
  const hosts = new Map<string, PublicPath[]>();
  for (const path of paths) hosts.set(path.host, [...(hosts.get(path.host) ?? []), path]);
  return [...hosts]
    .map(([host, own]) => ({
      host,
      paths: own.sort((a, b) => compare(a.path, b.path) || compare(a.application, b.application)),
    }))
    .sort((a, b) => compare(a.host, b.host));
}

/** The paths that differ from what is declared: those that are down first. */
export function differences(paths: readonly PublicPath[], known: boolean): readonly PublicPath[] {
  const differing = paths.filter((path) => isDifference(pathState(path, known)));
  const down = (path: PublicPath) => Number(pathState(path, known) === 'down');
  return differing.sort((a, b) => down(b) - down(a) || compare(pathKey(a), pathKey(b)));
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** What the page says of the edge itself. `ok` is a quiet line, everything else stands out. */
export interface EdgeStatement {
  readonly ok: boolean;
  readonly title: string;
  readonly text: string;
}

/** `edge` in words, with the time of its last good answer. */
export function edgeStatement(edge: PublicEdge): EdgeStatement {
  const { askedAt } = edge;
  const figures = askedAt
    ? `The figures are from its last good answer, ${at(askedAt)}.`
    : 'It has not given an answer yet, so there are no figures.';
  switch (edge.state) {
    case 'ok':
      return {
        ok: true,
        title: 'The edge answers',
        text:
          (askedAt ? `Last asked ${at(askedAt)}. ` : '') +
          `It listens on port ${edge.port}` +
          (edge.edgeStartedAt ? ` and has run since ${at(edge.edgeStartedAt)}.` : '.'),
      };
    case 'unsupported':
      return {
        ok: false,
        title: 'The edge cannot say what it serves',
        text: `It runs, but gives qits-deployments no status: it is too old, or lets another application ask. Whether a path is live is not known. ${figures}`,
      };
    case 'absent':
      return {
        ok: false,
        title: 'No edge is deployed here',
        text:
          'The platform has no public ingress to ask. The paths below are only what is declared.' +
          (askedAt ? ` ${figures}` : ''),
      };
    // `unreachable`, and any state this app does not know yet: nothing is known then either.
    default:
      return {
        ok: false,
        title: 'The edge does not answer',
        text: `Whether a path is live is not known. ${figures}`,
      };
  }
}

/** A count for a person: 1,204; a dash when it is not known. */
export function countOf(count: number | null | undefined): string {
  return typeof count === 'number' ? count.toLocaleString('en-US') : '–';
}

/** Requests per second: two digits that count, never 0 for a path that has some. */
export function rateOf(rate: number | null | undefined): string {
  if (typeof rate !== 'number') return '–';
  if (rate > 0 && rate < 0.01) return '< 0.01';
  return rate.toLocaleString('en-US', { maximumFractionDigits: rate < 1 ? 2 : rate < 10 ? 1 : 0 });
}

/** Why qits-deployments refused to refuse a path or to open it again, for a person. */
export function endpointRefusal(error: unknown): string {
  if (!(error instanceof QitsApiError) || !error.status) {
    return 'qits-deployments could not be reached. Nothing is known to have changed.';
  }
  if (error.status === 403) return ENDPOINT_FORBIDDEN;
  const { message } = (error.error ?? {}) as { message?: string };
  return message || `qits-deployments refused it (${error.status}).`;
}
