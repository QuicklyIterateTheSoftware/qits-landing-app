import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';
import { testCount, type StepTests } from '$core/release/step-tests';

/**
 * How many tests a release step ran (qits-5228): `1812 / ~4019, 2 failed` while it runs (`live`),
 * `4021 tests, 2 failed` once it ended or when nobody can guess the total; nothing without a count.
 * Failures are bold, with a cross, in the danger colour. The tooltip says it as a sentence, the
 * skipped ones too, and a screen reader reads that sentence instead of the signs. It is no live
 * region: a running step's count changes every ten seconds.
 */
@Component({
  selector: 'ui-test-count',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // `relative` keeps the hidden sentence where the count is, so it widens no page.
  host: { class: 'relative inline-block' },
  template: `
    @if (shown(); as count) {
      <span class="tabular-nums" aria-hidden="true" [title]="count.said" data-count
        ><span class="whitespace-nowrap">{{ count.count }}{{ count.failures ? ',' : '' }}</span>
        @if (count.failures) {
          &ngsp;<span class="font-semibold whitespace-nowrap text-danger" data-failures
            ><svg
              viewBox="0 0 24 24"
              class="mr-0.5 inline size-[0.85em] align-[-0.05em]"
              fill="none"
              stroke="currentColor"
              stroke-width="4"
              stroke-linecap="round"
            >
              <path d="M5 5l14 14M19 5 5 19" /></svg
            >{{ count.failures }}</span
          >
        }</span
      ><span class="sr-only">{{ count.said }}</span>
    }
  `,
})
export class TestCountView {
  readonly tests = input.required<StepTests | null | undefined>();
  /** The step still runs: the count is one so far, against the expected total where there is one. */
  readonly live = input(false, { transform: booleanAttribute });

  protected readonly shown = computed(() => testCount(this.tests(), this.live()));
}
