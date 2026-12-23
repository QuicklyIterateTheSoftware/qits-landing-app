import { qitsOperation } from '@qits/angular';
import {
  addReleaseRequestThreadComment,
  editReleaseRequestThreadComment,
  listReleaseRequestThreads,
  setReleaseRequestThreadResolved,
  startReleaseRequestThread,
} from '../../api/release';
import {
  LIST_RELEASE_THREADS,
  RELEASE_THREAD,
  RELEASE_THREAD_COMMENT,
} from './release-threads.consumes';

/**
 * qits-release's doors about a release request's review threads (qits-3639, qits-3668), declared as
 * operations: the request page's one read of them, and the writes a person makes. A write answers
 * the thread or the comment, never the request.
 */

/**
 * The request's threads (`listReleaseRequestThreads`). The read WRITES: every comment it returns is
 * marked read for the caller. So it runs only while the Comments or Changes tab is open, always with
 * `includeRead` (`threadsParams`), and never for a badge.
 */
export const RELEASE_THREADS = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'listReleaseRequestThreads',
  method: 'GET',
  call: listReleaseRequestThreads,
  consumes: LIST_RELEASE_THREADS,
});

/** Start a thread, on lines of the current fold or without an anchor (`startReleaseRequestThread`). */
export const START_RELEASE_THREAD = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'startReleaseRequestThread',
  method: 'POST',
  call: startReleaseRequestThread,
  consumes: RELEASE_THREAD,
});

/** Reply in a thread (`addReleaseRequestThreadComment`); the answer is the comment. */
export const REPLY_RELEASE_THREAD = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'addReleaseRequestThreadComment',
  method: 'POST',
  call: addReleaseRequestThreadComment,
  consumes: RELEASE_THREAD_COMMENT,
});

/** Edit one's own comment (`editReleaseRequestThreadComment`); the answer is the comment. */
export const EDIT_RELEASE_THREAD_COMMENT = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'editReleaseRequestThreadComment',
  method: 'PATCH',
  call: editReleaseRequestThreadComment,
  consumes: RELEASE_THREAD_COMMENT,
});

/** Resolve a thread or open it again (`setReleaseRequestThreadResolved`); the answer is the thread. */
export const RESOLVE_RELEASE_THREAD = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'setReleaseRequestThreadResolved',
  method: 'PUT',
  call: setReleaseRequestThreadResolved,
  consumes: RELEASE_THREAD,
});
