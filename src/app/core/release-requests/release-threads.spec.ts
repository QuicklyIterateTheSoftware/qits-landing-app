import type { ReleaseRequestState } from '../../api/release';
import { addressOf } from './release-request-writes';
import { QitsApiError } from '@qits/angular';
import type { ReleaseRequest } from './release-request.consumes';
import {
  anchorLabel,
  closedToComments,
  inThreadOrder,
  putIntoThreads,
  startedThread,
  startThreadParams,
  takesComments,
  threadAnchor,
  threadOfAnchor,
  threadRefusal,
  THREADS_RESOLVED,
  threadsOnFile,
  threadsParams,
  unresolvedThread,
  unresolvedThreads,
  withThread,
  withThreadComment,
} from './release-threads';
import type { ReviewAnchor, ReviewThread } from './release-threads.consumes';

// Pure rules, so hand-built threads.

const FOLD = 'f01d000000000000000000000000000000000001';
const EARLIER = 'f01d000000000000000000000000000000000002';

const comment = (id: string, body = 'Why?'): ReviewThread['comments'][number] => ({
  id,
  author: 'dana',
  authorAgentId: null,
  body,
  createdAt: '2026-01-01T00:00:00Z',
  editedAt: null,
});

const thread = (id: string, more: Partial<ReviewThread> = {}): ReviewThread => ({
  id,
  startedAt: '2026-01-01T00:00:00Z',
  resolved: false,
  resolvedBy: null,
  resolvedByAgentId: null,
  resolvedAt: null,
  anchor: null,
  comments: [comment(`${id}-1`)],
  ...more,
});

const on = (more: Partial<ReviewAnchor> = {}): ReviewAnchor => ({
  path: 'src/app.go',
  lineStart: 3,
  lineEnd: 4,
  sha: FOLD,
  outdated: false,
  ...more,
});

const ids = (threads: readonly ReviewThread[]) => threads.map((t) => t.id);

describe('review threads', () => {
  it('takes comments in every open state without a version, and in no other', () => {
    for (const state of [
      'QUEUED',
      'PENDING',
      'FOLDED',
      'CONFLICTED',
      'SOURCE_MISSING',
      'REJECTED',
      'READY',
      'FAILED',
    ] as const) {
      expect(takesComments({ state, version: null })).toBe(true);
      expect(takesComments({ state, version: '2026.101.1' })).toBe(false);
    }
    for (const state of ['WITHDRAWN', 'FINALIZED', 'OBSOLETE', 'RELEASED'] as const) {
      expect(takesComments({ state, version: null })).toBe(false);
    }
  });

  it('takes none in a state it does not know', () => {
    expect(
      closedToComments({ state: 'SOME_NEW_STATE' as ReleaseRequestState, version: null }),
    ).toBe('This request is some new state, so it takes no new comments.');
  });

  it('says why a request takes no comments', () => {
    expect(closedToComments({ state: 'READY', version: null })).toBeNull();
    expect(closedToComments({ state: 'WITHDRAWN', version: null })).toBe(
      'This request is withdrawn, so it takes no new comments.',
    );
    expect(closedToComments({ state: 'RELEASED', version: '2026.101.1' })).toBe(
      'This request was released as 2026.101.1, so it takes no new comments.',
    );
    expect(closedToComments({ state: '' as ReleaseRequestState, version: null })).toBe(
      'This request is not open, so it takes no new comments.',
    );
  });

  it('orders the unresolved first, then the resolved, oldest first in each', () => {
    const threads = [
      thread('resolved-old', { resolved: true, startedAt: '2026-01-01T00:00:00Z' }),
      thread('new', { startedAt: '2026-01-03T00:00:00Z' }),
      thread('resolved-new', { resolved: true, startedAt: '2026-01-04T00:00:00Z' }),
      // A fraction of a second later than `old`, though its text sorts before it.
      thread('old-too', { startedAt: '2026-01-02T00:00:00.5Z' }),
      thread('old', { startedAt: '2026-01-02T00:00:00Z' }),
      thread('undated', { startedAt: undefined }),
    ];
    expect(ids(inThreadOrder(threads))).toEqual([
      'old',
      'old-too',
      'new',
      'undated',
      'resolved-old',
      'resolved-new',
    ]);
    expect(threads[0].id).toBe('resolved-old');
  });

  it('names an anchor by its file and lines', () => {
    expect(anchorLabel(on())).toBe('src/app.go:3-4');
    expect(anchorLabel(on({ lineEnd: 3 }))).toBe('src/app.go:3');
    expect(anchorLabel({ path: 'src/app.go', lineStart: 3 })).toBe('src/app.go:3');
    expect(anchorLabel(null)).toBe('');
    expect(anchorLabel(undefined)).toBe('');
  });

  it('counts the unresolved threads from the request’s requirement, none as undefined', () => {
    const request = (satisfied: boolean, detail: string[]) =>
      ({
        approvalRequirements: [
          { id: 'manual-review', detail: ['a', 'b', 'c'] },
          { id: THREADS_RESOLVED, satisfied, detail },
        ],
      }) as ReleaseRequest;
    expect(unresolvedThreads(request(false, ['thread 1', 'thread 2']))).toBe(2);
    expect(unresolvedThreads(request(true, []))).toBeUndefined();
    expect(unresolvedThreads(request(false, []))).toBeUndefined();
    expect(unresolvedThreads({ approvalRequirements: [] })).toBeUndefined();
    expect(unresolvedThreads({})).toBeUndefined();
    expect(unresolvedThreads(undefined)).toBeUndefined();
  });

  it('reads the thread a requirement’s detail names', () => {
    const id = '00000000-0000-4000-8000-000000000031';
    expect(unresolvedThread(`thread ${id} at src/app.go:3-4 (outdated): Why?`)).toEqual({
      id,
      text: 'src/app.go:3-4 (outdated): Why?',
    });
    expect(unresolvedThread(`thread ${id}: Look at that: why?`)).toEqual({
      id,
      text: 'Look at that: why?',
    });
    expect(unresolvedThread('something else')).toEqual({ id: null, text: 'something else' });
  });

  it('puts a written thread and comment into the read answer', () => {
    const answer = { threads: [thread('a'), thread('b')] };
    expect(withThread(answer, thread('c'))?.threads?.map((t) => t.id)).toEqual(['a', 'b', 'c']);
    const resolved = withThread(answer, thread('a', { resolved: true }));
    expect(resolved?.threads?.map((t) => t.resolved)).toEqual([true, false]);

    const replied = withThreadComment(answer, 'b', comment('b-2', 'Because.'));
    expect(replied?.threads?.[1].comments?.map((c) => c.id)).toEqual(['b-1', 'b-2']);
    const edited = withThreadComment(replied, 'b', comment('b-1', 'Why not?'));
    expect(edited?.threads?.[1].comments?.map((c) => c.body)).toEqual(['Why not?', 'Because.']);

    expect(withThreadComment(answer, 'gone', comment('x'))).toBe(answer);
    expect(withThread(undefined, thread('a'))).toBeUndefined();
    expect(withThreadComment(undefined, 'a', comment('x'))).toBeUndefined();
  });

  it('writes into a read that holds the threads, and makes any other again', () => {
    const read = { hasValue: () => true, update: vi.fn(), reload: vi.fn() };
    const change = () => undefined;
    putIntoThreads(read, change);
    expect(read.update).toHaveBeenCalledWith(change);
    expect(read.reload).not.toHaveBeenCalled();
    const failed = { hasValue: () => false, update: vi.fn(), reload: vi.fn() };
    putIntoThreads(failed, change);
    expect(failed.update).not.toHaveBeenCalled();
    expect(failed.reload).toHaveBeenCalledOnce();
  });

  it('names a thread’s place on the page and reads it back', () => {
    expect(threadAnchor('t1')).toBe('thread-t1');
    expect(threadOfAnchor('thread-t1')).toBe('t1');
    expect(threadOfAnchor('check-phase-QA')).toBeUndefined();
    expect(threadOfAnchor('thread-')).toBeUndefined();
    expect(threadOfAnchor(null)).toBeUndefined();
  });

  describe('on a file’s diff', () => {
    const shown = new Set([1, 2, 3, 4, 5]);

    it('goes under its last line on the fold on show', () => {
      const first = thread('first', { anchor: on() });
      const second = thread('second', {
        anchor: on({ lineStart: 4 }),
        startedAt: '2026-01-02T00:00:00Z',
      });
      const { inline, listed } = threadsOnFile([second, first], 'src/app.go', FOLD, shown);
      expect([...inline.keys()]).toEqual([4]);
      expect(ids(inline.get(4)!)).toEqual(['first', 'second']);
      expect(listed).toEqual([]);
    });

    it('is listed when outdated, on another fold, or off the diff', () => {
      const threads = [
        thread('outdated', { anchor: on({ outdated: true }) }),
        thread('another-fold', { anchor: on({ sha: EARLIER }) }),
        thread('off-the-diff', { anchor: on({ lineStart: 40, lineEnd: 41 }) }),
        thread('resolved-earlier', { resolved: true, anchor: on({ sha: EARLIER }) }),
      ];
      const { inline, listed } = threadsOnFile(threads, 'src/app.go', FOLD, shown);
      expect(inline.size).toBe(0);
      expect(ids(listed)).toEqual(['outdated', 'another-fold', 'off-the-diff', 'resolved-earlier']);
    });

    it('is never placed while the fold on show is unknown', () => {
      const unknown = thread('a', { anchor: on({ sha: '' }) });
      expect(threadsOnFile([unknown], 'src/app.go', '', shown).inline.size).toBe(0);
    });

    it('leaves out other files and threads without an anchor', () => {
      const threads = [thread('whole'), thread('other', { anchor: on({ path: 'src/b.go' }) })];
      const { inline, listed } = threadsOnFile(threads, 'src/app.go', FOLD, shown);
      expect(inline.size).toBe(0);
      expect(listed).toEqual([]);
      expect(threadsOnFile(threads, '', FOLD, shown).listed).toEqual([]);
    });
  });

  it('says when a thread was started on another fold than the one on show', () => {
    expect(startedThread(thread('a', { anchor: on() }), FOLD).refolded).toBe(false);
    expect(startedThread(thread('a', { anchor: on() }), EARLIER).refolded).toBe(true);
    expect(startedThread(thread('a'), EARLIER).refolded).toBe(false);
  });

  it('asks for the read comments too, and sends a range only when it is one', () => {
    const address = addressOf({ qualifiedId: 'qits-rr-1', projectSlug: 'qits' });
    expect(threadsParams(address)).toEqual({
      path: { repoId: '-', requestId: 'qits-rr-1' },
      query: { project: 'qits', includeRead: true },
    });
    expect(startThreadParams(address, ' Why? ').body).toEqual({ body: 'Why?' });
    const anchor = { path: 'src/app.go', lineStart: 3 };
    expect(startThreadParams(address, 'Why?', { ...anchor, lineEnd: 3 }).body.anchor).toEqual(
      anchor,
    );
    expect(startThreadParams(address, 'Why?', { ...anchor, lineEnd: 4 }).body.anchor).toEqual({
      ...anchor,
      lineEnd: 4,
    });
  });

  it('says a refusal in the service’s words, else its status', () => {
    const refused = (status: number, body: unknown) =>
      Object.assign(Object.create(QitsApiError.prototype), { status, error: body });
    expect(threadRefusal(refused(403, { message: 'Only the author edits it.' }))).toBe(
      'Only the author edits it.',
    );
    expect(threadRefusal(refused(502, null))).toBe('The service answered 502.');
    expect(threadRefusal(new Error('network'))).toBe('The service is unreachable.');
  });
});
