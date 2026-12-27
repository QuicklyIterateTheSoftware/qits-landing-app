import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  PLATFORM_ID,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { QitsApiError, QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import { PageVisibility } from '$core/events/page-visibility';
import { pollWhile } from '$core/events/poll-while';
import { loadState } from '$core/resources/load-state';
import { nodeSlots, runnerSlots, type NodeSlots } from '$core/system/runner-slots';
import { TARGET_EVENTS } from '$core/system/target-events';
import { targetOf } from '$core/system/targets';
import {
  busiestCpu,
  bytesLabel,
  cpuPercent,
  fleetReleaseUse,
  percentOf,
  releaseUse,
  USAGE_POLL_MS,
  usageTone,
  type UsageTone,
} from '$core/system/target-usage';
import type { TargetEntry, TargetsUsage, TargetUsage } from '$core/system/targets.consumes';
import { TARGET_LIST, TARGETS_USAGE } from '$core/system/targets.operations';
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
  /** What the note's figures are, as its tooltip. */
  readonly noteTitle?: string;
  readonly fill: string;
  readonly fields: readonly ('cpu' | 'memory' | 'releaseMemory' | 'storage')[];
}

/**
 * The top bar's nodes menu (qits-3963): every execution target's live CPU, memory and storage use,
 * whether its runner is online, its running and queued leases, its slots and its release memory,
 * so a person sees at a glance whether the nodes (the release nodes first of all) are busy. Always
 * shown: the nodes are the platform's, not a project's. A person reads "Machines" (qits-5015), as
 * "Nodes" names the private network's pages in the same heading.
 *
 * The icon carries a ring filled to the busiest online node's CPU share, calm, warning from 70 %,
 * danger from 90 %; none while no node has sent its figures. The panel starts with the fleet line
 * (qits-4006, the lightning menu's runners and slots line until then): the connected runners, the
 * slots they use of their total, and the release memory the online nodes' release leases hold of
 * what they offer. Then one row per node: its name and an online dot, its leases, then a bar each
 * for CPU (share and cores), memory (used of total), storage (used of total, the disk docker keeps
 * its data on), its release memory (leased of offered, while it offers any) and its slots (in use
 * of its total, and each slot type's use and reservation: `runnerSlots`, `nodeSlots`). A line under
 * the rows counts the queued leases any node may take.
 *
 * Two reads. The use, from the start, in the browser only, through its own `qitsResource` over
 * `TARGETS_USAGE`, since the icon shows the figures closed. The targets' slots, `TARGET_LIST`,
 * from the first opening on, joined to the use by the target's name; while they load, or when a
 * person's roles may not read them, the rows have no slots bar and the fleet line no slots. Each
 * read is read again on an opening after a failure. Staleness (qits-1270): the use is
 * measurements, which no event tells (qits-5566), and the icon always shows them: so while the page
 * is visible the use is read again every 5 s (`pollWhile`, `USAGE_POLL_MS`), one request at a time,
 * and at once when the tab is shown again. That brings its leases, connections and names too, so no
 * event reads it. A read again that fails leaves the last figures, and the panel says so; the next
 * one may answer. A 403 ends it, until the menu is opened again. The targets are read again with
 * the use while the panel is open, and on each opening, as no event tells the slots in use, and
 * after `TARGET_EVENTS` once they were read.
 */
@Component({
  selector: 'app-nodes-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Dropdown, NgTemplateOutlet, QitsEntity, QitsEntityList, QitsField, Spinner],
  host: { class: 'inline-flex' },
  template: `
    <ui-dropdown
      #menu
      label="Machines"
      panelLabel="Machines and their use"
      panelId="nodes-menu"
      panelClass="w-[26rem] rounded-xl border border-line bg-surface shadow-lg"
      (opened)="opened()"
    >
      <!-- The ring is drawn from the use, so the icon carries its mark (qits-4747). -->
      <span
        dropdown-trigger
        class="relative inline-flex size-9 items-center justify-center"
        [qitsEntityList]="usage"
        [fieldOf]="answer()"
        [qitsField]="{ derived: ['targets'] }"
      >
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
        <div class="flex flex-col gap-0.5 border-b border-line-subtle px-3 py-2">
          <div class="flex items-baseline justify-between text-sm">
            <span class="font-semibold text-fg">Machines</span>
            @if (busiest() !== null) {
              <span
                class="text-[0.6875rem] text-fg-muted tabular-nums"
                [fieldOf]="answer()"
                [qitsField]="{ derived: ['targets'] }"
                >busiest CPU {{ busiest() }}%</span
              >
            }
          </div>
          @if (fleetSlots() || fleetRelease()) {
            <p
              class="m-0 flex flex-wrap gap-x-1.5 text-[0.6875rem] leading-4 text-fg-muted tabular-nums"
              data-testid="nodes-fleet"
            >
              @if (fleetSlots(); as fleet) {
                <span
                  [qitsEntityList]="targets"
                  [fieldOf]="targetEntries()"
                  [qitsField]="{ derived: [] }"
                  title="connected runners"
                  >{{ fleet.runners }} {{ fleet.runners === 1 ? 'runner' : 'runners' }}</span
                >
                <span aria-hidden="true">·</span>
                <span
                  [qitsEntityList]="targets"
                  [fieldOf]="targetEntries()"
                  [qitsField]="{ derived: [] }"
                  title="slots used / total, on the connected runners"
                  >slots {{ fleet.used }} / {{ fleet.total }}</span
                >
              }
              @if (fleetRelease(); as release) {
                @if (fleetSlots()) {
                  <span aria-hidden="true">·</span>
                }
                <span
                  [fieldOf]="answer()"
                  [qitsField]="{ derived: ['targets'] }"
                  title="release memory leased / offered, on the online nodes"
                  >release {{ release.used }} / {{ release.total }} MB</span
                >
              }
            </p>
          }
          @if (usage.reloadError() !== undefined) {
            <p
              role="status"
              class="m-0 text-[0.6875rem] leading-4 text-fg-muted"
              data-testid="nodes-stale"
            >
              The last update did not arrive.
            </p>
          }
        </div>
        <ui-spinner [state]="state()" class="min-h-16">
          <ul class="m-0 max-h-[28rem] list-none overflow-y-auto p-0">
            @for (node of nodes(); track node.name) {
              <li
                class="flex flex-col gap-1.5 border-b border-line-subtle px-3 py-2 last:border-b-0"
                data-testid="node-row"
                [qitsEntity]="node"
                entityKey="name"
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
                    <ng-container
                      *ngTemplateOutlet="meter; context: { $implicit: bar, name: node.name }"
                    />
                  </div>
                }
                @if (node.name ? slots().get(node.name) : undefined; as target) {
                  <!-- The slots are the targets' read, joined to the node by its name. -->
                  <div
                    class="grid grid-cols-[3.75rem_1fr] items-center gap-x-2 text-[0.6875rem] leading-4"
                    data-testid="node-slots"
                    [qitsEntity]="target.entry"
                    entityKey="name"
                    [entitySource]="targets"
                    [fieldOf]="target.entry"
                    [qitsField]="{ derived: ['slotsTotal', 'used', 'reservations'] }"
                  >
                    <ng-container
                      *ngTemplateOutlet="
                        meter;
                        context: { $implicit: slotsBar(target.slots), name: node.name }
                      "
                    />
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
    <ng-template #meter let-bar let-name="name">
      <span class="text-fg-muted">{{ bar.label }}</span>
      <span class="flex min-w-0 flex-col gap-0.5">
        <span
          class="block h-1.5 overflow-hidden rounded-full bg-surface-muted"
          role="meter"
          aria-valuemin="0"
          aria-valuemax="100"
          [attr.aria-label]="name + ' ' + bar.label"
          [attr.aria-valuenow]="bar.percent"
        >
          <span
            class="block h-full rounded-full"
            [class]="bar.fill"
            [style.width.%]="bar.percent ?? 0"
          ></span>
        </span>
        <span class="flex justify-between gap-2 text-fg-soft tabular-nums">
          <span class="shrink-0">{{ bar.text }}</span>
          @if (bar.note) {
            <span class="truncate text-fg-muted" [attr.title]="bar.noteTitle ?? null">{{
              bar.note
            }}</span>
          }
        </span>
      </span>
    </ng-template>
  `,
})
export class NodesMenu {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** Every node's use, read from the start in the browser, and again while the page is visible. */
  protected readonly usage = qitsResource(TARGETS_USAGE, () => (this.browser ? {} : undefined), {
    showsReloadError: true,
  });

  /** Whether the viewer's roles may not read the use: it is not asked for again by itself. */
  private readonly refused = computed(() => {
    const error = this.usage.status() === 'error' ? this.usage.error() : this.usage.reloadError();
    return error instanceof QitsApiError && error.status === 403;
  });

  private readonly menu = viewChild.required<Dropdown>('menu');

  /** The menu was opened once: the targets' slots are read from then on. */
  private readonly listOpened = signal(false);

  /** qits-system's targets, for their slots, once the menu opened. */
  protected readonly targets = qitsResource(
    TARGET_LIST,
    () => (this.listOpened() ? {} : undefined),
    { refreshOn: { names: TARGET_EVENTS, when: (): boolean => this.targets.hasValue() } },
  );

  /** The targets as read; empty while they load, and when the read failed. */
  protected readonly targetEntries = computed((): readonly TargetEntry[] =>
    this.targets.hasValue() && this.targets.status() !== 'error'
      ? (this.targets.value() ?? [])
      : [],
  );

  /**
   * Each target's slots by its name. A target with no slots and none in use (a node that runs
   * release leases only) has none: its row shows no slots bar.
   */
  protected readonly slots = computed(() => {
    const byName = new Map<string, { entry: TargetEntry; slots: NodeSlots }>();
    for (const entry of this.targetEntries()) {
      const slots = nodeSlots(targetOf(entry));
      if (entry.name && (slots.total > 0 || slots.used > 0)) {
        byName.set(entry.name, { entry, slots });
      }
    }
    return byName;
  });

  /** The fleet line's runners and slots; undefined until the targets are read. */
  protected readonly fleetSlots = computed(() =>
    this.targets.hasValue() && this.targets.status() !== 'error'
      ? runnerSlots(this.targetEntries().map(targetOf))
      : undefined,
  );

  protected readonly ringLength = RING_LENGTH;

  /** The use read; an empty one until it answered, and after a failure (`value()` throws then). */
  protected readonly answer = computed(
    (): Partial<TargetsUsage> => (this.usage.hasValue() ? this.usage.value() : undefined) ?? {},
  );

  /** The nodes, by name as qits-system lists them. */
  protected readonly nodes = computed((): readonly TargetUsage[] => this.answer().targets ?? []);

  protected readonly unplaced = computed(() =>
    this.usage.hasValue() ? (this.usage.value()?.unplacedQueued ?? 0) : 0,
  );

  protected readonly state = computed((): LoadState => loadState(this.usage));

  /** The fleet line's release memory, over the online nodes that offer any. */
  protected readonly fleetRelease = computed(() => fleetReleaseUse(this.nodes()));

  /** The busiest online node's CPU share; null while none is known. */
  protected readonly busiest = computed(() => busiestCpu(this.nodes()));

  protected readonly ringTone = computed(() => RING[usageTone(this.busiest())]);

  protected readonly ringOffset = computed(
    () => RING_LENGTH * (1 - Math.max(0, Math.min(100, this.busiest() ?? 0)) / 100),
  );

  constructor() {
    pollWhile({
      active: () => !this.refused(),
      everyMs: USAGE_POLL_MS,
      refresh: () => this.readAgain(),
    });
    inject(PageVisibility)
      .shown.pipe(takeUntilDestroyed())
      .subscribe(() => this.readAgain());
  }

  /**
   * The use again, and the targets while the panel shows their slots, each one request at a time: a
   * slow answer is waited for, not asked for again.
   */
  private readAgain(): void {
    if (!this.refused() && !this.usage.isLoading()) this.usage.reload();
    if (this.menu().isOpen()) this.readSlots();
  }

  /** The targets again, once they were read. */
  private readSlots(): void {
    if (this.targets.hasValue() && !this.targets.isLoading()) this.targets.reload();
  }

  /** On each opening: the targets, whose slots no event told meanwhile; a failed read again. */
  protected opened(): void {
    untracked(() => {
      if (this.usage.status() === 'error' || this.refused()) this.usage.reload();
      if (!this.listOpened()) this.listOpened.set(true);
      else if (this.targets.status() === 'error') this.targets.reload();
      else this.readSlots();
    });
  }

  /** The node's bars from its use: CPU, memory, storage, and release memory while it offers any. */
  protected bars(node: TargetUsage): readonly Bar[] {
    const cpu = cpuPercent(node);
    const cores = node.cpu?.cores;
    const memory = percentOf(node.memory?.usedBytes, node.memory?.totalBytes);
    const storage = percentOf(node.storage?.usedBytes, node.storage?.totalBytes);
    const release = releaseUse(node);
    const leased = release ? percentOf(release.used, release.total) : null;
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
        fill: FILL[usageTone(memory)],
        fields: ['memory'],
      },
      {
        label: 'Storage',
        percent: storage,
        text: `${bytesLabel(node.storage?.usedBytes)} / ${bytesLabel(node.storage?.totalBytes)}`,
        fill: FILL[usageTone(storage)],
        fields: ['storage'],
      },
      ...(release
        ? [
            {
              label: 'Release',
              percent: leased,
              text: `${release.used} / ${release.total} MB leased`,
              fill: FILL[usageTone(leased)],
              fields: ['releaseMemory'] as const,
            },
          ]
        : []),
    ];
  }

  /** The node's slots bar: in use of its total, and each slot type's use and reservation. */
  protected slotsBar(slots: NodeSlots): Bar {
    const percent = percentOf(slots.used, slots.total);
    return {
      label: 'Slots',
      percent,
      text: `${slots.used} / ${slots.total} in use`,
      note: slots.types.map((row) => `${row.label} ${row.used}/${row.reserved}`).join(' · '),
      noteTitle: 'used / reserved, by slot type',
      fill: FILL[usageTone(percent)],
      fields: [],
    };
  }
}
