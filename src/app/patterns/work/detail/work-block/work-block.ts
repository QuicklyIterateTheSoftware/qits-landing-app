import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { qitsMutation } from '@qits/angular';
import { blockParams } from '$core/work/work-edits';
import { BLOCK_WORK } from '$core/work/work-edits.operations';
import { workWriteRunRefusal } from '$core/work/work-writes';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';

/**
 * Block's or Unblock's own form (qits-3087, ported from qits-projects-frontend's entity page):
 * Block asks what is in the way (required); Unblock takes an optional note. Confirm sends
 * `qitsMutation(BLOCK_WORK)` (`setWorkBlocked`); a refusal shows below the buttons and the typed
 * text stays. `changed` fires once it went through (the page then reads the item again), `cancelled`
 * on Cancel.
 */
@Component({
  selector: 'app-work-block',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton],
  host: { class: 'block' },
  template: `
    <div
      class="flex flex-col gap-3 rounded-md border border-line-strong bg-surface-subtle p-4"
      role="group"
      [attr.aria-label]="heading()"
    >
      <p class="m-0 text-sm font-semibold text-fg">{{ heading() }}</p>
      <label class="flex flex-col gap-1 text-sm text-fg">
        {{ blocked() ? 'Note (optional)' : 'What is in the way?' }}
        <textarea
          class="min-h-16 w-full rounded-md border border-line-strong p-2 text-sm"
          [attr.aria-label]="blocked() ? 'Note' : 'Reason'"
          [value]="reason()"
          (input)="typed($event)"
        ></textarea>
      </label>
      <div class="flex justify-end gap-2">
        <ui-action-button [action]="cancelAction()" />
        <ui-action-button [action]="confirmAction()" />
      </div>
      @if (failure(); as failure) {
        <p class="m-0 text-sm text-danger" role="alert">{{ failure }}</p>
      }
    </div>
  `,
})
export class WorkBlock {
  private readonly blocking = qitsMutation(BLOCK_WORK);

  readonly qualifiedId = input.required<string>();
  /** Whether the item is blocked now: the form then unblocks it. */
  readonly blocked = input.required<boolean>();
  readonly changed = output<void>();
  readonly cancelled = output<void>();

  protected readonly reason = signal('');
  protected readonly writing = signal(false);
  protected readonly failure = signal<string | null>(null);

  protected readonly heading = computed(
    () => `${this.blocked() ? 'Unblock' : 'Block'} ${this.qualifiedId()}`,
  );

  protected readonly confirmAction = computed((): Action => {
    const unblock = this.blocked();
    return {
      label: this.writing() ? 'Saving…' : unblock ? 'Confirm unblock' : 'Confirm block',
      variant: unblock ? 'success' : 'danger',
      disabled: this.writing() || (!unblock && !this.reason().trim()),
      callback: () => void this.confirm(),
    };
  });

  protected readonly cancelAction = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: this.writing(),
    callback: () => this.cancelled.emit(),
  }));

  protected typed(event: Event): void {
    this.reason.set((event.target as HTMLTextAreaElement).value);
    this.failure.set(null);
  }

  private async confirm(): Promise<void> {
    if (this.writing()) return;
    const block = !this.blocked();
    if (block && !this.reason().trim()) return;
    this.writing.set(true);
    this.failure.set(null);
    try {
      await this.blocking.run(blockParams(this.qualifiedId(), block, this.reason()));
      this.changed.emit();
    } catch (error) {
      this.failure.set(
        `Could not ${block ? 'block' : 'unblock'} it — ${workWriteRunRefusal(error)}`,
      );
    } finally {
      this.writing.set(false);
    }
  }
}
