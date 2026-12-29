import { wholeNumber } from './node-settings';
import type { AllotmentEntry } from './nodes.consumes';

/**
 * The allotments of memory on one node, in words and numbers (nodes-65, nodes-control's contract
 * §14.11): each service has at most one percentage of the usable memory there.
 */
export const ALLOTMENT = { min: 0, max: 100 } as const;

export const allotmentOf = (text: string) =>
  wholeNumber(text.replace(/%\s*$/, ''), ALLOTMENT.min, ALLOTMENT.max);

/** What a service signs in as: the subject of its token, as nodes-control takes it. */
export function allottedServiceOf(text: string): string | null {
  const name = text.trim();
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(name) ? name : null;
}

/**
 * The percentage that `row`'s service still gets when all the others use the whole of theirs: 100
 * less their sum, at most its own and at least 0. Null without an allotment.
 */
export function keptPercent(row: AllotmentEntry, rows: readonly AllotmentEntry[]): number | null {
  if (row.percent === null) return null;
  const others = rows
    .filter((each) => each.service !== row.service)
    .reduce((sum, each) => sum + (each.percent ?? 0), 0);
  return Math.max(0, Math.min(row.percent, 100 - others));
}

/** `8192 MiB`, or a dash for what is not known. */
export const mib = (value: number | null): string => (value === null ? '–' : `${value} MiB`);

/** The services with containers on the node that have no allotment: switched on, they get nothing new. */
export const withoutAllotment = (rows: readonly AllotmentEntry[]): readonly AllotmentEntry[] =>
  rows.filter((row) => row.percent === null);

/** The largest new job, and the largest other container, that a service can get on a node. */
export interface Largest {
  readonly job: number | null;
  readonly other: number | null;
}

/**
 * What `row`'s service can get under the percentages of the node. While they are switched off,
 * nodes-control answers with what is free alone, so what they would leave of it is worked out here:
 * nothing without a percentage, else all of it for a job, and what its containers leave of the
 * percentage for another container. Nobody waits for memory while they are off.
 */
export function largest(row: AllotmentEntry, applies: boolean): Largest {
  const { newJobMb, newPermanentMb, allottedMb, usedMb } = row;
  if (applies || newJobMb === null || newPermanentMb === null) {
    return { job: newJobMb, other: newPermanentMb };
  }
  if (allottedMb === null) return { job: 0, other: 0 };
  return { job: newJobMb, other: Math.min(newPermanentMb, Math.max(0, allottedMb - usedMb)) };
}
