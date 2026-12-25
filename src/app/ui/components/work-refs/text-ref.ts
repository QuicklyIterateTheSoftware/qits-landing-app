import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { QitsExit } from '@qits/angular';
import type { RefLink } from '$core/refs/ref-kinds';

/**
 * A reference in a text that is not a work item (that is `<qits-work-ref>`): a link to the page
 * `RefKinds` found for it, or a mention that leads nowhere, emphasised.
 *
 * The text may sit in a row that is a button (`ui-branch-boxes`): following the link never presses
 * the row, by click or by Enter. Never draw one inside another link.
 */
@Component({
  selector: 'qits-text-ref',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsExit],
  template: `@if (link(); as to) {
      <a
        class="text-accent underline"
        [qitsExit]="to.exit"
        [exitParams]="to.params"
        (click)="$event.stopPropagation()"
        (keydown.enter)="$event.stopPropagation()"
        >{{ text() }}</a
      >
    } @else {
      <span class="font-semibold">{{ text() }}</span>
    }`,
  styles: `
    :host {
      display: inline;
    }
  `,
})
export class QitsTextRef {
  /** The reference, as the text has it. */
  readonly text = input.required<string>();
  /** The page it leads to; none for a mention that leads nowhere. */
  readonly link = input<RefLink | undefined>(undefined);
}
