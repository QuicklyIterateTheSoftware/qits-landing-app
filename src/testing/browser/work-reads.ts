import type { HttpRequest } from '@angular/common/http';
import type { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { OPEN_ISSUES_ONLY, OPEN_WORK_QUERIES } from '$core/work/work-queries';
import { wireQuery } from '../project-work';

/**
 * The reads of a project's work list every work page and the shell make (qits-5108): the four
 * open reads `SelectedWork` merges (`OPEN_WORK_QUERIES`), its whole list (the Archive, or an item
 * the open reads do not hold), and the shell's desk badge (`OPEN_ISSUES_ONLY`). Not a narrower
 * read a pattern makes of its own (the project card's REFINED work, an error issue's tickets),
 * which its spec answers.
 */
const QUERIES: ReadonlySet<string> = new Set([
  '',
  ...[...OPEN_WORK_QUERIES, OPEN_ISSUES_ONLY].map((query) =>
    new URLSearchParams(wireQuery(query)).toString(),
  ),
]);

/** Whether `url` is one of those reads, of any project (`projectId` omitted) or of one. */
export function isWorkListUrl(url: string, projectId?: string): boolean {
  const [path, query = ''] = url.split('?');
  const project = path.match(/^\/projects\/api\/projects\/([^/?]+)\/work$/)?.[1];
  return (
    project !== undefined &&
    (projectId === undefined || project === projectId) &&
    QUERIES.has(new URLSearchParams(query).toString())
  );
}

/** A request matcher for {@link isWorkListUrl}. */
export const readsWorkList = (projectId: string) => (request: HttpRequest<unknown>) =>
  request.method === 'GET' && isWorkListUrl(request.urlWithParams, projectId);

/**
 * The project's work-list reads now open (at least one), answered together by `flush`: a spec
 * that held the one read before qits-5108 holds these instead.
 *
 * Each is answered with the whole recording, as it is: the golden-master guard takes a recording
 * or a part of one, never a filtered copy, and no recording narrows `listProjectWork` by these
 * queries yet. `SelectedWork` merges its reads by id, so the page draws the recording's work once;
 * the badge counts the OPEN issues of what it gets. A closed item the open reads would not hold
 * in production is drawn here as it was before qits-5108.
 */
export function workListReads(
  http: HttpTestingController,
  projectId: string,
): {
  readonly reads: readonly TestRequest[];
  flush(body: object | null, options?: { status: number; statusText: string }): void;
} {
  const reads = http.match(readsWorkList(projectId));
  if (!reads.length) throw new Error(`no open read of project ${projectId}'s work list`);
  return {
    reads,
    // A failure (a `null` body with a status of 400 or more) fails every one of them.
    flush: (body, options) => {
      for (const read of reads) if (!read.cancelled) read.flush(body, options);
    },
  };
}
