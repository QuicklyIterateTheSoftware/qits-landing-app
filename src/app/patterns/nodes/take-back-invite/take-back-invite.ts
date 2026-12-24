import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { qitsMutation } from '@qits/angular';
import { nodesRefusal } from '$core/nodes/nodes-refusals';
import { JOIN_TOKEN_REVOKE } from '$core/nodes/nodes.operations';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';

/**
 * Takes a node's unused invite back (qits-5015): its join token stops working. A node that joined
 * already stays. Emits `taken` once it is done.
 */
@Component({
  selector: 'app-take-back-invite',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton],
  host: { class: 'block' },
  template: `
    <ui-action-button [action]="action()" />
    @if (refusal(); as text) {
      <p class="mt-2 mb-0 text-sm text-danger" role="alert">{{ text }}</p>
    }
  `,
})
export class TakeBackInvite {
  /** The node's name. */
  readonly node = input.required<string>();
  readonly taken = output<void>();

  private readonly revoking = qitsMutation(JOIN_TOKEN_REVOKE);
  private readonly pending = signal(false);
  protected readonly refusal = signal<string | null>(null);

  protected readonly action = computed((): Action => ({
    label: 'Take the invite back',
    variant: 'muted',
    disabled: this.pending(),
    callback: () => void this.take(),
  }));

  private async take(): Promise<void> {
    this.refusal.set(null);
    this.pending.set(true);
    try {
      await this.revoking.run({ path: { node: this.node() } });
      this.taken.emit();
    } catch (error) {
      this.refusal.set(nodesRefusal(error));
    } finally {
      this.pending.set(false);
    }
  }
}
