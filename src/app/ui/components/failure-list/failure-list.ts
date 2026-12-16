import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { failureWord, type StepFailure } from '$core/release/step-failures';

/**
 * What failed in a failed step (qits-4026): each failing test or compiler error, its name, then its
 * first error lines as the log printed them. Drawn in the shape of `ui-test-results`' failing tests.
 */
@Component({
  selector: 'ui-failure-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block text-sm' },
  template: `
    <ul class="m-0 flex list-none flex-col gap-1.5 p-0" [attr.aria-label]="label()">
      @for (failure of failures(); track $index) {
        <li class="rounded border border-danger-line bg-danger-soft px-2 py-1" data-failure>
          <div class="flex flex-wrap items-baseline gap-x-2">
            <span
              class="rounded bg-danger px-1 text-[0.6875rem] leading-4 font-semibold text-fg-on-accent"
              >{{ word(failure.kind) }}</span
            >
            <span class="font-mono font-semibold break-all">{{ failure.name }}</span>
          </div>
          @for (line of failure.lines; track $index) {
            <p
              class="m-0 mt-0.5 font-mono text-xs break-words whitespace-pre-wrap text-danger-strong"
            >
              {{ line }}
            </p>
          }
        </li>
      }
    </ul>
  `,
})
export class FailureList {
  readonly failures = input.required<readonly StepFailure[]>();
  /** The list's accessible name. */
  readonly label = input('What failed');

  protected readonly word = failureWord;
}
