import type { ReleaseRequest } from './release-request.consumes';
import { refusedBy, type ReleaseAddress } from './release-request-writes';
import type {
  ReviewAnchor,
  ReviewComment,
  ReviewThread,
  ReviewThreads,
} from './release-threads.consumes';

/**
 * Pure rules about a release request's review threads (qits-3668): their order, their anchors,
 * where they are drawn in a file's diff, and the requests of the writes. Nothing here calls a
 * service.
 */

/** The approval requirement a request's unresolved threads show as (qits-3639). */
export const THREADS_RESOLVED = 'threads-resolved';

/** The states a request takes a new thread or a reply in, while it has no version. */
const OPEN_STATES: ReadonlySet<string> = new Set([
  'QUEUED',
  'PENDING',
  'FOLDED',
  'CONFLICTED',
  'SOURCE_MISSING',
  'REJECTED',
  'READY',
  'FAILED',
]);

/** Why the request takes no new comment, as a sentence; null while it takes them. */
export function closedToComments(
  request: Pick<ReleaseRequest, 'state' | 'version'>,
): string | null {
  if (request.version) {
    return `This request was released as ${request.version}, so it takes no new comments.`;
  }
  if (OPEN_STATES.has(request.state ?? '')) return null;
  const state = request.state?.toLowerCase().replaceAll('_', ' ');
  return `This request is ${state || 'not open'}, so it takes no new comments.`;
}

/** Whether the request takes a new thread and replies. Edit and Resolve work in any state. */
export function takesComments(request: Pick<ReleaseRequest, 'state' | 'version'>): boolean {
  return closedToComments(request) === null;
}

/** Oldest first; a thread without a readable start goes last. The sort is stable. */
function byStart(a: ReviewThread, b: ReviewThread): number {
  const at = (thread: ReviewThread) => {
    const time = Date.parse(thread.startedAt ?? '');
    return Number.isNaN(time) ? Number.MAX_SAFE_INTEGER : time;
  };
  return at(a) - at(b);
}

/** The threads as they are listed: the unresolved ones, then the resolved, oldest first in each. */
export function inThreadOrder(threads: readonly ReviewThread[]): readonly ReviewThread[] {
  const sorted = [...threads].sort(byStart);
  return [
    ...sorted.filter((thread) => thread.resolved !== true),
    ...sorted.filter((thread) => thread.resolved === true),
  ];
}

/** An anchor as a person reads it: `src/app.go:3-4`, or `src/app.go:3` for one line. */
export function anchorLabel(
  anchor:
    (Pick<ReviewAnchor, 'path' | 'lineStart'> & { readonly lineEnd?: number }) | null | undefined,
): string {
  if (!anchor?.path) return '';
  const { path, lineStart, lineEnd } = anchor;
  if (!lineStart) return path;
  return lineEnd && lineEnd !== lineStart
    ? `${path}:${lineStart}-${lineEnd}`
    : `${path}:${lineStart}`;
}

/**
 * How many threads are unresolved, from the request itself (its open {@link THREADS_RESOLVED}
 * requirement names each), because reading the threads marks them read. Undefined for none.
 */
export function unresolvedThreads(
  request: Partial<Pick<ReleaseRequest, 'approvalRequirements'>> | undefined,
): number | undefined {
  const requirements = request?.approvalRequirements;
  if (!Array.isArray(requirements)) return undefined;
  const open = requirements.find((r) => r.id === THREADS_RESOLVED && r.satisfied !== true);
  return open?.detail?.length || undefined;
}

/** One entry of the requirement's detail: the thread it names, and what it says about it. */
export interface UnresolvedThread {
  /** Null when the entry names no thread id. */
  readonly id: string | null;
  /** `src/app.go:3-4: Why does the handler not check the caller?` */
  readonly text: string;
}

/** Reads `thread <id> at <path>:<lines>: <first line>`; any other text stays as it is. */
export function unresolvedThread(detail: string): UnresolvedThread {
  const match = /^thread ([0-9a-f-]{36})(?: at |: )(.+)$/s.exec(detail);
  return match ? { id: match[1], text: match[2] } : { id: null, text: detail };
}

/** `answer` with `thread` in it: in place of the one with its id, else last. Unchanged while unread. */
export function withThread(
  answer: ReviewThreads | undefined,
  thread: ReviewThread,
): ReviewThreads | undefined {
  if (!answer) return answer;
  const threads = answer.threads ?? [];
  return {
    ...answer,
    threads: threads.some((t) => t.id === thread.id)
      ? threads.map((t) => (t.id === thread.id ? thread : t))
      : [...threads, thread],
  };
}

/** `answer` with `comment` in the thread `threadId`: in place of the one with its id, else last. */
export function withThreadComment(
  answer: ReviewThreads | undefined,
  threadId: string,
  comment: ReviewComment,
): ReviewThreads | undefined {
  const thread = answer?.threads?.find((t) => t.id === threadId);
  if (!thread) return answer;
  const comments = thread.comments ?? [];
  return withThread(answer, {
    ...thread,
    comments: comments.some((c) => c.id === comment.id)
      ? comments.map((c) => (c.id === comment.id ? comment : c))
      : [...comments, comment],
  });
}

/** The page's read of the threads, as far as a write's answer goes into it. */
interface ThreadsRead {
  hasValue(): boolean;
  update(change: (answer: ReviewThreads | undefined) => ReviewThreads | undefined): void;
  reload(): unknown;
}

/**
 * Puts a write's answer into the page's read of the threads (`change`: {@link withThread} or
 * {@link withThreadComment}); a read holding no threads is made again instead.
 */
export function putIntoThreads(
  read: ThreadsRead,
  change: (answer: ReviewThreads | undefined) => ReviewThreads | undefined,
): void {
  if (read.hasValue()) read.update(change);
  else read.reload();
}

/** The `id` a thread carries on the page, and the URL fragment that opens the page at it. */
export function threadAnchor(threadId: string): string {
  return `thread-${threadId}`;
}

/** The thread id a URL fragment names, or undefined when it names none. */
export function threadOfAnchor(fragment: string | null | undefined): string | undefined {
  return /^thread-(.+)$/.exec(fragment ?? '')?.[1];
}

/** A file's threads, as its diff shows them. */
export interface FileThreads {
  /** The threads drawn under a line, by that line's new number (their last). */
  readonly inline: ReadonlyMap<number, readonly ReviewThread[]>;
  /** The file's other threads, listed above the diff with their position. */
  readonly listed: readonly ReviewThread[];
}

/**
 * The threads anchored in `path`, split for its diff at `fold`. An anchor's line numbers belong to
 * its own `sha`, so a thread goes under its last line only when it is not outdated, its `sha` is the
 * fold on show, and that line is in the diff (`shownLines`, new numbers). Every other one is listed.
 */
export function threadsOnFile(
  threads: readonly ReviewThread[],
  path: string,
  fold: string,
  shownLines: ReadonlySet<number>,
): FileThreads {
  const inline = new Map<number, ReviewThread[]>();
  const listed: ReviewThread[] = [];
  for (const thread of inThreadOrder(threads)) {
    const anchor = thread.anchor;
    if (!anchor || !path || anchor.path !== path) continue;
    const line = anchor.lineEnd;
    if (!anchor.outdated && !!fold && anchor.sha === fold && line && shownLines.has(line)) {
      inline.set(line, [...(inline.get(line) ?? []), thread]);
    } else {
      listed.push(thread);
    }
  }
  return { inline, listed };
}

/** The lines a new thread is about, on the new side of a file of the fold on show. */
export interface AskedAnchor {
  readonly path: string;
  readonly lineStart: number;
  /** Left out for one line. */
  readonly lineEnd?: number;
}

/** What starting a thread came to: the thread, and whether the request folded again meanwhile. */
export interface StartedThread {
  readonly thread: ReviewThread;
  /**
   * The service anchored it on another fold than the one on show, so its lines may not be the ones
   * the person chose. Always false for a thread without an anchor.
   */
  readonly refolded: boolean;
}

/** What {@link StartedThread} says of `thread`, started while the page showed the fold `shown`. */
export function startedThread(
  thread: ReviewThread,
  shown: string | null | undefined,
): StartedThread {
  return { thread, refolded: !!thread.anchor && thread.anchor.sha !== shown };
}

/** `RELEASE_THREADS`' params: every thread with every comment, the read ones too. */
export const threadsParams = (address: ReleaseAddress) => ({
  path: address.path,
  query: { ...address.query, includeRead: true },
});

/** `START_RELEASE_THREAD`'s params; a range of one line sends no `lineEnd`. */
export const startThreadParams = (address: ReleaseAddress, body: string, anchor?: AskedAnchor) => ({
  ...address,
  body: {
    body: body.trim(),
    ...(anchor
      ? {
          anchor: {
            path: anchor.path,
            lineStart: anchor.lineStart,
            ...(anchor.lineEnd && anchor.lineEnd !== anchor.lineStart
              ? { lineEnd: anchor.lineEnd }
              : {}),
          },
        }
      : {}),
  },
});

/** `REPLY_RELEASE_THREAD`'s params. */
export const replyThreadParams = (address: ReleaseAddress, threadId: string, body: string) => ({
  ...address,
  path: { ...address.path, threadId },
  body: { body: body.trim() },
});

/** `EDIT_RELEASE_THREAD_COMMENT`'s params. */
export const editThreadCommentParams = (
  address: ReleaseAddress,
  threadId: string,
  commentId: string,
  body: string,
) => ({
  ...address,
  path: { ...address.path, threadId, commentId },
  body: { body: body.trim() },
});

/** `RESOLVE_RELEASE_THREAD`'s params: true resolves the thread, false opens it again. */
export const resolveThreadParams = (
  address: ReleaseAddress,
  threadId: string,
  resolved: boolean,
) => ({
  ...address,
  path: { ...address.path, threadId },
  body: { resolved },
});

/** Why a write was refused, as a sentence: the service's own words where it sent any. */
export function threadRefusal(error: unknown): string {
  const { status, message } = refusedBy(error);
  if (message) return message;
  return status ? `The service answered ${status}.` : 'The service is unreachable.';
}
