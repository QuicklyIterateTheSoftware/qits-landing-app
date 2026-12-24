import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { QitsExit } from '@qits/angular';
import type { ScannedRef } from '$core/refs/scan-refs';
import { QITS_TEXT_REF_LINK } from '$core/refs/text-ref-links';

/**
 * A reference in a text that is not a work item (that is `<qits-work-ref>`): a release request, an
 * idea or `@desk` as a link to its page (`QITS_TEXT_REF_LINK`), any other mention emphasised.
 *
 * The text may sit in a row that is a button (`ui-branch-boxes`): following the link never presses
 * the row, by click or by Enter. Never draw one inside another link.
 */
@Component({
  selector: 'qits-text-ref',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsExit],
  template: `@if (exit(); as to) {
      <a
        class="text-accent underline"
        [qitsExit]="to.exit"
        [exitParams]="to.params"
        (click)="$event.stopPropagation()"
        (keydown.enter)="$event.stopPropagation()"
        >{{ ref().text }}</a
      >
    } @else if (href()) {
      <a
        class="text-accent underline"
        [href]="href()"
        (click)="$event.stopPropagation()"
        (keydown.enter)="$event.stopPropagation()"
        >{{ ref().text }}</a
      >
    } @else {
      <span class="font-semibold">{{ ref().text }}</span>
    }`,
  styles: `
    :host {
      display: inline;
    }
  `,
})
export class QitsTextRef {
  /** The slug of the project whose text this is. */
  readonly project = input.required<string>();
  /** The reference, as `scanRefs` found it. */
  readonly ref = input.required<ScannedRef>();

  private readonly linkFor = inject(QITS_TEXT_REF_LINK);
  private readonly link = computed(() => this.linkFor(this.project(), this.ref()));
  protected readonly exit = computed(() => {
    const link = this.link();
    return link && 'exit' in link ? link : undefined;
  });
  protected readonly href = computed(() => {
    const link = this.link();
    return link && 'href' in link ? link.href : undefined;
  });
}
