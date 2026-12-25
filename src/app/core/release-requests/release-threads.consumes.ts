import type {
  ListReleaseRequestThreadsResponses,
  StartReleaseRequestThreadResponses,
} from '../../api/release';
import type { Consumed } from '@qits/angular';

/**
 * What the app reads from each qits-release answer about a release request's review threads
 * (qits-3668): `release-threads.operations.ts` declares these lists as its operations' `consumes`,
 * so nothing else can be read, and their pact spec binds exactly these fields.
 */

/**
 * One thread, as starting, resolving and reopening it answer it: its comments, oldest first, whether
 * it is resolved, by whom and when, and its anchor (null for one about the request as a whole). The
 * anchor's lines are on the new side of the file at `anchor.sha`, and at no other fold. Beside each
 * name, the id of the agent it names (qits-5274), null for anybody else.
 */
export const RELEASE_THREAD = [
  'id',
  'startedAt',
  'resolved',
  'resolvedBy',
  'resolvedByAgentId',
  'resolvedAt',
  'anchor.path',
  'anchor.lineStart',
  'anchor.lineEnd',
  'anchor.sha',
  'anchor.outdated',
  'comments[].id',
  'comments[].author',
  'comments[].authorAgentId',
  'comments[].body',
  'comments[].createdAt',
  'comments[].editedAt',
] as const;

/** Every thread of the request with every comment, each as {@link RELEASE_THREAD}. */
export const LIST_RELEASE_THREADS = [
  'threads[].id',
  'threads[].startedAt',
  'threads[].resolved',
  'threads[].resolvedBy',
  'threads[].resolvedByAgentId',
  'threads[].resolvedAt',
  'threads[].anchor.path',
  'threads[].anchor.lineStart',
  'threads[].anchor.lineEnd',
  'threads[].anchor.sha',
  'threads[].anchor.outdated',
  'threads[].comments[].id',
  'threads[].comments[].author',
  'threads[].comments[].authorAgentId',
  'threads[].comments[].body',
  'threads[].comments[].createdAt',
  'threads[].comments[].editedAt',
] as const;

/** One comment, as a reply and an edit answer it. */
export const RELEASE_THREAD_COMMENT = [
  'id',
  'author',
  'authorAgentId',
  'body',
  'createdAt',
  'editedAt',
] as const;

/** The threads' answer, cut to what the app reads. */
export type ReviewThreads = Consumed<
  ListReleaseRequestThreadsResponses[200],
  typeof LIST_RELEASE_THREADS
>;

/** One review thread. */
export type ReviewThread = Consumed<StartReleaseRequestThreadResponses[201], typeof RELEASE_THREAD>;

/** Where a thread stands: its file and lines, the fold they are on, and whether they were edited. */
export type ReviewAnchor = NonNullable<ReviewThread['anchor']>;

/** One comment of a thread. */
export type ReviewComment = NonNullable<ReviewThread['comments']>[number];
