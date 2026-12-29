import type { HttpRequest } from '@angular/common/http';
import type { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { GoldenMasters } from '@qits/angular/testing';

/**
 * qits-projects' work list door as the specs answer it (qits-5108): the app reads a project's work
 * narrowed by a query (`work-queries.ts`), so a spec answers each read with the part of a recorded
 * (or derived) list that the door's query keeps, as qits-projects-goservice filters it
 * (`internal/work/reads.go`): `active=true` keeps the items not VERIFIED, DONE or DROPPED;
 * `archetype` and `status` keep the items of that archetype, of that status. No other filter is
 * read by the app's work reads.
 */

/** The statuses `active=true` leaves out. */
const CLOSED: ReadonlySet<string> = new Set(['VERIFIED', 'DONE', 'DROPPED']);

/** An entry as far as the door's filters read it. */
interface Filtered {
  readonly archetype?: string;
  readonly status?: string;
}

/** Whether qits-projects' list door answers `entry` for the query `query`. */
export function keptBy(query: URLSearchParams | Readonly<Record<string, string>>) {
  const params = query instanceof URLSearchParams ? query : new URLSearchParams({ ...query });
  const active = params.get('active') === 'true';
  const archetype = params.get('archetype')?.trim().toUpperCase();
  const status = params.get('status')?.trim().toUpperCase();
  return (entry: Filtered): boolean =>
    (!active || !CLOSED.has(entry.status ?? '')) &&
    (!archetype || entry.archetype === archetype) &&
    (!status || entry.status === status);
}

/** `body` as the door answers it for `query`: its entities that the query keeps. */
export function answeredFor<T extends { readonly entities?: readonly Filtered[] }>(
  body: T,
  query: URLSearchParams | Readonly<Record<string, string>>,
): T {
  const keeps = keptBy(query);
  return { ...body, entities: body.entities?.filter(keeps) };
}

/** The path of the project `projectId`'s own work list, which the project card and an error read. */
const ownPath = (projectId: string) => `/projects/api/projects/${projectId}/work`;

/** The merged work list the work pages read (qits-5892), as a message names it. */
export const projectWorkPath = (projectId: string | null) =>
  `/projects/api/work${projectId === null ? '' : `?project=${projectId}`}`;

/**
 * Whether `request` reads the work of the project `projectId`, whatever else its query says: the
 * merged list as the work pages read it (`order=tree`) for that one project, or the project's own
 * list. **`null` is all projects**: the merged list with no project named. The shell's desk badge
 * reads the same door without the order, and is neither.
 */
export const readsProjectWork = (projectId: string | null) => (request: HttpRequest<unknown>) => {
  if (request.method !== 'GET') return false;
  const [path, search] = request.urlWithParams.split('?');
  if (projectId !== null && path === ownPath(projectId)) return true;
  const query = new URLSearchParams(search ?? '');
  return (
    path === '/projects/api/work' &&
    query.get('order') === 'tree' &&
    query.getAll('project').join() === (projectId ?? '')
  );
};

/** The query of a request's URL. */
export const queryOf = (request: TestRequest) =>
  new URLSearchParams(request.request.urlWithParams.split('?')[1] ?? '');

/**
 * Answers every read of the project `projectId`'s work list now open, each with the part of `body`
 * its query keeps ({@link answeredFor}). Fails when none is open. How many it answered.
 */
export function flushProjectWork<T extends { readonly entities?: readonly Filtered[] }>(
  http: HttpTestingController,
  projectId: string | null,
  body: T,
): number {
  const reads = http.match(readsProjectWork(projectId));
  if (!reads.length) throw new Error(`no open read of ${projectWorkPath(projectId)}`);
  for (const read of reads) read.flush(answeredFor(body, queryOf(read)));
  return reads.length;
}

/** A query of the work list door, as a read passes it. */
type Query = Readonly<Record<string, string | number | boolean | readonly string[] | undefined>>;

/** A query of the work list door as the wire spells it: each value a string. */
export const wireQuery = (query: Query) =>
  Object.fromEntries(Object.entries(query).map(([key, value]) => [key, String(value)]));

/**
 * `masters` with `state`'s work list narrowed by `query` (qits-5108), **which no golden
 * master records yet**: qits-projects-goservice records its work states unfiltered, and serves
 * these filters (`active`, `archetype`, `status`) on the same seed. So the request is the recorded
 * one with `query`, and the answer the recorded one with the entities the door keeps for it
 * ({@link answeredFor}), each as recorded: what the provider answers when it verifies the
 * interaction. A recording of the narrowed read replaces this once the provider records one.
 * Every other operation and state is `masters`' own.
 */
export function narrowedTo(masters: GoldenMasters, state: string, query: Query): GoldenMasters {
  const wire = wireQuery(query);
  const narrowed = (s: string, operationId: string) =>
    s === state && (operationId === 'listWork' || operationId === 'listProjectWork');
  return {
    operation: (s, operationId) => {
      const op = masters.operation(s, operationId);
      return narrowed(s, operationId) ? { ...op, query: { ...op.query, ...wire } } : op;
    },
    body: (s, operationId) => {
      const body = masters.body(s, operationId);
      return narrowed(s, operationId)
        ? answeredFor(body as { entities?: readonly Filtered[] }, wire)
        : body;
    },
    text: (s, operationId) => masters.text(s, operationId),
  };
}

/** No read of the project `projectId`'s work list is open. */
export function expectNoProjectWorkRead(
  http: HttpTestingController,
  projectId: string | null,
): void {
  const open = http.match(readsProjectWork(projectId));
  if (open.length) {
    throw new Error(
      `expected no read of ${projectWorkPath(projectId)}, found ${open
        .map((read) => read.request.urlWithParams)
        .join(', ')}`,
    );
  }
}

/** Fails every read of the project `projectId`'s work list now open with `status`. How many. */
export function failProjectWork(
  http: HttpTestingController,
  projectId: string | null,
  status = 500,
  statusText = 'Server Error',
): number {
  const reads = http.match(readsProjectWork(projectId));
  if (!reads.length) throw new Error(`no open read of ${projectWorkPath(projectId)}`);
  for (const read of reads) read.flush(null, { status, statusText });
  return reads.length;
}

/** Every read of the project `projectId`'s work list now open, left for the spec to answer. */
export function projectWorkReads(
  http: HttpTestingController,
  projectId: string | null,
): TestRequest[] {
  const reads = http.match(readsProjectWork(projectId));
  if (!reads.length) throw new Error(`no open read of ${projectWorkPath(projectId)}`);
  return reads;
}

/** Answers each of `reads` with the part of `body` its query keeps ({@link answeredFor}). */
export function flushEach<T extends { readonly entities?: readonly Filtered[] }>(
  reads: readonly TestRequest[],
  body: T,
): void {
  for (const read of reads) if (!read.cancelled) read.flush(answeredFor(body, queryOf(read)));
}

/**
 * Answers the project `projectId`'s work as a page first reads it ({@link flushProjectWork}), and
 * then the whole list too when the page asked for it after the open reads answered (the page of an
 * item they do not hold, `SelectedWork.wantClosedWhenMissing`, qits-5108), from the same `body`.
 */
export async function answerProjectWork<T extends { readonly entities?: readonly Filtered[] }>(
  http: HttpTestingController,
  projectId: string | null,
  body: T,
): Promise<void> {
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  flushProjectWork(http, projectId, body);
  for (let round = 0; round < 3; round++) {
    await settle();
    TestBed.tick();
    await settle();
    const more = http.match(readsProjectWork(projectId));
    if (!more.length) return;
    flushEach(more, body);
  }
}
