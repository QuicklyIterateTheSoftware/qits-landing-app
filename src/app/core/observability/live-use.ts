import type { Use } from './container-use';
import type { UsageContainer, UsageOwner } from './observability.consumes';

/** A container that runs, as nodes-control's stream of use has it (nodes-153). */
export interface LiveContainer {
  readonly id: string;
  readonly name: string;
  readonly node: string;
  readonly version: string | null;
  readonly seenAt: string;
  readonly use: Use;
}

/**
 * The stream's row of a deployment or a workspace: what runs of it now. The fields are named as in
 * `getContainerUsage`, but the highest memory is only that of about the last minute, and the kills are only
 * those of the containers that run.
 */
export interface LiveUse {
  readonly kind: string;
  readonly id: string;
  readonly use: Use;
  readonly versions: readonly { readonly version: string | null; readonly use: Use }[];
  readonly containers: readonly LiveContainer[];
}

/** What is known of now is the stream's. The highest of the day and all kills are the read's. */
function sum(read: Use | undefined, live: Use): Use {
  if (!read) return live;
  return {
    ...read,
    ...live,
    silent: read.silent,
    workingSetPeakBytes: highest(read.workingSetPeakBytes, live.workingSetPeakBytes),
    oomKills: read.oomKills,
    limitHits: read.limitHits,
  };
}

const isOlder = (a: string, b: string | null | undefined) => !!b && Date.parse(a) < Date.parse(b);

const highest = (a: number | null | undefined, b: number | null | undefined) =>
  a == null || b == null ? (a ?? b ?? null) : Math.max(a, b);

/** The highest memory that the stream told while a page is open, of each sum, version and container. */
export type Highs = ReadonlyMap<string, number>;

/**
 * `row` with the highest memory that it or a row before it had. nodes-control has only that of about the
 * last minute, and the read has it only when it is read again.
 */
export function withHighs(row: LiveUse, before: Highs): { row: LiveUse; highs: Highs } {
  const highs = new Map(before);
  const raise = <T extends { readonly use: Use }>(part: string, of: T): T => {
    const key = JSON.stringify([row.kind, row.id, part]);
    const high = highest(highs.get(key), of.use.workingSetPeakBytes);
    if (high === null) return of;
    highs.set(key, high);
    return { ...of, use: { ...of.use, workingSetPeakBytes: high } };
  };
  return {
    row: {
      ...raise('', row),
      versions: row.versions.map((each) => raise(`version ${each.version}`, each)),
      containers: row.containers.map((each) => raise(`container ${each.id}`, each)),
    },
    highs,
  };
}

/** The containers that the read has as running, and the stream does not know. */
const unknown = (read: UsageOwner | undefined, live: LiveUse | null) => {
  const told = new Set<string | undefined>(live?.containers.map(({ id }) => id));
  return (read?.containers ?? []).filter(({ id, state }) => state === 'running' && !told.has(id));
};

/**
 * `read` with what the stream tells of its containers now. Undefined while the stream lacks one that the
 * read has as running: it ended a moment ago, or its node has not reported to the stream yet, and the
 * sums would be of different containers. Undefined too while the stream has an older reading of one: a
 * nodes-control that is being replaced can tell what was, not what is.
 */
export function withLive(read: UsageOwner | undefined, live: LiveUse): UsageOwner | undefined {
  if (unknown(read, live).length) return undefined;
  const before = new Map((read?.containers ?? []).map((each) => [each.id, each]));
  if (live.containers.some(({ id, seenAt }) => isOlder(seenAt, before.get(id)?.seenAt)))
    return undefined;
  const versions = new Map((read?.versions ?? []).map((each) => [each.version, each.use]));
  const running = live.containers.map((now): UsageContainer => {
    const old = before.get(now.id);
    before.delete(now.id);
    return {
      ...old,
      ...now,
      state: 'running',
      use: { ...now.use, workingSetPeakBytes: sum(old?.use, now.use).workingSetPeakBytes },
    };
  });
  const present = new Set(live.versions.map(({ version }) => version));
  return {
    kind: live.kind,
    id: live.id,
    use: sum(read?.use, live.use),
    versions: [
      ...live.versions.map(({ version, use }) => ({
        version,
        use: sum(versions.get(version), use),
      })),
      ...(read?.versions ?? []).filter(({ version }) => !present.has(version ?? null)),
    ],
    containers: [...running, ...before.values()],
  };
}

/**
 * What the stream tells and the read lacks, as a word that changes with it: a container that is new or not
 * there any more, or a kill. Empty when a new read would say nothing new.
 */
export function missingIn(read: UsageOwner | undefined, live: LiveUse | null): string {
  const known = new Map((read?.containers ?? []).map((each) => [each.id, each]));
  const news = (live?.containers ?? []).flatMap(({ id, use }) => {
    const old = known.get(id);
    const kills = use.oomKills ?? 0;
    return old && kills <= (old.use?.oomKills ?? 0) ? [] : [`${id}:${kills}`];
  });
  const left = unknown(read, live).map(({ id }) => `-${id}`);
  return [...news, ...left].sort().join(' ');
}
