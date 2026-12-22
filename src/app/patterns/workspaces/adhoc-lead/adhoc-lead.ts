import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { isAdhoc, type AdhocLed } from '$core/workspaces/adhoc';
import { AdhocLeaders } from '$core/workspaces/adhoc-leaders';
import { AdhocMark } from '$ui/components/adhoc-mark/adhoc-mark';

/**
 * Who leads an ad-hoc agent or workspace, and on which machine (qits-4758); nothing for any other.
 * The person comes from `AdhocLeaders`, whose names it asks for. The user marks it as derived from
 * the agent's or the workspace's `adhoc`, `leader` and `host`.
 */
@Component({
  selector: 'app-adhoc-lead',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AdhocMark],
  host: { '[class]': "adhoc() ? 'inline-flex min-w-0' : 'hidden'" },
  template: `
    @if (adhoc()) {
      <ui-adhoc-mark [who]="who()" [machine]="machine()" />
    }
  `,
})
export class AdhocLead {
  readonly led = input.required<AdhocLed>();

  private readonly leaders = inject(AdhocLeaders);

  constructor() {
    effect(() => this.leaders.want([this.led()]));
  }

  protected readonly adhoc = computed(() => isAdhoc(this.led()));
  protected readonly who = computed(() => this.leaders.who(this.led()));
  protected readonly machine = computed(() => this.led().host);
}
