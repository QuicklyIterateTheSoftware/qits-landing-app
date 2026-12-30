import { memoryBytes } from './memory';
import type { UsageContainer, UsageOwner } from './observability.consumes';

/** What a container can belong to, as qits-observability names it (nodes-146). */
export type OwnerKind = 'deployment' | 'workspace' | 'release';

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

const share = (part: number | null | undefined, whole: number | null | undefined) =>
  part != null && whole ? ` (${Math.round((part / whole) * 100)}%)` : '';

const times = (n: number) => (n === 0 ? 'never' : n === 1 ? 'once' : `${n} times`);

/** `1.25 GiB of 4 GiB (31%)`; `not known` when it was not read, and never 0. */
export function memoryLine(use: UsageOwner['use'] | UsageContainer['use']): string {
  if (use?.workingSetBytes == null) return 'not known';
  const now = memoryBytes(use.workingSetBytes);
  return use.limitBytes == null
    ? `${now}, no limit`
    : `${now} of ${memoryBytes(use.limitBytes)}${share(use.workingSetBytes, use.limitBytes)}`;
}

/**
 * The figures of an owner in lines. While none of its containers runs there is no use of now, but
 * still the highest one and the kills of the last day.
 */
export function useLines(owner: UsageOwner): UseLine[] {
  const use = owner.use;
  const lines: UseLine[] = [];
  if (use?.running) {
    lines.push(
      { name: 'Memory', text: memoryLine(use), from: ['use.workingSetBytes', 'use.limitBytes'] },
      {
        name: 'With cached files',
        text: use.usageBytes == null ? 'not known' : memoryBytes(use.usageBytes),
        from: ['use.usageBytes'],
      },
      {
        name: 'Processors',
        text: use.cpuCores == null ? 'not known' : use.cpuCores.toFixed(2),
        from: ['use.cpuCores'],
      },
      {
        name: 'Disk since the start',
        text:
          use.diskReadBytes == null || use.diskWriteBytes == null
            ? 'not known'
            : `${memoryBytes(use.diskReadBytes)} read, ${memoryBytes(use.diskWriteBytes)} written`,
        from: ['use.diskReadBytes', 'use.diskWriteBytes'],
      },
    );
  }
  const kills = use?.oomKills ?? 0;
  const hits = use?.limitHits ?? 0;
  lines.push(
    {
      name:
        (owner.containers?.length ?? 0) > 1 ? 'Highest memory of one container' : 'Highest memory',
      text: use?.workingSetPeakBytes == null ? 'not known' : memoryBytes(use.workingSetPeakBytes),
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
