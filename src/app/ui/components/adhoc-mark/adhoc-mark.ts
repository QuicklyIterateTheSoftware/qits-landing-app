import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Chip } from '$ui/components/chip/chip';

/** Marks an agent or a workspace a person leads: the "ad-hoc" chip, who leads it and where. */
@Component({
  selector: 'ui-adhoc-mark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip],
  host: { class: 'inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-fg-soft' },
  template: `
    <ui-chip label="ad-hoc" />
    <span class="min-w-0 wrap-anywhere"
      >led by {{ who() }}{{ machine() ? ' on ' + machine() : '' }}</span
    >
  `,
})
export class AdhocMark {
  /** Who leads it: "you", a person's name, or neutral words. */
  readonly who = input.required<string>();
  /** The machine it runs on; left out while none is known. */
  readonly machine = input<string | null | undefined>(null);
}
