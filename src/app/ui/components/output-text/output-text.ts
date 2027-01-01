import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { outputSegments } from '$core/release/ansi';

/**
 * What a program wrote, as preformatted text under a label: its ANSI colours kept, every other escape
 * and control character left out. It is only ever text, never HTML.
 */
@Component({
  selector: 'ui-output-text',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <p class="m-0 mb-1 text-xs font-semibold text-fg-soft" aria-hidden="true">{{ label() }}</p>
    <pre
      class="m-0 max-h-[32rem] overflow-auto rounded bg-surface-muted p-2 font-mono text-xs wrap-anywhere whitespace-pre-wrap text-fg"
      tabindex="0"
      role="region"
      [attr.aria-label]="label()"
    >@for (segment of segments(); track $index) {<span [class]="segment.classes">{{ segment.text }}</span>}</pre>
  `,
})
export class OutputText {
  readonly label = input.required<string>();
  readonly text = input.required<string>();

  protected readonly segments = computed(() => outputSegments(this.text()));
}
