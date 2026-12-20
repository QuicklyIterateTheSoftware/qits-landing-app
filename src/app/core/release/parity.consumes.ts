import type { Consumed } from '@qits/angular';
import type {
  FileParityTicketResponses,
  GetProjectParityResponses,
  GetReleaseRequestReportsResponses,
  IgnoreParityEntryResponses,
} from '../../api/release';

/**
 * What the app reads of qits-release-service's CLI/landing feature parity doors (qits-3721):
 * a release request's parity report (its Reports tab), the project's parity state with each
 * entry's actions (a repository's Feature parity page and the Components tiles' counts), and the
 * two actions (file a ticket, ignore). `parity.operations.ts` declares each list as `consumes`,
 * and `parity.operations.pact.spec.ts` binds exactly these fields.
 *
 * Nullable fields are left out on purpose: an action row's `ticket` (null for an ignore) and its
 * `repoId`, `branch`, `commit`, `requestId`, `request`, `reason` (null for add and remove). Of an
 * entry's `actions` only `add.ticket` is bound, the one action row the recording holds; a remove
 * or an ignore shows from its own write's answer.
 */

/**
 * `RELEASE_REQUEST_REPORTS` (`getReleaseRequestReports`): the fold's parity report, which repository
 * it compares with and at which release, its entries (each with the commit and ticket that
 * introduced it), its counts, the delta base on main and what this fold adds or closes. `parity` is
 * null while the fold has no report.
 */
export const GET_RELEASE_REQUEST_REPORTS = [
  'parity.repository',
  'parity.counterpart',
  'parity.counterpartAt',
  'parity.unmatched',
  'parity.ignored',
  'parity.entries[].provider',
  'parity.entries[].operationId',
  'parity.entries[].madeBy',
  'parity.entries[].lackedBy',
  'parity.entries[].status',
  'parity.entries[].reason',
  'parity.entries[].introduction.shortSha',
  'parity.entries[].introduction.subject',
  'parity.entries[].introduction.tickets',
  'parity.main.version',
  'parity.main.unmatched',
  'parity.added[].provider',
  'parity.added[].operationId',
  'parity.added[].madeBy',
  'parity.added[].lackedBy',
  'parity.added[].status',
  'parity.added[].reason',
  'parity.added[].introduction.shortSha',
  'parity.added[].introduction.subject',
  'parity.added[].introduction.tickets',
  'parity.closed[].provider',
  'parity.closed[].operationId',
  'parity.closed[].madeBy',
  'parity.closed[].lackedBy',
  'parity.closed[].status',
  'parity.closed[].reason',
  'parity.closed[].introduction.shortSha',
  'parity.closed[].introduction.subject',
  'parity.closed[].introduction.tickets',
  'parity.closed[].now',
] as const;

/** A request's reports, cut to what the Reports tab reads. */
export type ReleaseRequestReports = Consumed<
  GetReleaseRequestReportsResponses[200],
  typeof GET_RELEASE_REQUEST_REPORTS
>;

/** A fold's parity report. */
export type ParityReport = NonNullable<ReleaseRequestReports['parity']>;

/** One entry of a report. */
export type ReportEntry = NonNullable<ParityReport['entries']>[number];

/** One entry a fold closes, and what it is now. */
export type ClosedEntry = NonNullable<ParityReport['closed']>[number];

/**
 * `PROJECT_PARITY` (`getProjectParity`): each mirrored repository at its newest release, its
 * counterpart and the counterpart's release, its unmatched and ignored counts and its entries,
 * each with the ticket an Add filed for it.
 */
export const GET_PROJECT_PARITY = [
  'repositories[].repoId',
  'repositories[].repoName',
  'repositories[].version',
  'repositories[].counterpart',
  'repositories[].counterpartAt',
  'repositories[].unmatched',
  'repositories[].ignored',
  'repositories[].entries[].provider',
  'repositories[].entries[].operationId',
  'repositories[].entries[].madeBy',
  'repositories[].entries[].lackedBy',
  'repositories[].entries[].status',
  'repositories[].entries[].reason',
  'repositories[].entries[].introduction.shortSha',
  'repositories[].entries[].introduction.subject',
  'repositories[].entries[].introduction.tickets',
  'repositories[].entries[].actions.add.ticket',
] as const;

/** The project's parity state, cut to what the app reads. */
export type ProjectParity = Consumed<GetProjectParityResponses[200], typeof GET_PROJECT_PARITY>;

/** One repository's parity at its newest release. */
export type RepositoryParity = NonNullable<ProjectParity['repositories']>[number];

/** One entry of a repository's parity. */
export type ParityEntry = NonNullable<RepositoryParity['entries']>[number];

/** `FILE_PARITY_TICKET` (`fileParityTicket`): the ticket filed (201), or filed before (200). */
export const FILE_PARITY_TICKET = ['kind', 'ticket'] as const;

/** A filed ticket action. */
export type ParityTicket = Consumed<FileParityTicketResponses[201], typeof FILE_PARITY_TICKET>;

/**
 * `IGNORE_PARITY_ENTRY` (`ignoreParityEntry`): the maintenance branch the exclusion is committed on
 * and the release request that ships it.
 */
export const IGNORE_PARITY_ENTRY = ['branch', 'request'] as const;

/** An ignore action. */
export type ParityIgnore = Consumed<IgnoreParityEntryResponses[201], typeof IGNORE_PARITY_ENTRY>;

/** A refused parity action (409: already ignored, or another call is at it): its `message`. */
export const PARITY_REFUSAL = ['message'] as const;
