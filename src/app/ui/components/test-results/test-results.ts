import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { TestFigure } from '$core/release-requests/test-report';
import { Stat } from '$ui/components/stat/stat';

/**
 * The figures of a test report, each with its change against the report it is compared with
 * (`against`), or why there is nothing to compare with. The tests themselves are `ui-test-list`'s.
 */
@Component({
  selector: 'ui-test-results',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Stat],
  host: { class: 'block text-sm' },
  template: `
    <div
      class="grid grid-cols-2 gap-2"
      [class]="figures().length > 4 ? 'sm:grid-cols-5' : 'sm:grid-cols-4'"
    >
      @for (figure of figures(); track figure.label) {
        <ui-stat [label]="figure.label" [attr.data-figure]="figure.label">
          {{ figure.value }}
          @if (figure.change) {
            <span class="ml-1 text-xs font-normal" [class]="tones[figure.tone ?? 'none']"
              >({{ figure.change }})</span
            >
          }
        </ui-stat>
      }
    </div>
    <p class="mt-1 mb-0 text-xs break-words text-fg-muted" data-against>{{ against() }}</p>
  `,
})
export class TestResultsView {
  readonly figures = input.required<readonly TestFigure[]>();
  /** What the changes are against, as a sentence. */
  readonly against = input('');

  protected readonly tones = {
    worse: 'text-danger',
    better: 'text-success',
    none: 'text-fg-muted',
  } as const;
}
