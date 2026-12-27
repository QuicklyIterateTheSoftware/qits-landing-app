import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { QitsEntity, QitsField } from '@qits/angular';
import { describeConflict } from '$core/nodes/node-subnets';
import { NodeSubnetsRead } from '$core/nodes/node-subnets-read';
import type { SubnetConflictEntry } from '$core/nodes/nodes.consumes';

/**
 * Conflicts between subnets, one line each in words (qits-5336). The colour is the parent's. It reads
 * nothing itself: the page provides `NodeSubnetsRead`, which each line names as its source.
 */
@Component({
  selector: 'app-subnet-conflicts',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsEntity, QitsField],
  host: { class: 'block' },
  template: `
    <ul class="m-0 grid list-none gap-1 p-0" [attr.aria-label]="label()">
      @for (conflict of conflicts(); track $index) {
        <li
          class="wrap-anywhere"
          [qitsEntity]="conflict.first"
          entityKey="subnet"
          [entitySource]="subnets.resource"
          [fieldOf]="conflict"
          [qitsField]="{ derived: ['first', 'second'] }"
          data-conflict
        >
          {{ describe(conflict) }}
        </li>
      }
    </ul>
  `,
})
export class SubnetConflicts {
  readonly conflicts = input.required<readonly SubnetConflictEntry[]>();
  /** What the list is, for a screen reader. */
  readonly label = input.required<string>();

  protected readonly subnets = inject(NodeSubnetsRead);
  protected readonly describe = describeConflict;
}
