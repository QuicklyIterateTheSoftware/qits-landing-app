import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { qitsMutation } from '@qits/angular';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import { describeRefusal, isChangeable } from '$core/release-requests/release-request-model';
import { RELOCATE_RELEASE } from '$core/release-requests/release-request.operations';
import type { ReleaseRelocation } from '$core/release-requests/release-relocation.consumes';
import {
  addressOf,
  refusedBy,
  relocateParams,
} from '$core/release-requests/release-request-writes';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';

/**
 * Move: sends a release request to another node when the one it runs on is full (qits-3964), as
 * `qits release-request relocate` does. The first press shows the node to move to (blank: the
 * node with the most room) and "Wait for the running step", and asks "Confirm move?"; the second
 * sends it through `qitsMutation(RELOCATE_RELEASE)`. The answer is no request but where it goes,
 * said below the button; the request's page reads the move from its steps as they run again. A
 * refusal (a step runs, no node has room, no such node) is said below the button. Drawn while the
 * request can still change.
 */
@Component({
  selector: 'app-release-relocate',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton],
  host: { class: 'block', '[class.hidden]': '!movable()' },
  template: `
    <div class="flex flex-wrap items-center justify-end gap-2">
      @if (pending()) {
        <input
          class="h-8 min-w-40 rounded-md border border-line-strong px-2 text-sm"
          type="text"
          [value]="target()"
          (input)="targetTyped($event)"
          placeholder="Node (blank: most room)"
          aria-label="Node to move the request to"
        />
        <label class="flex items-center gap-1 text-sm text-fg">
          <input type="checkbox" [checked]="force()" (change)="forceSwitched($event)" />
          Wait for the running step
        </label>
      }
      <ui-action-button [action]="action()" />
    </div>
    @if (moved(); as moved) {
      <p class="mt-1 mb-0 text-right text-sm text-fg-muted" role="status" data-relocation>
        {{ sentence(moved) }}
      </p>
    }
    @if (failure(); as failure) {
      <p class="mt-1 mb-0 text-right text-sm text-danger" role="alert">
        Could not move this request — {{ failure }}.
      </p>
    }
  `,
})
export class ReleaseRelocate {
  private readonly relocation = qitsMutation(RELOCATE_RELEASE);

  readonly request =
    input.required<Pick<ReleaseRequest, 'qualifiedId' | 'projectSlug' | 'state'>>();

  protected readonly movable = computed(() => isChangeable(this.request()));

  /** Pressed once: the node and the wait show, and the button asks for confirmation. */
  protected readonly pending = signal(false);
  protected readonly target = signal('');
  protected readonly force = signal(false);
  private readonly inFlight = signal(false);
  protected readonly moved = signal<ReleaseRelocation | null>(null);
  protected readonly failure = signal<string | null>(null);

  protected readonly action = computed((): Action => ({
    label: this.pending() ? 'Confirm move?' : 'Move',
    variant: 'muted',
    disabled: this.inFlight(),
    callback: () => void this.press(),
  }));

  protected targetTyped(event: Event): void {
    this.target.set((event.target as HTMLInputElement).value);
  }

  protected forceSwitched(event: Event): void {
    this.force.set((event.target as HTMLInputElement).checked);
  }

  protected sentence(moved: ReleaseRelocation): string {
    return relocationSentence(moved);
  }

  private async press(): Promise<void> {
    if (!this.pending()) {
      this.pending.set(true);
      this.target.set('');
      this.force.set(false);
      this.moved.set(null);
      this.failure.set(null);
      return;
    }
    this.pending.set(false);
    this.inFlight.set(true);
    this.failure.set(null);
    try {
      const answer = await this.relocation.run(
        relocateParams(addressOf(this.request()), this.target(), this.force()),
      );
      this.moved.set(answer ?? null);
    } catch (error) {
      const refused = refusedBy(error);
      this.failure.set(describeRefusal(refused.status, refused.message));
    }
    this.inFlight.set(false);
  }
}

/** "Moves from workstation to qits-laptop now." or "… once the running step ended.", then why. */
export function relocationSentence(moved: ReleaseRelocation): string {
  const when = moved.waitsForStep ? 'once the running step ended' : 'now';
  const detail = moved.detail?.trim() ? ` ${moved.detail.trim()}` : '';
  return `Moves from ${moved.from} to ${moved.to} ${when}.${detail}`;
}
