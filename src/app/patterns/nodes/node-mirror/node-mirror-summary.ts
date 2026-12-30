import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { QitsEntity, QitsField } from '@qits/angular';
import { mirrorOverviewLabel } from '$core/nodes/node-mirror';
import { NodeMirrorsRead } from '$core/nodes/node-mirrors-read';
import type { NodeMirrorSummary } from '$core/nodes/nodes.consumes';

/**
 * Who runs a joined node's mirror and whether it serves, in one line for the list of nodes
 * (qits-5792). A dash until the first answer.
 *
 * It reads nothing itself: the page provides `NodeMirrorsRead`, whose comment says what keeps it
 * fresh.
 */
@Component({
  selector: 'app-node-mirror-summary',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsEntity, QitsField],
  host: { class: 'block text-xs' },
  template: `
    <p class="m-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5" data-node-mirror>
      <span class="text-fg-muted">Mirror</span>
      @if (entry(); as shown) {
        <span
          class="min-w-0 wrap-anywhere"
          [qitsEntity]="shown.node"
          entityKey="target"
          [entitySource]="mirrors.resource"
          [fieldOf]="shown"
          [qitsField]="{ derived: ['manager', 'serves', 'reported.manager', 'reported.state'] }"
          >{{ label() }}</span
        >
      } @else {
        <span>{{ absence() }}</span>
      }
    </p>
  `,
})
export class NodeMirrorSummaryLine {
  /** The node's mirror as `NodeMirrorsRead.of` has it; undefined while none is read. */
  readonly entry = input.required<NodeMirrorSummary | undefined>();

  protected readonly mirrors = inject(NodeMirrorsRead);
  protected readonly label = computed(() => {
    const shown = this.entry();
    return shown ? mirrorOverviewLabel(shown) : '';
  });
  protected readonly absence = computed(() =>
    this.mirrors.problem() || this.mirrors.resource.hasValue() ? 'not known' : '–',
  );
}
