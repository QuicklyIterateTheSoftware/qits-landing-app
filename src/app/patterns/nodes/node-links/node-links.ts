import {
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { qitsMutation } from '@qits/angular';
import {
  directOf,
  LINK_LABELS,
  type LinkState,
  type NodeLink,
  suggestionOf,
  wayOf,
} from '$core/nodes/node-links';
import { NodeNetwork } from '$core/nodes/node-network';
import { DIRECT_FORBIDDEN, nodesRefusal } from '$core/nodes/nodes-refusals';
import { DIRECT_DELETE, SUGGESTION_ACCEPT, SUGGESTION_DISMISS } from '$core/nodes/nodes.operations';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Chip, type ChipTone } from '$ui/components/chip/chip';

const TONES: Readonly<Record<LinkState, ChipTone>> = {
  direct: 'ok',
  gateway: 'neutral',
  broken: 'failed',
  suggested: 'waiting',
  unknown: 'neutral',
};

/**
 * Pairs of nodes as a list (qits-5015): the way each is connected, why a direct connection fails,
 * and everything the graph can do with a line. "Connect directly" and "Change" emit `connect`, for
 * the page to open its dialog; Delete (asked twice), Accept and Dismiss write here and read the
 * page's `NodeNetwork` again. `picked` marks the row of the line pressed in the graph.
 *
 * What an agent reported (`problem`) is another machine's text: it is only ever shown as text.
 */
@Component({
  selector: 'app-node-links',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, Chip],
  host: { class: 'block' },
  template: `
    <ul class="m-0 grid list-none gap-2 p-0" [attr.aria-label]="label()">
      @for (link of links(); track link.key) {
        <li
          class="rounded-md border bg-surface px-3 py-2 text-sm"
          [class]="link.key === picked() ? 'border-accent ring-1 ring-accent' : 'border-line'"
          [attr.data-link]="link.key"
          [attr.data-picked]="link.key === picked() ? '' : null"
        >
          <p class="m-0 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 font-semibold text-fg">
            <span class="min-w-0 break-words" data-derived>{{ names(link) }}</span>
            <ui-chip [label]="labels[link.state]" [tone]="tones[link.state]" />
          </p>
          <p class="mt-1 mb-0 break-words text-fg-soft">{{ way(link) }}</p>
          @if (link.direct) {
            <p class="mt-1 mb-0 break-words text-fg-soft">{{ direct(link) }}</p>
          }
          @if (link.problem; as problem) {
            <p class="mt-1 mb-0 break-words text-danger-strong" data-problem>
              {{ link.direct ? 'It is not in use' : 'Reported' }}: {{ problem }}
            </p>
          }
          @if (link.suggestion; as suggestion) {
            <p class="mt-1 mb-0 break-words text-fg-soft" data-suggestion>
              {{ suggested(suggestion) }}
            </p>
          }
          <div class="mt-2 flex flex-wrap gap-2">
            @for (action of actions(link); track $index) {
              <ui-action-button [action]="action" />
            }
          </div>
          @if (refusal(); as refused) {
            @if (refused.key === link.key) {
              <p class="mt-2 mb-0 text-danger" role="alert">{{ refused.text }}</p>
            }
          }
        </li>
      }
    </ul>
  `,
})
export class NodeLinks {
  readonly links = input.required<readonly NodeLink[]>();
  readonly label = input('Connections');
  readonly picked = input<string | null>(null);

  /** The person wants to define or change this pair's direct connection. */
  readonly connect = output<NodeLink>();

  private readonly network = inject(NodeNetwork);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly labels = LINK_LABELS;
  protected readonly tones = TONES;
  protected readonly way = wayOf;
  protected readonly direct = directOf;
  protected readonly suggested = suggestionOf;

  private readonly deleting = qitsMutation(DIRECT_DELETE);
  private readonly accepting = qitsMutation(SUGGESTION_ACCEPT);
  private readonly dismissing = qitsMutation(SUGGESTION_DISMISS);

  /** The pair whose Delete waits for its confirmation, and the one being written. */
  private readonly confirming = signal<string | null>(null);
  private readonly pending = signal<string | null>(null);
  protected readonly refusal = signal<{ readonly key: string; readonly text: string } | null>(null);

  constructor() {
    // The row of a line pressed in the graph may be further down the list.
    effect(() => {
      const picked = this.picked();
      if (picked === null) return;
      const rows = this.element.nativeElement.querySelectorAll<HTMLElement>('[data-link]');
      const row = [...rows].find((each) => each.dataset['link'] === picked);
      row?.scrollIntoView?.({ block: 'nearest' });
    });
  }

  protected names(link: NodeLink): string {
    return `${link.from} ${link.direct || link.suggestion ? '→' : '–'} ${link.to}`;
  }

  protected actions(link: NodeLink): readonly Action[] {
    const { key, suggestion } = link;
    const disabled = this.pending() !== null;
    const actions: Action[] = [];
    if (suggestion) {
      const path = { suggestion: suggestion.id };
      actions.push(
        {
          label: 'Accept',
          variant: 'success',
          disabled,
          callback: () => void this.write(key, () => this.accepting.run({ path })),
        },
        {
          label: 'Dismiss',
          variant: 'muted',
          disabled,
          callback: () => void this.write(key, () => this.dismissing.run({ path })),
        },
      );
    }
    actions.push({
      label: link.direct ? 'Change' : 'Connect directly',
      variant: 'muted',
      disabled,
      callback: () => this.connect.emit(link),
    });
    if (link.direct) {
      const sure = this.confirming() === key;
      const path = { caller: link.from, callee: link.to };
      actions.push({
        label: sure ? 'Really delete?' : 'Delete',
        variant: sure ? 'danger' : 'muted',
        disabled,
        details: { items: ['The two nodes go through a gateway again.'] },
        callback: () =>
          sure ? void this.write(key, () => this.deleting.run({ path })) : this.confirming.set(key),
      });
    }
    return actions;
  }

  private async write(key: string, run: () => Promise<unknown>): Promise<void> {
    this.confirming.set(null);
    this.refusal.set(null);
    this.pending.set(key);
    try {
      await run();
    } catch (error) {
      this.refusal.set({ key, text: nodesRefusal(error, DIRECT_FORBIDDEN) });
    } finally {
      this.pending.set(null);
      // Refused too: somebody else may have decided or deleted it.
      this.network.reload();
    }
  }
}
