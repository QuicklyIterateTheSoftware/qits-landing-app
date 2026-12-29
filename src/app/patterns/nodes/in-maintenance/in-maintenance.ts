import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { QitsEntity, QitsField, type QitsResourceRef } from '@qits/angular';
import { maintenanceTitle } from '$core/nodes/node-maintenance';
import type { NodeEntry } from '$core/nodes/nodes.consumes';

/**
 * That a node is in maintenance, until when and why, in one line for the list of nodes (qits-5349);
 * nothing for one that is not.
 */
@Component({
  selector: 'app-in-maintenance',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsEntity, QitsField],
  host: { class: 'block' },
  template: `
    @if (said(); as text) {
      <p
        class="mt-1 mb-0 text-xs font-semibold wrap-anywhere text-warning-strong"
        [qitsEntity]="node()"
        entityKey="target"
        [entitySource]="read()"
        [fieldOf]="node()"
        [qitsField]="{ derived: ['maintenance'] }"
        data-maintenance
      >
        {{ text }}
      </p>
    }
  `,
})
export class InMaintenance {
  readonly node = input.required<Pick<NodeEntry, 'target' | 'maintenance'>>();
  /** The read of the nodes it is one of, for its marks. */
  readonly read = input.required<Pick<QitsResourceRef<unknown>, 'operation'>>();

  protected readonly said = computed(() => {
    const held = this.node().maintenance;
    return held ? maintenanceTitle(held) : null;
  });
}
