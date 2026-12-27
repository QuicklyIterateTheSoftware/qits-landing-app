import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { QitsEntity, QitsField } from '@qits/angular';
import { swarmSubnetLabel } from '$core/nodes/node-subnets';
import { NodeSubnetsRead } from '$core/nodes/node-subnets-read';
import type { NodeSubnetsEntry, SubnetConflictEntry } from '$core/nodes/nodes.consumes';
import { SubnetConflicts } from '$patterns/nodes/subnet-conflicts/subnet-conflicts';
import { Chip } from '$ui/components/chip/chip';

/**
 * The subnet of a joined node's swarm in one line, for the list of nodes (qits-5336), and when it
 * conflicts with others a mark and one line for each conflict. A dash until the first answer.
 *
 * It reads nothing itself: the page provides `NodeSubnetsRead`, whose comment says what keeps it fresh.
 */
@Component({
  selector: 'app-node-swarm-subnet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, QitsEntity, QitsField, SubnetConflicts],
  host: { class: 'block text-xs' },
  template: `
    <p class="m-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular-nums">
      <span class="text-fg-muted">Swarm subnet</span>
      @if (entry(); as shown) {
        <span
          class="min-w-0 wrap-anywhere"
          [qitsEntity]="shown.node"
          entityKey="target"
          [entitySource]="subnets.resource"
          [fieldOf]="shown"
          [qitsField]="{ derived: ['swarm.subnets', 'swarmState', 'state'] }"
          >{{ label() }}</span
        >
      } @else {
        <span>{{ absence() }}</span>
      }
      @if (conflicts().length) {
        <ui-chip label="subnet conflict" tone="failed" />
      }
    </p>
    @if (conflicts().length) {
      <app-subnet-conflicts
        class="mt-1 text-danger"
        [label]="'Subnet conflicts of ' + node()"
        [conflicts]="conflicts()"
      />
    }
  `,
})
export class NodeSwarmSubnet {
  /** The node's name. */
  readonly node = input.required<string>();
  /** Its subnets as `NodeSubnetsRead.of` has them; undefined while it has none to show. */
  readonly entry = input.required<NodeSubnetsEntry | undefined>();
  /** The conflicts that name it. */
  readonly conflicts = input.required<readonly SubnetConflictEntry[]>();

  protected readonly subnets = inject(NodeSubnetsRead);
  protected readonly label = computed(() => swarmSubnetLabel(this.entry()));
  protected readonly absence = computed(() =>
    this.subnets.problem() || this.subnets.resource.hasValue() ? 'not known' : '–',
  );
}
