import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';
import { QitsEntity, QitsField, type QitsResourceRef } from '@qits/angular';
import { healthTitle } from '$core/nodes/node-health';
import type { NodeEntry } from '$core/nodes/nodes.consumes';

/**
 * That a node gets no new containers because something is wrong with its machine, since when and why
 * (nodes-145): one line in the list of nodes, and on the node's own page (`explain`) also what that means.
 * Nothing for a node that is well. Fixing the cause on the machine ends it once the check passes.
 */
@Component({
  selector: 'app-node-health',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsEntity, QitsField],
  host: { class: 'block' },
  template: `
    @if (said(); as text) {
      <div
        class="wrap-anywhere text-warning-strong"
        [class]="explain() ? 'text-sm' : 'mt-1 text-xs'"
        [qitsEntity]="node()"
        entityKey="target"
        [entitySource]="read()"
        [fieldOf]="node()"
        [qitsField]="{ derived: ['health'] }"
        data-unwell
      >
        <p class="m-0 font-semibold">{{ text }}</p>
        @if (explain()) {
          <p class="mt-1 mb-0">
            What runs there goes on. Fix the cause on the machine (for a full disk, run clean-up
            below or free space there); it takes new containers again as soon as the check passes.
          </p>
        }
      </div>
    }
  `,
})
export class NodeHealth {
  readonly node = input.required<Pick<NodeEntry, 'target' | 'health'>>();
  /** The read that the node is from, for its marks. */
  readonly read = input.required<Pick<QitsResourceRef<unknown>, 'operation'>>();
  /** Whether to say what it means too. */
  readonly explain = input(false, { transform: booleanAttribute });

  protected readonly said = computed(() => {
    const health = this.node().health;
    return health ? healthTitle(health) : null;
  });
}
