import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  viewChild,
} from '@angular/core';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';

/**
 * One setting that is a line of text (qits-5015): its value, and Edit, which opens a field with Save
 * and Cancel. `save` gets the line and answers why it was refused, or null once it is saved; the page
 * then hands in the new value.
 */
@Component({
  selector: 'app-edit-line',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton],
  host: { class: 'block' },
  template: `
    @if (editing()) {
      <form class="grid gap-2" (submit)="$event.preventDefault(); submit()">
        <input
          #field
          class="h-9 w-full max-w-xl min-w-0 rounded-md border border-line-strong bg-surface px-2 font-mono text-sm text-fg"
          type="text"
          autocomplete="off"
          spellcheck="false"
          [attr.aria-label]="label()"
          [placeholder]="example()"
          [value]="value()"
          [disabled]="pending()"
        />
        @if (refusal(); as text) {
          <p class="m-0 text-sm text-danger" role="alert">{{ text }}</p>
        }
        <div class="flex flex-wrap gap-2">
          <ui-action-button [action]="saving()" />
          <ui-action-button [action]="cancel" />
        </div>
      </form>
    } @else {
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span class="min-w-0 font-mono text-sm break-all text-fg">
          @if (value()) {
            {{ value() }}{{ unit() }}
          } @else {
            <span class="font-sans text-fg-muted">{{ none() }}</span>
          }
        </span>
        <ui-action-button [action]="edit()" />
      </div>
    }
  `,
})
export class EditLine {
  /** What the line is, which names the field and the Edit button. */
  readonly label = input.required<string>();
  readonly value = input.required<string>();
  /** Shown after the value, such as ` MB`. */
  readonly unit = input('');
  /** Shown while the value is empty. */
  readonly none = input('None');
  readonly example = input('');
  readonly save = input.required<(line: string) => Promise<string | null>>();

  private readonly injector = inject(Injector);
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');

  protected readonly editing = signal(false);
  protected readonly pending = signal(false);
  protected readonly refusal = signal<string | null>(null);

  protected readonly edit = computed((): Action => ({
    label: `Edit ${this.label().toLowerCase()}`,
    variant: 'muted',
    callback: () => {
      this.refusal.set(null);
      this.editing.set(true);
      afterNextRender(() => this.field()?.nativeElement.focus(), { injector: this.injector });
    },
  }));
  protected readonly saving = computed((): Action => ({
    label: this.pending() ? 'Saving…' : 'Save',
    variant: 'success',
    disabled: this.pending(),
    callback: () => void this.submit(),
  }));
  protected readonly cancel: Action = {
    label: 'Cancel',
    variant: 'muted',
    callback: () => this.editing.set(false),
  };

  protected async submit(): Promise<void> {
    const line = this.field()?.nativeElement.value;
    if (line === undefined || this.pending()) return;
    this.pending.set(true);
    const refusal = await this.save()(line);
    this.pending.set(false);
    this.refusal.set(refusal);
    if (refusal === null) this.editing.set(false);
  }
}
