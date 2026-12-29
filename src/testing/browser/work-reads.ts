import type { HttpRequest } from '@angular/common/http';
import type { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { OPEN_WORK_QUERIES } from '$core/work/work-queries';
import { wireQuery } from '../project-work';
import { goldenMaster } from './golden-master';

/**
 * The reads of the merged work list every work page makes (qits-5108, qits-5892): the four
 * open reads `SelectedWork` merges (`OPEN_WORK_QUERIES`) and its whole list (the Archive, or an item
 * the open reads do not hold). Not the shell's desk badge, which reads all projects (`listWork`,
 * qits-5417), nor a narrower
 * read a pattern makes of its own (the project card's REFINED work, an error issue's tickets),
 * which its spec answers.
 */
const QUERIES: ReadonlySet<string> = new Set([
  '',
  ...OPEN_WORK_QUERIES.map((query) => new URLSearchParams(wireQuery(query)).toString()),
]);

/**
 * Whether `url` is one of those reads: of whichever projects (`projectId` omitted), of exactly the
 * one, or of all (`null`).
 */
export function isWorkListUrl(url: string, projectId?: string | null): boolean {
  const [path, search = ''] = url.split('?');
  const query = new URLSearchParams(search);
  const projects = query.getAll('project').join();
  if (path !== '/projects/api/work' || query.get('order') !== 'tree') return false;
  if (projectId !== undefined && projects !== (projectId ?? '')) return false;
  query.delete('project');
  query.delete('order');
  return QUERIES.has(query.toString());
}

/** A request matcher for {@link isWorkListUrl}. */
export const readsWorkList = (projectId: string | null) => (request: HttpRequest<unknown>) =>
  request.method === 'GET' && isWorkListUrl(request.urlWithParams, projectId);

/**
 * The project's work-list reads now open (at least one), answered together by `flush`: a spec
 * that held the one read before qits-5108 holds these instead.
 *
 * Each is answered with the whole recording, as it is: the golden-master guard takes a recording
 * or a part of one, never a filtered copy, and no recording narrows the list by these
 * queries yet. `SelectedWork` merges its reads by id, so the page draws the recording's work once. A closed item the open reads would not hold
 * in production is drawn here as it was before qits-5108.
 */
export function workListReads(
  http: HttpTestingController,
  projectId: string | null,
): {
  readonly reads: readonly TestRequest[];
  flush(body: object | null, options?: { status: number; statusText: string }): void;
} {
  const reads = http.match(readsWorkList(projectId));
  if (!reads.length)
    throw new Error(`no open read of the work list of ${projectId ?? 'all projects'}`);
  return {
    reads,
    // A failure (a `null` body with a status of 400 or more) fails every one of them.
    flush: (body, options) => {
      for (const read of reads) if (!read.cancelled) read.flush(body, options);
    },
  };
}

/** Recorded as the read of an error issue's tickets, which stays a project's own. */
const FROM_ISSUE = 'a ticket made from an error issue';

/** The work list `state` records. */
export const workGoldenMaster = (state: string) =>
  goldenMaster(state, state === FROM_ISSUE ? 'listProjectWork' : 'listWork');
