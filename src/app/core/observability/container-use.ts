import { formatBytes } from '$core/artifacts/artifact-listings';
import type { UsageContainer, UsageOwner } from './observability.consumes';

/** What a container can belong to, as qits-observability names it (nodes-146). */
export type OwnerKind = 'deployment' | 'workspace' | 'release';

/** The figures of an owner, or of one version of it. */
export type Use = NonNullable<UsageOwner['use']>;

/** A figure of an owner, by its path in the answer. */
type UsePath =
  `use.${'workingSetBytes' | 'usageBytes' | 'limitBytes' | 'workingSetPeakBytes' | 'oomKills' | 'limitHits' | 'cpuCores' | 'diskReadBytes' | 'diskWriteBytes'}`;

/** One line of `app-container-use`: a figure with its name. */
export interface UseLine {
  readonly name: string;
  readonly text: string;
  /** What the figure comes from, for its marks. */
  readonly from: readonly UsePath[];
  /** It is one that somebody has to look at. */
  readonly alarming?: boolean;
}

const NOT_KNOWN = 'not known';

/** An amount: a real 0 is `0 B`, and one nobody knows is not a number. */
const amount = (bytes: number | null | undefined) =>
  bytes == null ? NOT_KNOWN : formatBytes(bytes);

const share = (part: number, whole: number) =>
  whole ? ` (${Math.round((part / whole) * 100)}%)` : '';

const times = (n: number) => (n === 0 ? 'never' : n === 1 ? 'once' : `${n} times`);

const runs = (container: UsageContainer) => container.state === 'running';

/** Processors: `0` only for none at all. */
export function coresText(cores: number | null | undefined): string {
  if (cores == null) return NOT_KNOWN;
  return cores > 0 && cores < 0.01 ? 'less than 0.01' : cores === 0 ? '0' : cores.toFixed(2);
}

/** `12 MiB read, 3 MiB written`. */
function diskText(use: UsageContainer['use']): string {
  return use?.diskReadBytes == null || use.diskWriteBytes == null
    ? NOT_KNOWN
    : `${formatBytes(use.diskReadBytes)} read, ${formatBytes(use.diskWriteBytes)} written`;
}

/**
 * `1.25 GiB of 4 GiB (31%)`; `not known` when it was not read, and never 0. A sum has no limit as
 * soon as one of its containers has none, so it says how many have none.
 */
function memoryText(use: UsageContainer['use'], running: readonly UsageContainer[]): string {
  if (use?.workingSetBytes == null) return NOT_KNOWN;
  const now = formatBytes(use.workingSetBytes);
  if (use.limitBytes != null)
    return `${now} of ${formatBytes(use.limitBytes)}${share(use.workingSetBytes, use.limitBytes)}`;
  const without = running.filter((each) => each.use?.limitBytes == null).length;
  return without < running.length
    ? `${now}, ${without} of ${running.length} without a limit`
    : `${now}, no limit`;
}

/** The processors of a sum. A container that was read only once has none yet: it is named. */
function processorsText(use: Use, running: readonly UsageContainer[]): string {
  const fresh = running.filter((each) => each.use?.cpuCores == null);
  if (!fresh.length) return coresText(use.cpuCores);
  if (use.cpuCores == null) return 'not known yet';
  return `${coresText(use.cpuCores)}, and not known yet of ${fresh.map((each) => each.name).join(', ')}`;
}

/**
 * The figures of `containers`, whose sum is `use`, in lines. While none of them runs there is no
 * use of now, but still the highest one and the kills.
 */
export function useLines(use: Use, containers: readonly UsageContainer[]): UseLine[] {
  const lines: UseLine[] = [];
  const running = containers.filter(runs);
  if (use.running) {
    lines.push(
      {
        name: 'Memory',
        text: memoryText(use, running),
        from: ['use.workingSetBytes', 'use.limitBytes'],
      },
      { name: 'With cached files', text: amount(use.usageBytes), from: ['use.usageBytes'] },
      { name: 'Processors', text: processorsText(use, running), from: ['use.cpuCores'] },
      {
        name: 'Disk since the start',
        text: diskText(use),
        from: ['use.diskReadBytes', 'use.diskWriteBytes'],
      },
    );
  }
  const kills = use.oomKills ?? 0;
  const hits = use.limitHits ?? 0;
  lines.push(
    {
      name: containers.length > 1 ? 'Highest memory of one container' : 'Highest memory',
      text: amount(use.workingSetPeakBytes),
      from: ['use.workingSetPeakBytes'],
    },
    {
      name: 'Killed for memory',
      text: times(kills),
      from: ['use.oomKills'],
      alarming: kills > 0,
    },
    {
      name: 'Reached its limit',
      text: hits ? `${times(hits)}, cached files count too` : 'never',
      from: ['use.limitHits'],
    },
  );
  return lines;
}

/** What one container uses, in short pieces; of one that does not run, what it reached. */
export function containerFigures(container: UsageContainer): string[] {
  const use = container.use;
  const highest = `highest ${amount(use?.workingSetPeakBytes)}`;
  if (container.state === 'ended') return ['ended', highest];
  return [
    memoryText(use, [container]),
    highest,
    use?.cpuCores == null
      ? 'processors not known yet'
      : `${coresText(use.cpuCores)} ${use.cpuCores === 1 ? 'processor' : 'processors'}`,
    `disk ${diskText(use)}`,
  ];
}

/** When the figures of now were read: the oldest reading in them, null while nothing runs. */
export function readAt(containers: readonly UsageContainer[]): string | null {
  const times = containers.filter(runs).flatMap((each) => each.seenAt ?? []);
  return times.length ? times.reduce((a, b) => (Date.parse(a) <= Date.parse(b) ? a : b)) : null;
}
