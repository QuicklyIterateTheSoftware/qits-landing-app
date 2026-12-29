import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { QitsEntity, QitsField } from '@qits/angular';
import { formatBytes } from '$core/artifacts/artifact-listings';
import {
  ageLabel,
  busyLine,
  containerMemoryLine,
  cpuLine,
  cpuWaitLine,
  diskWaitLine,
  loadLine,
  memoryLine,
  staleLabel,
  usedShare,
} from '$core/nodes/node-resources';
import { NodeResourcesRead } from '$core/nodes/node-resources-read';
import type { NodeResourcesEntry } from '$core/nodes/nodes.consumes';
import { formatInstant } from '$core/release-requests/release-request-model';

/**
 * A joined node's memory, CPU, load and storage, as its agent last measured them (qits-5331): every file
 * system, also those the agent cannot measure, and how old the values are. A value that is not there
 * is said to be not known.
 *
 * It reads nothing itself: the page provides `NodeResourcesRead`, whose comment says what keeps the
 * values fresh.
 */
@Component({
  selector: 'app-node-resources',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsEntity, QitsField],
  host: { class: 'block' },
  template: `
    <section aria-labelledby="resources-heading">
      <h2 id="resources-heading" class="m-0 mb-2 text-base font-semibold">Resources</h2>
      @if (resources.problem(); as problem) {
        <p class="mt-0 mb-2 text-sm text-warning-strong" role="status" data-resources-problem>
          {{ problem }}
        </p>
      }
      @if (entry(); as shown) {
        <div [qitsEntity]="shown" entityKey="target" [entitySource]="resources.resource">
          <dl class="m-0 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[12rem_minmax(0,1fr)]">
            <dt class="text-fg-muted">Received</dt>
            <dd
              class="m-0"
              [class]="stale() ? 'text-warning-strong italic' : ''"
              [title]="instant(shown.receivedAt)"
              [fieldOf]="shown"
              [qitsField]="{ derived: ['state', 'receivedAt', 'ageSeconds'] }"
              data-received
            >
              {{ stale() ?? age() }}
            </dd>
            <dt class="text-fg-muted">CPU</dt>
            <dd class="m-0" [fieldOf]="shown" [qitsField]="{ derived: ['cpu'] }">
              {{ cpu(shown) }}
            </dd>
            @if (saysLoad(shown)) {
              <dt class="text-fg-muted">CPU, averaged</dt>
              <dd
                class="m-0"
                [fieldOf]="shown"
                [qitsField]="{ derived: ['load.seconds', 'load.busy'] }"
                data-busy
              >
                {{ busy(shown) }}
              </dd>
              <dt class="text-fg-muted">Load average</dt>
              <dd
                class="m-0"
                [fieldOf]="shown"
                [qitsField]="{ derived: ['load.average'] }"
                data-load
              >
                {{ load(shown) }}
              </dd>
              <dt class="text-fg-muted">Waiting for the disk</dt>
              <dd
                class="m-0"
                [fieldOf]="shown"
                [qitsField]="{ derived: ['load.seconds', 'load.waiting'] }"
                data-disk-wait
              >
                {{ diskWait(shown) }}
              </dd>
              <dt class="text-fg-muted">Waiting for a CPU</dt>
              <dd
                class="m-0"
                [fieldOf]="shown"
                [qitsField]="{ derived: ['load.seconds', 'load.waiting'] }"
                data-cpu-wait
              >
                {{ cpuWait(shown) }}
              </dd>
            }
            <dt class="text-fg-muted">Memory</dt>
            <dd
              class="m-0"
              [fieldOf]="shown"
              [qitsField]="{ derived: ['memory', 'memory.availableBytes'] }"
            >
              {{ memory(shown) }}
              @if (shown.memory; as memory) {
                <span class="text-fg-muted">· {{ bytes(memory.availableBytes) }} available</span>
              }
            </dd>
            <dt class="text-fg-muted">Memory for containers</dt>
            <dd
              class="m-0"
              [fieldOf]="shown"
              [qitsField]="{ derived: ['containerMemory'] }"
              data-container-memory
            >
              {{ containerMemory(shown) }}
            </dd>
          </dl>

          <h3 class="mt-4 mb-1 text-sm font-semibold">Storage</h3>
          @if (virtualDisk()) {
            <p class="mt-0 mb-2 max-w-[45rem] text-sm text-fg-soft" data-virtual-disk>
              This is the storage of the virtual disk that WSL2 runs on. Windows may have less free.
            </p>
          }
          @if (shown.fileSystems.length > 0 || shown.unmeasurableMountPoints.length > 0) {
            <div class="overflow-x-auto">
              <table class="border-collapse text-left text-sm tabular-nums">
                <thead class="text-xs text-fg-muted">
                  <tr>
                    <th scope="col" class="py-1 pr-4 font-normal">Mounted at</th>
                    <th scope="col" class="py-1 pr-4 text-right font-normal">Full</th>
                    <th scope="col" class="py-1 pr-4 text-right font-normal">Used</th>
                    <th scope="col" class="py-1 pr-4 text-right font-normal">Available</th>
                    <th scope="col" class="py-1 text-right font-normal">Size</th>
                  </tr>
                </thead>
                <tbody>
                  @for (each of shown.fileSystems; track each.mountPoint) {
                    <tr
                      class="border-t border-line-subtle"
                      [attr.data-file-system]="each.mountPoint"
                      [qitsEntity]="each"
                      entityKey="mountPoint"
                    >
                      <th
                        scope="row"
                        class="min-w-24 py-1 pr-4 font-mono font-normal break-all"
                        [fieldOf]="each"
                        qitsField="mountPoint"
                      >
                        {{ each.mountPoint }}
                      </th>
                      <td
                        class="py-1 pr-4 text-right"
                        [fieldOf]="each"
                        [qitsField]="{ derived: ['usedBytes', 'availableBytes'] }"
                      >
                        {{ share(each) }}
                      </td>
                      <td
                        class="py-1 pr-4 text-right whitespace-nowrap"
                        [fieldOf]="each"
                        [qitsField]="{ derived: ['usedBytes'] }"
                      >
                        {{ bytes(each.usedBytes) }}
                      </td>
                      <td
                        class="py-1 pr-4 text-right whitespace-nowrap"
                        [fieldOf]="each"
                        [qitsField]="{ derived: ['availableBytes'] }"
                      >
                        {{ bytes(each.availableBytes) }}
                      </td>
                      <td
                        class="py-1 text-right whitespace-nowrap"
                        [fieldOf]="each"
                        [qitsField]="{ derived: ['sizeBytes'] }"
                      >
                        {{ bytes(each.sizeBytes) }}
                      </td>
                    </tr>
                  }
                  @for (mountPoint of shown.unmeasurableMountPoints; track mountPoint) {
                    <tr class="border-t border-line-subtle" [attr.data-unmeasurable]="mountPoint">
                      <th
                        scope="row"
                        class="min-w-24 py-1 pr-4 font-mono font-normal break-all"
                        [fieldOf]="shown"
                        [qitsField]="{ derived: ['unmeasurableMountPoints'] }"
                      >
                        {{ mountPoint }}
                      </th>
                      <td colspan="4" class="py-1 text-fg-muted">
                        not measurable: its agent cannot see it
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="m-0 text-sm text-fg-muted">not known</p>
          }
        </div>
      } @else {
        <p class="m-0 text-sm text-fg-muted" data-no-resources>
          Memory, CPU and storage: {{ resources.absence(node()) }}
        </p>
      }
    </section>
  `,
})
export class NodeResources {
  /** The node's name. */
  readonly node = input.required<string>();
  /** Its values as `NodeResourcesRead.entry` has them; undefined while it has none to show. */
  readonly entry = input.required<NodeResourcesEntry | undefined>();
  /** Whether it runs in WSL2: then its disk is a file on Windows, which can grow only while that has room. */
  readonly virtualDisk = input(false);

  protected readonly resources = inject(NodeResourcesRead);
  private readonly view = computed(() => this.resources.of(this.node()));
  protected readonly stale = computed(() => {
    const view = this.view();
    return view ? staleLabel(view) : null;
  });
  protected readonly age = computed(() => ageLabel(this.view()?.ageSeconds ?? 0));

  protected readonly cpu = cpuLine;
  /** A nodes-control from before nodes-71 (2026.1229.10055) answers without the field; null is an older agent. */
  protected saysLoad(entry: { load?: unknown }): boolean {
    return entry.load !== undefined;
  }
  protected readonly busy = busyLine;
  protected readonly load = loadLine;
  protected readonly diskWait = diskWaitLine;
  protected readonly cpuWait = cpuWaitLine;
  protected readonly memory = memoryLine;
  protected readonly containerMemory = containerMemoryLine;
  protected readonly share = usedShare;
  protected readonly bytes = formatBytes;
  protected readonly instant = formatInstant;
}
