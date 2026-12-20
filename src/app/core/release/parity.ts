import { QitsApiError } from '@qits/angular';
import type { ParityEntry, ProjectParity, RepositoryParity } from './parity.consumes';

/**
 * Pure helpers of the CLI/landing feature parity views (qits-3721): the Feature parity page, the
 * release request's Reports tab and the Components tiles' `<n> unmatched` badge.
 */

/** The fields that name an entry: provider, operation and the app that makes it. */
export interface ParityKey {
  readonly provider?: string;
  readonly operationId?: string;
  readonly madeBy?: string;
}

/** An entry's key, as qits-release names it (`provider + operationId + madeBy`). */
export function parityKey(entry: ParityKey): string {
  return `${entry.provider ?? ''} ${entry.operationId ?? ''} ${entry.madeBy ?? ''}`;
}

/** Whether an entry is still unmatched (not ignored). */
export function isUnmatched(entry: { readonly status?: string }): boolean {
  return entry.status === 'unmatched';
}

/**
 * The repository `nameOrId` names in the project's parity (by id or by name), or undefined when
 * the project's view holds no report of it (not a mirrored app, or not released with a report).
 */
export function repositoryParity(
  parity: ProjectParity | undefined,
  nameOrId: string | undefined,
): RepositoryParity | undefined {
  if (!nameOrId) return undefined;
  return (parity?.repositories ?? []).find(
    (repository) => repository.repoId === nameOrId || repository.repoName === nameOrId,
  );
}

/** Each repository's unmatched count, by its id and by its name (ignored entries do not count). */
export function unmatchedCounts(parity: ProjectParity | undefined): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const repository of parity?.repositories ?? []) {
    const count = repository.unmatched ?? 0;
    if (repository.repoId) counts.set(repository.repoId, count);
    if (repository.repoName) counts.set(repository.repoName, count);
  }
  return counts;
}

/** Entries in the order the views list them: unmatched first, then by provider and operation. */
export function entriesInOrder<
  E extends { readonly provider?: string; readonly operationId?: string; readonly status?: string },
>(entries: readonly E[] | undefined): readonly E[] {
  return [...(entries ?? [])].sort(
    (a, b) =>
      Number(isUnmatched(b)) - Number(isUnmatched(a)) ||
      (a.provider ?? '').localeCompare(b.provider ?? '') ||
      (a.operationId ?? '').localeCompare(b.operationId ?? ''),
  );
}

/** The ticket ids an entry's introducing commit names, joined: `qits-3830`; empty when none. */
export function introducingTickets(entry: {
  readonly introduction?: { readonly tickets?: readonly string[] } | null;
}): readonly string[] {
  return entry.introduction?.tickets ?? [];
}

/** What a Ticket action files. */
export type TicketKind = 'add' | 'remove';

/** The body of Add / Remove for `entry`. */
export function ticketRequest(entry: ParityKey, kind: TicketKind) {
  return {
    provider: entry.provider ?? '',
    operationId: entry.operationId ?? '',
    madeBy: entry.madeBy ?? '',
    kind,
  };
}

/** The body of Ignore for `entry`, with its reason (trimmed). */
export function ignoreRequest(entry: ParityKey, reason: string) {
  return {
    provider: entry.provider ?? '',
    operationId: entry.operationId ?? '',
    madeBy: entry.madeBy ?? '',
    reason: reason.trim(),
  };
}

/** What a button says it will do, for its tooltip. */
export function actionTitle(entry: ParityEntry, action: TicketKind | 'ignore'): string {
  const operation = `${entry.provider ?? ''} ${entry.operationId ?? ''}`;
  switch (action) {
    case 'add':
      return `File a ticket to make ${operation} in ${entry.lackedBy ?? 'the other app'}`;
    case 'remove':
      return `File a ticket to stop making ${operation} in ${entry.madeBy ?? 'this app'}`;
    case 'ignore':
      return `Exclude ${operation} from the parity check of ${entry.lackedBy ?? 'the other app'}, with a reason (admins only)`;
  }
}

/** Ignoring needs a person's admin sign-in: what a 403 says. */
export const IGNORE_FORBIDDEN =
  'Ignoring a parity entry needs a person’s admin sign-in (qits:admin).';

/** Whether a write was refused for the viewer's roles. */
export function isForbidden(error: unknown): boolean {
  return error instanceof QitsApiError && error.status === 403;
}

/**
 * A refused parity action in the page's words: a 403 (Ignore: admins only; a ticket: not a member
 * of the project), a 409 with the service's message (already ignored, or another call is at it),
 * a 404 (the entry is no longer unmatched in the current view), else the service's message.
 */
export function parityRefusal(action: TicketKind | 'ignore', error: unknown): string {
  const refused = error instanceof QitsApiError ? error : undefined;
  const message = ((refused?.error ?? undefined) as { message?: string } | undefined)?.message;
  if (refused?.status === 403) {
    return action === 'ignore'
      ? IGNORE_FORBIDDEN
      : 'Filing a parity ticket needs a person or an agent of this project.';
  }
  if (refused?.status === 404) {
    return 'This entry is no longer in the project’s parity view; read it again.';
  }
  const what =
    action === 'ignore' ? 'The entry could not be ignored.' : 'The ticket could not be filed.';
  return message ? `${what} ${message}` : what;
}
