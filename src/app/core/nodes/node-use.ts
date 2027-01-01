import { formatBytes } from '$core/artifacts/artifact-listings';
import {
  cpuLine,
  fileSystemLine,
  fullest,
  inContainer,
  memoryLine,
  NOT_KNOWN,
  steadyCpu,
  usedPercent,
  type NodeResourcesView,
} from './node-resources';
import type { NodeResourcesEntry } from './nodes.consumes';

/**
 * How busy the machines are, as the top bar's menu draws it (qits-3963, qits-5959, qits-6166): bars
 * and one ring, from what each node's agent last measured (`NODE_RESOURCES`). The words are those
 * of the Nodes pages, with container memory reservations merged into a per-system segmented Memory
 * bar.
 */

/** How full a bar reads: calm below 70 %, a warning up to 90 %, danger above. */
export type UseTone = 'calm' | 'warning' | 'danger';

export function useTone(percent: number | null): UseTone {
  if (percent === null || percent < 70) return 'calm';
  return percent < 90 ? 'warning' : 'danger';
}

/** A share as a whole percent, 0..100; null when it is not known. */
const whole = (percent: number | null | undefined): number | null =>
  percent === null || percent === undefined
    ? null
    : Math.min(100, Math.max(0, Math.round(percent)));

const shareOf = (used: number, total: number): number | null =>
  total > 0 ? whole((100 * used) / total) : null;

/** Semantic color tokens for one consumer or host segment; written in full so Tailwind finds them. */
interface MemoryPalette {
  readonly solid: string;
  readonly soft: string;
  readonly swatch: string;
}

const KNOWN_CONSUMERS: Readonly<
  Record<string, { readonly label: string; readonly palette: MemoryPalette }>
> = {
  'qits-release': {
    label: 'Releases',
    palette: { solid: 'bg-accent', soft: 'bg-accent/30', swatch: 'bg-accent' },
  },
  'qits-workspaces': {
    label: 'Workspaces',
    palette: { solid: 'bg-special', soft: 'bg-special/30', swatch: 'bg-special' },
  },
  'qits-deployments': {
    label: 'Deployments',
    palette: { solid: 'bg-success', soft: 'bg-success/30', swatch: 'bg-success' },
  },
};

const OTHER_CONSUMER_PALETTES: readonly MemoryPalette[] = [
  { solid: 'bg-warning-fill', soft: 'bg-warning-fill/30', swatch: 'bg-warning-fill' },
  { solid: 'bg-code-annotation', soft: 'bg-code-annotation/30', swatch: 'bg-code-annotation' },
  { solid: 'bg-success', soft: 'bg-success/30', swatch: 'bg-success' },
];

const HOST_PALETTE: MemoryPalette = {
  solid: 'bg-fg-faint',
  soft: 'bg-fg-faint',
  swatch: 'bg-fg-faint',
};

const RESERVE_SWATCH = 'bg-surface-active border border-line-strong';

/**
 * Formats two byte counts compactly: shares the unit when both format to the same one
 * (`1.00 / 2.00 GiB`), otherwise keeps both units (`512 MiB / 1.00 GiB`).
 */
export function formatBytePair(used: number, total: number): string {
  const left = formatBytes(used);
  const right = formatBytes(total);
  const leftSpace = left.lastIndexOf(' ');
  const rightSpace = right.lastIndexOf(' ');
  if (
    leftSpace > 0 &&
    rightSpace > 0 &&
    left.slice(leftSpace + 1) === right.slice(rightSpace + 1)
  ) {
    return `${left.slice(0, leftSpace)} / ${right}`;
  }
  return `${left} / ${right}`;
}

/** One consumer or host band inside the segmented Memory bar. */
export interface MemorySegment {
  readonly key: string;
  readonly label: string;
  readonly kind: 'consumer' | 'host';
  /** Width of this segment as a percentage of total machine RAM (0..100). */
  readonly widthPercent: number;
  /** Solid used fill inside a consumer's reserved band (0..100); 100 for host. */
  readonly usedPercent: number;
  readonly solidClass: string;
  readonly softClass: string;
}

/** One compact item in the per-system Memory legend below the bar. */
export interface MemoryLegendItem {
  readonly key: string;
  readonly label: string;
  readonly text: string;
  readonly swatchClass: string;
}

/** Structured segmented Memory bar data when both `memory` and `containerMemory` are present. */
export interface SegmentedMemory {
  readonly segments: readonly MemorySegment[];
  /** Right-aligned OS / unusable reserve width as a percentage of total RAM (0..100). */
  readonly reservePercent: number;
  /** Compact per-system legend entries (consumers, host when > 0, reserve when > 0). */
  readonly legend: readonly MemoryLegendItem[];
  /** Primary summary prefix: `<used> / <total> used · `. */
  readonly usedSummary: string;
  /** Free suffix: `<free> free` normally, or `0 B free (over)` when overcommitted. */
  readonly freeSummary: string;
  /** Whether committed memory (consumers + host) exceeds `usableBytes`. */
  readonly overcommitted: boolean;
}

/** One bar of a machine's row. */
export interface UseBar {
  readonly label: 'CPU' | 'Memory' | 'Storage';
  /** Null while it is not known: the bar is empty then, and the text says so. */
  readonly percent: number | null;
  readonly text: string;
  /** Accessible value text for `aria-valuetext`. */
  readonly valueText: string;
  /** What the text leaves open, as its tooltip. */
  readonly title: string | null;
  /** The fields that it is drawn from. */
  readonly fields: readonly ('cpu' | 'load' | 'memory' | 'fileSystems' | 'containerMemory')[];
  /** Present on the Memory bar when both `memory` and `containerMemory` are known. */
  readonly memory?: SegmentedMemory;
}

/** Builds the merged Memory bar, with per-system segments when `containerMemory` is present. */
function memoryBar(entry: NodeResourcesEntry): UseBar {
  const { memory, containerMemory } = entry;
  const fields = ['memory', 'containerMemory', 'load'] as const;
  const containerNote = inContainer(entry)
    ? 'This machine is a container: its own memory, not that of its host'
    : null;

  if (!memory) {
    return {
      label: 'Memory',
      percent: null,
      text: NOT_KNOWN,
      valueText: NOT_KNOWN,
      title: null,
      fields,
    };
  }

  const percent = shareOf(memory.usedBytes, memory.totalBytes);
  if (!containerMemory || memory.totalBytes <= 0) {
    const line = memoryLine(entry);
    return {
      label: 'Memory',
      percent,
      text: line,
      valueText: line,
      title: containerNote,
      fields,
    };
  }

  const total = memory.totalBytes;
  const usable = Math.max(0, Math.min(containerMemory.usableBytes, total));
  const reserve = Math.max(0, total - usable);
  const consumers = containerMemory.consumers ?? [];
  const others = Math.max(0, containerMemory.othersBytes);
  const free = Math.max(0, containerMemory.freeBytes);
  const consumerLimits = consumers.reduce((sum, each) => sum + Math.max(0, each.limitsBytes), 0);
  const committed = consumerLimits + others;
  const overcommitted = committed > usable;

  // Scale committed bands proportionally into the usable share when overcommitted so the bar never
  // exceeds 100%, keeping the system reserve visible whenever usable > 0.
  const committedScale =
    overcommitted && committed > 0
      ? ((usable > 0 ? usable / total : 1) * 100) / committed
      : 100 / total;
  const reservePercent = overcommitted && usable <= 0 ? 0 : (reserve / total) * 100;

  const segments: MemorySegment[] = [];
  const legend: MemoryLegendItem[] = [];
  let otherIndex = 0;

  for (const consumer of consumers) {
    const known = KNOWN_CONSUMERS[consumer.consumer];
    const label = known?.label ?? consumer.consumer;
    const palette =
      known?.palette ?? OTHER_CONSUMER_PALETTES[otherIndex++ % OTHER_CONSUMER_PALETTES.length];
    const limits = Math.max(0, consumer.limitsBytes);
    const used = Math.max(0, consumer.usedBytes);
    const key = `consumer:${consumer.consumer}`;

    if (limits > 0) {
      segments.push({
        key,
        label,
        kind: 'consumer',
        widthPercent: limits * committedScale,
        usedPercent: Math.min(100, Math.max(0, (used / limits) * 100)),
        solidClass: palette.solid,
        softClass: palette.soft,
      });
    }
    legend.push({
      key,
      label,
      text: `${label} ${formatBytePair(used, limits)}`,
      swatchClass: palette.swatch,
    });
  }

  if (others > 0) {
    segments.push({
      key: 'host',
      label: 'Host',
      kind: 'host',
      widthPercent: others * committedScale,
      usedPercent: 100,
      solidClass: HOST_PALETTE.solid,
      softClass: HOST_PALETTE.soft,
    });
    legend.push({
      key: 'host',
      label: 'Host',
      text: `Host ${formatBytes(others)}`,
      swatchClass: HOST_PALETTE.swatch,
    });
  }

  if (reserve > 0) {
    legend.push({
      key: 'reserve',
      label: 'Reserve',
      text: `Reserve ${formatBytes(reserve)}`,
      swatchClass: RESERVE_SWATCH,
    });
  }

  const pair = formatBytePair(memory.usedBytes, total);
  const usedSummary = `${pair} used · `;
  const freeSummary = overcommitted ? '0 B free (over)' : `${formatBytes(free)} free`;
  const text = `${usedSummary}${freeSummary}`;
  const valueText = `${pair} used, ${formatBytes(Math.max(0, containerMemory.limitsBytes))} reserved, ${
    overcommitted ? '0 B free (overcommitted)' : `${formatBytes(free)} free`
  }`;

  const tooltipLines: string[] = [
    `Memory: ${memoryLine(entry)}`,
    ...(containerNote ? [containerNote] : []),
    ...consumers.map((each) => {
      const allotted =
        each.allottedBytes !== null ? `, allotted ${formatBytes(each.allottedBytes)}` : '';
      return `${each.consumer}: ${formatBytes(each.usedBytes)} used of ${formatBytes(each.limitsBytes)} reserved${allotted}`;
    }),
    `Host & other: ${formatBytes(others)}`,
    `Free for containers: ${formatBytes(overcommitted ? 0 : free)} of ${formatBytes(usable)} usable${overcommitted ? ' (overcommitted)' : ''}`,
    ...(reserve > 0 ? [`Reserved for system: ${formatBytes(reserve)}`] : []),
  ];

  return {
    label: 'Memory',
    percent,
    text,
    valueText,
    title: tooltipLines.join('\n'),
    fields,
    memory: {
      segments,
      reservePercent,
      legend,
      usedSummary,
      freeSummary,
      overcommitted,
    },
  };
}

/**
 * A machine's bars: its CPU over the last 30 s (`steadyCpu`), its segmented memory (merging
 * per-consumer container reservations, host usage, free headroom and system reserve), and its
 * fullest file system. None for a machine whose agent has sent nothing.
 */
export function useBars(entry: NodeResourcesEntry): readonly UseBar[] {
  if (entry.state === 'missing') return [];
  const cpu = steadyCpu(entry);
  const cpuText = cpuLine(entry, cpu.percent);
  const disk = fullest(entry);
  const full = disk ? usedPercent(disk) : null;
  const storageText = disk ? fileSystemLine(disk) : NOT_KNOWN;
  return [
    {
      label: 'CPU',
      percent: whole(cpu.percent),
      text: cpuText,
      valueText: cpuText,
      title: cpu.title,
      fields: ['cpu', 'load'],
    },
    memoryBar(entry),
    {
      label: 'Storage',
      // Rounded up, as its text is.
      percent: full === null ? null : whole(Math.ceil(full)),
      text: storageText,
      valueText: storageText,
      title: disk ? `The fullest file system: ${disk.mountPoint}` : null,
      fields: ['fileSystems'],
    },
  ];
}

/**
 * The CPU share of the busiest machine, as the icon's ring shows it; null when none is known. A
 * machine whose values are out of date does not count: nobody knows how busy it is now.
 */
export function busiestCpu(nodes: readonly NodeResourcesView[]): number | null {
  const shares = nodes
    .filter(({ state }) => state === 'current')
    .map(({ entry }) => whole(steadyCpu(entry).percent))
    .filter((share) => share !== null);
  return shares.length ? Math.max(...shares) : null;
}
