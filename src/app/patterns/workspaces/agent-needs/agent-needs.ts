import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { QitsEntity, QitsField, sourceMark } from '@qits/angular';
import type { ItemNeeds } from '$core/work/work-detail.consumes';
import { ITEM_NEEDS } from '$core/work/work.operations';
import { agentNeedsWait, needsWaitLabel, type NeedsAgent } from '$core/workspaces/agent-labels';
import { WorkRef } from '$patterns/work/work-ref/work-ref';
import { needKind, needName } from '$core/work/work-needs';

/** The mark of a need's words: an array's entries have no field path of their own. */
const OF_NEEDS = { derived: ['needs'] } as const;

/**
 * What an agent waits on from its item's needs (qits-2494): `waits on <item> (<its status>), …`,
 * one link per need not met yet (`app-work-ref`, to the item's page). Shown only when nothing
 * declared wins over it ({@link agentNeedsWait}): the desk moves the item on by itself once the
 * needs are met, so this is not "waiting on you". The warning tone, as a declared wait's line.
 *
 * It reads nothing: the row or page that shows it hands it the item (`agentItemNeeds`), whose
 * `needs` every mark names.
 */
@Component({
  selector: 'app-agent-needs',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsEntity, QitsField, WorkRef],
  host: { class: 'contents' },
  template: `
    @if (waiting(); as item) {
      <p
        class="m-0 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-warning"
        role="status"
        data-agent-needs
        [attr.aria-label]="label()"
        [attr.data-qits-source]="source"
        [qitsEntity]="item"
        entityKey="qualifiedId"
      >
        <span>waits on</span>
        @for (need of needs(); track name(need); let last = $last) {
          @if (kind(need) === 'ITEM') {
            <app-work-ref [qualifiedId]="need.qualifiedId ?? ''" />
          } @else {
            <span class="font-mono" [fieldOf]="item" [qitsField]="ofNeeds">{{ name(need) }}</span>
          }
          <span [fieldOf]="item" [qitsField]="ofNeeds"
            >{{ need.currentStatus ? '(' + need.currentStatus + ')' : ''
            }}{{ last ? '' : ',' }}</span
          >
        }
      </p>
    }
  `,
})
export class AgentNeeds {
  readonly agent = input.required<NeedsAgent>();

  /** The agent's item with its needs; none until it is read. */
  readonly item = input<ItemNeeds | undefined>(undefined);

  protected readonly needs = computed(() => agentNeedsWait(this.agent(), this.item()?.needs));
  /** The item while there is something of it to wait on; nothing shows without. */
  protected readonly waiting = computed(() => (this.needs().length ? this.item() : undefined));
  protected readonly label = computed(() => needsWaitLabel(this.needs()));

  protected readonly name = needName;
  protected readonly kind = needKind;

  protected readonly ofNeeds = OF_NEEDS;
  protected readonly source = sourceMark(ITEM_NEEDS);
}
