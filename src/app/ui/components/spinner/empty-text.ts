import { computed, Directive, inject, input } from '@angular/core';
import { Spinner, type LoadState } from './spinner';

/**
 * A list's empty text, which waits for the answer (qits-5076): it shows only once the `ui-spinner`
 * around it is `loaded`. A list has no entries while it is loading and after a failed load too, and
 * there the text would read as the answer.
 *
 * ```html
 * <ui-spinner [state]="state()">
 *   @if (rows().length === 0) {
 *     <p uiEmptyText>No targets are declared yet.</p>
 *   } @else { … }
 * </ui-spinner>
 * ```
 *
 * Until then it is invisible, to assistive technology too, but keeps its place, so nothing moves
 * when the answer is that there is nothing. The spinner may be further out, in the template of a
 * component around this one; without any, the text shows. A list whose read is not the spinner's
 * gives its own state: `[uiEmptyText]="state()"`.
 *
 * It is a class and never an `@if`, for the reason `ui-spinner` names (hydration). The lint rule
 * `app/empty-text-waits` (`scripts/eslint/`) reports an empty text that does not wait.
 */
@Directive({
  selector: '[uiEmptyText]',
  host: { '[class.invisible]': "shownState() !== 'loaded'" },
})
export class EmptyText {
  private readonly spinner = inject(Spinner, { optional: true });

  /** The list's own load state; without it, the surrounding spinner's. */
  readonly uiEmptyText = input<LoadState | ''>('');

  protected readonly shownState = computed(
    (): LoadState => this.uiEmptyText() || (this.spinner?.state() ?? 'loaded'),
  );
}
