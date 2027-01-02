import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { qitsMutation } from '@qits/angular';
import { AGENT_SET_HARNESS_PIN } from '$core/workspaces/agent-actions.operations';
import { describeRefusal, outcomeOf, sentence } from '$core/workspaces/refusals';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';

/**
 * Pin or unpin an active agent's harness (qits-6209) so automatic weekly-quota transitions (>97%
 * weekly quota) do not fire on it while manual transitions remain allowed. Single-click reversible
 * toggle: sends `PUT /workspaces/api/agents/{id}/harness-pin` through
 * `qitsMutation(AGENT_SET_HARNESS_PIN)`, shows an inline `role="alert"` on refusal, and emits
 * `changed` on success so the page reads the agent again.
 */
@Component({
  selector: 'app-agent-harness-pin',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton],
  host: { class: 'block' },
  template: `
    <div class="flex flex-wrap items-center gap-2">
      <ui-action-button [action]="toggle()" />
    </div>
    @if (problem(); as problem) {
      <p class="m-0 mt-1 text-sm text-danger" role="alert">{{ problem }}</p>
    }
  `,
})
export class AgentHarnessPin {
  private readonly setting = qitsMutation(AGENT_SET_HARNESS_PIN);

  readonly agentId = input.required<string>();

  /** Whether the agent's harness is currently pinned. */
  readonly pinned = input(false);

  /** The pin was updated: the page reads the agent again. */
  readonly changed = output<void>();

  protected readonly pending = signal<'pin' | 'unpin' | null>(null);
  protected readonly problem = signal<string | null>(null);

  protected readonly toggle = computed((): Action => {
    const pinned = this.pinned();
    const pending = this.pending();
    return {
      label:
        pending === 'pin'
          ? 'Pinning…'
          : pending === 'unpin'
            ? 'Unpinning…'
            : pinned
              ? 'Unpin harness'
              : 'Pin harness',
      variant: 'muted',
      disabled: pending !== null,
      details: pinned
        ? {
            title: 'Unpin the agent’s harness',
            items: [
              'Allows automatic weekly-quota transitions again once weekly quota exceeds 97%.',
              'Manual harness transitions remain allowed either way.',
            ],
          }
        : {
            title: 'Pin the agent’s harness',
            items: [
              'Opts this agent out of automatic weekly-quota transitions (>97% weekly quota).',
              'Lets you use the remaining weekly quota interactively; manual transitions remain allowed.',
            ],
          },
      callback: () => void this.togglePin(),
    };
  });

  private async togglePin(): Promise<void> {
    if (this.pending() !== null) return;
    const next = !this.pinned();
    this.pending.set(next ? 'pin' : 'unpin');
    this.problem.set(null);
    const outcome = await outcomeOf(this.setting, {
      path: { id: this.agentId() },
      body: { pinned: next },
    });
    this.pending.set(null);
    if (outcome.ok) {
      this.changed.emit();
      return;
    }
    this.problem.set(
      sentence(
        `The agent’s harness was not ${next ? 'pinned' : 'unpinned'} — ${describeRefusal(outcome)}`,
      ),
    );
  }
}
