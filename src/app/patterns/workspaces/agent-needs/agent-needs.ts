import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { itemMark, sourceMark } from '@qits/angular';
import type { ItemNeeds } from '$core/work/work-detail.consumes';
import { ITEM_NEEDS } from '$core/work/work.operations';
import { agentNeedsWait, needsWaitLabel, type NeedsAgent } from '$core/workspaces/agent-labels';
import { WorkRef } from '$patterns/work/work-ref/work-ref';
import { needKind, needName } from '$core/work/work-needs';

/**
 * What an agent waits on from its item's needs (qits-2494): `waits on <item> (<its status>), …`,
 * one link per need not met yet (`app-work-ref`, to the item's page). Shown only when nothing
 * declared wins over it ({@link agentNeedsWait}): the desk moves the item on by itself once the
 * needs are met, so this is not "waiting on you". The warning tone, as a declared wait's line.
 *
 * It reads nothing: the row or page that shows it hands it the item (`agentItemNeeds`). The marks
 * are plain attributes: the item the needs are of, and each status derived from its `needs`.
 */
@Component({
  selector: 'app-agent-needs',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [WorkRef],
  host: { class: 'contents' },
  template: `
    @if (needs().length) {
      <p
        class="m-0 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-warning"
        role="status"
        data-agent-needs
        [attr.aria-label]="label()"
        [attr.data-qits-source]="source"
        [attr.data-qits-item]="itemMark()"
      >
        <span>waits on</span>
        @for (need of needs(); track name(need); let last = $last) {
          @if (kind(need) === 'ITEM') {
            <app-work-ref [qualifiedId]="need.qualifiedId ?? ''" />
          } @else {
            <span class="font-mono" data-qits-derived="needs">{{ name(need) }}</span>
          }
          <span data-qits-derived="needs"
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
  protected readonly label = computed(() => needsWaitLabel(this.needs()));

  protected readonly name = needName;
  protected readonly kind = needKind;

  protected readonly source = sourceMark(ITEM_NEEDS);
  protected readonly itemMark = computed(() => itemMark('qualifiedId', this.item()?.qualifiedId));
}
