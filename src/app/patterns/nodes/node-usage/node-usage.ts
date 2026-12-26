import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { QitsEntity, QitsField } from '@qits/angular';
import {
  cpuLine,
  fileSystemLine,
  fullest,
  memoryLine,
  staleLabel,
} from '$core/nodes/node-resources';
import { NodeResourcesRead } from '$core/nodes/node-resources-read';
import type { NodeResourcesEntry } from '$core/nodes/nodes.consumes';

/**
 * A joined node's CPU, memory and fullest file system in three lines, for the list of nodes
 * (qits-5331). Values that are out of date say so with their age, and missing ones are named.
 *
 * It reads nothing itself: the page provides `NodeResourcesRead`, whose comment says what keeps the
 * values fresh.
 */
@Component({
  selector: 'app-node-usage',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsEntity, QitsField],
  host: { class: 'block text-xs' },
  template: `
    @if (entry(); as shown) {
      <div [qitsEntity]="shown" entityKey="target" [entitySource]="resources.resource">
        <dl class="m-0 grid grid-cols-[4rem_minmax(0,1fr)] gap-y-0.5 tabular-nums">
          <dt class="text-fg-muted">CPU</dt>
          <dd class="m-0" [fieldOf]="shown" [qitsField]="{ derived: ['cpu'] }">
            {{ cpu(shown) }}
          </dd>
          <dt class="text-fg-muted">Memory</dt>
          <dd class="m-0" [fieldOf]="shown" [qitsField]="{ derived: ['memory'] }">
            {{ memory(shown) }}
          </dd>
          <dt class="text-fg-muted">Storage</dt>
          <dd class="m-0" [fieldOf]="shown" [qitsField]="{ derived: ['fileSystems'] }">
            @if (fullestOf(shown); as full) {
              <span class="font-mono break-all">{{ full.mountPoint }}</span>
              {{ storage(full) }}
            } @else {
              not known
            }
          </dd>
        </dl>
        @if (stale(); as text) {
          <p
            class="mt-0.5 mb-0 text-warning-strong italic"
            data-stale
            [fieldOf]="shown"
            [qitsField]="{ derived: ['state', 'ageSeconds'] }"
          >
            {{ text }}
          </p>
        }
      </div>
    } @else {
      <p class="m-0 text-fg-muted">Memory, CPU and storage: {{ resources.absence(node()) }}</p>
    }
  `,
})
export class NodeUsage {
  /** The node's name. */
  readonly node = input.required<string>();
  /** Its values as `NodeResourcesRead.entry` has them; undefined while it has none to show. */
  readonly entry = input.required<NodeResourcesEntry | undefined>();

  protected readonly resources = inject(NodeResourcesRead);
  private readonly view = computed(() => this.resources.of(this.node()));
  protected readonly stale = computed(() => {
    const view = this.view();
    return view ? staleLabel(view) : null;
  });

  protected readonly cpu = cpuLine;
  protected readonly memory = memoryLine;
  protected readonly fullestOf = fullest;
  protected readonly storage = fileSystemLine;
}
