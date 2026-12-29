import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsExit,
  QitsField,
  type QitsResourceRef,
} from '@qits/angular';
import type { NodeSwarmRole } from '$core/nodes/nodes.consumes';

/**
 * A node that says it is in a swarm while no swarm has it (qits-5769): the Services page names it, as
 * its services are missing there.
 */
@Component({
  selector: 'app-unreported-node',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsEntity, QitsExit, QitsField],
  host: { class: 'block' },
  template: `
    <p
      class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm wrap-anywhere text-warning-strong"
      role="status"
      [qitsEntity]="node()"
      entityKey="target"
      [entitySource]="read()"
      [attr.data-unreported]="node().target"
    >
      <a
        class="font-semibold text-accent"
        [qitsExit]="opening.node"
        [exitParams]="{ node: node().target }"
        [fieldOf]="node()"
        qitsField="target"
        >{{ node().target }}</a
      >
      is in a swarm, but its agent has not reported its swarm. Its services are missing here.
    </p>
  `,
})
export class UnreportedNode {
  readonly node = input.required<NodeSwarmRole>();
  /** The read of the nodes it is one of, for its marks. */
  readonly read = input.required<Pick<QitsResourceRef<unknown>, 'operation'>>();

  protected readonly opening = outcomes('open-unreported-node', { node: exit('nodes/:node') });
}
