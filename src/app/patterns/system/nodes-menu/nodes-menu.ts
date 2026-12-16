import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import { DomainEvents } from '$core/events/domain-events';
import { loadState } from '$core/resources/load-state';
import {
  busiestCpu,
  bytesLabel,
  cpuPercent,
  percentOf,
  USAGE_EVENT,
  USAGE_REFRESH_EVENTS,
  usageSampleOf,
  usageTone,
  withSample,
  type UsageSample,
  type UsageTone,
} from '$core/system/target-usage';
import type { TargetUsage } from '$core/system/targets.consumes';
import { TARGETS_USAGE } from '$core/system/targets.operations';
import { Dropdown } from '$ui/components/dropdown/dropdown';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** A bar's fill, by how full it is; written out in full so Tailwind finds them. */
const FILL: Record<UsageTone, string> = {
  calm: 'bg-accent',
  warning: 'bg-warning',
  danger: 'bg-danger',
};

/** The ring's stroke, by the same tones. */
const RING: Record<UsageTone, string> = {
  calm: 'text-accent',
  warning: 'text-warning',
  danger: 'text-danger',
};

/** The ring's circumference (r = 15 in a 36 x 36 box). */
const RING_LENGTH = 2 * Math.PI * 15;

/** One bar of a node's row. */
interface Bar {
  readonly label: string;
  readonly percent: number | null;
  readonly text: string;
  readonly note?: string;
  readonly fill: string;
  readonly fields: readonly ('cpu' | 'memory' | 'releaseMemory' | 'storage')[];
}

/**
 * The top bar's nodes menu (qits-3963): every execution target's live CPU, memory and storage use,
 * whether its runner is online, and its running and queued leases, so a person sees at a glance
 * whether the nodes (the release nodes first of all) are busy. Always shown: the nodes are the
 * platform's, not a project's.
 *
 * The icon carries a ring filled to the busiest online node's CPU share, calm, warning from 70 %,
 * danger from 90 %; none while no node has sent its figures. The panel has one row per node: its
 * name and an online dot, then a bar each for CPU (share and cores), memory (used of total, with
 * the release memory its release leases take of what it offers) and storage (used of total, the
 * disk docker keeps its data on), and its leases. A line under the rows counts the queued leases
 * any node may take.
 *
 * Read from the start, in the browser only, through its own `qitsResource` over `TARGETS_USAGE`,
 * since the icon shows the figures closed; again on an opening after a failure. Staleness
 * (qits-1270): `USAGE_REFRESH_EVENTS` (`TargetLeaseChanged`, `TargetConnectionChanged`) → the whole
 * use, read again (the resource's `refreshOn`); `TargetUsageChanged`, which each runner's figures
 * raise at most every 5 s, → nothing is read: its payload is laid over the node it names
 * (`withSample`), through `DomainEvents`.
 */
@Component({
  selector: 'app-nodes-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Dropdown, QitsEntity, QitsEntityList, QitsField, Spinner],
  host: { class: 'inline-flex' },
  template: `
    <ui-dropdown
      label="Nodes"
      panelLabel="Nodes and their use"
      panelId="nodes-menu"
      panelClass="w-[26rem] rounded-xl border border-line bg-surface shadow-lg"
      (opened)="opened()"
    >
      <span dropdown-trigger class="relative inline-flex size-9 items-center justify-center">
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          class="size-5"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <rect x="4" y="4" width="16" height="6" rx="1.5" />
          <rect x="4" y="14" width="16" height="6" rx="1.5" />
          <path d="M8 7h.01M8 17h.01M12 7h4M12 17h4" />
        </svg>
        @if (busiest() !== null) {
          <svg
            viewBox="0 0 36 36"
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 size-9 -rotate-90"
            data-testid="nodes-ring"
            [attr.data-busiest]="busiest()"
          >
            <circle cx="18" cy="18" r="15" fill="none" class="stroke-line" stroke-width="2" />
            <circle
              cx="18"
              cy="18"
              r="15"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              [class]="ringTone()"
              [attr.stroke-dasharray]="ringLength"
              [attr.stroke-dashoffset]="ringOffset()"
            />
          </svg>
        }
      </span>
      <div dropdown-panel [qitsEntityList]="usage">
        <div
          class="flex items-baseline justify-between border-b border-line-subtle px-3 py-2 text-sm"
        >
          <span class="font-semibold text-fg">Nodes</span>
          @if (busiest() !== null) {
            <span
              class="text-[0.6875rem] text-fg-muted tabular-nums"
              [fieldOf]="answer()"
              [qitsField]="{ derived: ['targets'] }"
              >busiest CPU {{ busiest() }}%</span
            >
          }
        </div>
        <ui-spinner [state]="state()" class="min-h-16">
          <ul class="m-0 max-h-[28rem] list-none overflow-y-auto p-0">
            @for (node of nodes(); track node.id) {
              <li
                class="flex flex-col gap-1.5 border-b border-line-subtle px-3 py-2 last:border-b-0"
                data-testid="node-row"
                [qitsEntity]="node"
                entityKey="id"
              >
                <div class="flex items-center justify-between gap-2">
                  <span class="flex min-w-0 items-center gap-2">
                    <span
                      class="size-2 shrink-0 rounded-full"
                      [class]="node.online ? 'bg-success' : 'bg-fg-faint'"
                      [attr.aria-label]="node.online ? 'online' : 'offline'"
                      role="img"
                      [fieldOf]="node"
                      [qitsField]="{ derived: ['online'] }"
                    ></span>
                    <span
                      class="truncate text-sm font-semibold text-fg"
                      [fieldOf]="node"
                      qitsField="name"
                      >{{ node.name }}</span
                    >
                    @if (!node.online) {
                      <span
                        class="rounded bg-surface-muted px-1.5 text-[0.6875rem] leading-4 text-fg-soft"
                        [fieldOf]="node"
                        [qitsField]="{ derived: ['connectionState'] }"
                        >{{ node.connectionState?.toLowerCase() }}</span
                      >
                    }
                  </span>
                  <span
                    class="shrink-0 text-[0.6875rem] text-fg-muted tabular-nums"
                    [fieldOf]="node"
                    [qitsField]="{ derived: ['leases.running', 'leases.queued'] }"
                    >{{ node.leases?.running ?? 0 }} running ·
                    {{ node.leases?.queued ?? 0 }} queued</span
                  >
                </div>
                @for (bar of bars(node); track bar.label) {
                  <div
                    class="grid grid-cols-[3.75rem_1fr] items-center gap-x-2 text-[0.6875rem] leading-4"
                    [fieldOf]="node"
                    [qitsField]="{ derived: bar.fields }"
                  >
                    <span class="text-fg-muted">{{ bar.label }}</span>
                    <span class="flex min-w-0 flex-col gap-0.5">
                      <span
                        class="block h-1.5 overflow-hidden rounded-full bg-surface-muted"
                        role="meter"
                        aria-valuemin="0"
                        aria-valuemax="100"
                        [attr.aria-label]="node.name + ' ' + bar.label"
                        [attr.aria-valuenow]="bar.percent"
                      >
                        <span
                          class="block h-full rounded-full"
                          [class]="bar.fill"
                          [style.width.%]="bar.percent ?? 0"
                        ></span>
                      </span>
                      <span class="flex justify-between gap-2 text-fg-soft tabular-nums">
                        <span class="truncate">{{ bar.text }}</span>
                        @if (bar.note) {
                          <span class="shrink-0 text-fg-muted">{{ bar.note }}</span>
                        }
                      </span>
                    </span>
                  </div>
                }
              </li>
            }
          </ul>
          <p
            class="m-0 px-3 py-4 text-center text-sm text-fg-muted"
            [class.hidden]="state() !== 'loaded' || nodes().length > 0"
          >
            No nodes
          </p>
          @if (unplaced() > 0) {
            <p
              class="m-0 border-t border-line-subtle px-3 py-2 text-[0.6875rem] text-fg-muted"
              [fieldOf]="answer()"
              [qitsField]="{ derived: ['unplacedQueued'] }"
            >
              {{ unplaced() }} queued {{ unplaced() === 1 ? 'lease' : 'leases' }} may run on any
              node
            </p>
          }
        </ui-spinner>
      </div>
    </ui-dropdown>
  `,
})
export class NodesMenu {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** Every node's use, read from the start in the browser; read again after `USAGE_REFRESH_EVENTS`. */
  protected readonly usage = qitsResource(TARGETS_USAGE, () => (this.browser ? {} : undefined), {
    refreshOn: { names: USAGE_REFRESH_EVENTS },
  });

  /** The newest `TargetUsageChanged` figures per node, laid over what was read. */
  private readonly samples = signal<ReadonlyMap<string, UsageSample>>(new Map());

  protected readonly ringLength = RING_LENGTH;

  protected readonly answer = computed(() => this.usage.value() ?? {});

  /** The nodes, by name as qits-system lists them, each with its newest figures. */
  protected readonly nodes = computed((): readonly TargetUsage[] => {
    const read = this.usage.hasValue() ? (this.usage.value()?.targets ?? []) : [];
    const samples = this.samples();
    return read.map((node) => withSample(node, node.id ? samples.get(node.id) : undefined));
  });

  protected readonly unplaced = computed(() =>
    this.usage.hasValue() ? (this.usage.value()?.unplacedQueued ?? 0) : 0,
  );

  protected readonly state = computed((): LoadState => loadState(this.usage));

  /** The busiest online node's CPU share; null while none is known. */
  protected readonly busiest = computed(() => busiestCpu(this.nodes()));

  protected readonly ringTone = computed(() => RING[usageTone(this.busiest())]);

  protected readonly ringOffset = computed(
    () => RING_LENGTH * (1 - Math.max(0, Math.min(100, this.busiest() ?? 0)) / 100),
  );

  constructor() {
    if (!this.browser) return;
    inject(DomainEvents)
      .on([USAGE_EVENT])
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe((event) => {
        const sample = usageSampleOf(event);
        if (!sample) return;
        this.samples.update((samples) => new Map(samples).set(sample.targetId, sample));
      });
  }

  /** On each opening: a failed read is read again. */
  protected opened(): void {
    if (this.usage.status() === 'error') this.usage.reload();
  }

  /** The node's three bars. */
  protected bars(node: TargetUsage): readonly Bar[] {
    const cpu = cpuPercent(node);
    const cores = node.cpu?.cores;
    const memory = percentOf(node.memory?.usedBytes, node.memory?.totalBytes);
    const storage = percentOf(node.storage?.usedBytes, node.storage?.totalBytes);
    const release = node.releaseMemory;
    return [
      {
        label: 'CPU',
        percent: cpu,
        text: `${cpu == null ? '–' : `${node.cpu?.busyPercent?.toFixed(1)}%`}${
          cores == null ? '' : ` of ${cores} ${cores === 1 ? 'core' : 'cores'}`
        }`,
        fill: FILL[usageTone(cpu)],
        fields: ['cpu'],
      },
      {
        label: 'Memory',
        percent: memory,
        text: `${bytesLabel(node.memory?.usedBytes)} / ${bytesLabel(node.memory?.totalBytes)}`,
        note: release ? `release ${release.used ?? 0} / ${release.total ?? 0} MB` : undefined,
        fill: FILL[usageTone(memory)],
        fields: ['memory', 'releaseMemory'],
      },
      {
        label: 'Storage',
        percent: storage,
        text: `${bytesLabel(node.storage?.usedBytes)} / ${bytesLabel(node.storage?.totalBytes)}`,
        fill: FILL[usageTone(storage)],
        fields: ['storage'],
      },
    ];
  }
}
