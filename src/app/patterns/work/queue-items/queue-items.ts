import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { exit, outcomes, QitsEntity, QitsExit, QitsField } from '@qits/angular';
import type { WorkQueueItem } from '../../../api/projects';
import { projectOfItem } from '$core/work/work-ids';
import { AgentName } from '$patterns/agents/agent-name/agent-name';
import { Chip } from '$ui/components/chip/chip';
import { Tag } from '$ui/components/tag/tag';

/** A ticket or an epic as the Workers page's lists have it; each list has some of the last three. */
export type QueueItem = Pick<WorkQueueItem, 'qualifiedId' | 'title' | 'status'> &
  Partial<Pick<WorkQueueItem, 'holder' | 'returned' | 'note'>>;

/**
 * Tickets and epics of any project, one a line (qits-5552): the id and the title, which open the
 * item's page in its own project (`open-queue-item` `open`), its status, and what the list knows
 * besides: who holds it, that somebody gave it back, why the queue leaves it alone. A list with a
 * `first` shows only so many, and the rest after **Show all**.
 */
@Component({
  selector: 'app-queue-items',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AgentName, Chip, QitsEntity, QitsExit, QitsField, Tag],
  host: { class: 'block' },
  template: `
    <ul class="m-0 flex list-none flex-col p-0 text-sm" [id]="id()" [attr.aria-label]="label()">
      @for (item of shown(); track item.qualifiedId) {
        <li
          class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-line-subtle py-1.5 last:border-b-0"
          [qitsEntity]="item"
          entityKey="qualifiedId"
        >
          <a
            class="min-w-0 text-fg no-underline wrap-anywhere hover:underline"
            [qitsExit]="opening.open"
            [exitParams]="{ id: item.qualifiedId }"
          >
            <span
              class="mr-1 font-mono text-xs text-fg-muted"
              [fieldOf]="item"
              qitsField="qualifiedId"
              >{{ item.qualifiedId }}</span
            >&ngsp;<span [fieldOf]="item" qitsField="title">{{ item.title }}</span>
          </a>
          <ui-tag [fieldOf]="item" [qitsField]="marks.status" [label]="statusOf(item.status)" />
          @if (item.returned) {
            <ui-chip
              label="given back"
              tone="waiting"
              [fieldOf]="item"
              [qitsField]="marks.returned"
            />
          }
          @if (holders() && item.holder) {
            <span class="text-xs text-fg-soft"
              >with
              <span [fieldOf]="item" [qitsField]="marks.holder">
                @let holder = holderParts(item.holder);
                {{ holder.prefix }}
                @if (holder.resolve) {
                  <app-agent-name [name]="holder.name" [agentId]="null" [resolveByName]="true" />
                } @else {
                  {{ holder.name }}
                }
              </span></span
            >
          }
          @if (item.note) {
            <span
              class="w-full text-xs text-fg-soft wrap-anywhere"
              [fieldOf]="item"
              qitsField="note"
              >{{ item.note }}</span
            >
          }
        </li>
      }
    </ul>
    @if (folds()) {
      <button
        type="button"
        class="mt-1 cursor-pointer border-0 bg-transparent p-0 text-sm font-semibold text-fg-soft underline hover:text-fg"
        [attr.aria-expanded]="all()"
        [attr.aria-controls]="id()"
        [attr.aria-label]="(all() ? 'Show fewer: ' : 'Show all: ') + label()"
        (click)="all.set(!all())"
      >
        {{ all() ? 'Show fewer' : 'Show all' }}
      </button>
    }
  `,
})
export class QueueItems {
  readonly items = input.required<readonly QueueItem[]>();

  /** Whether each item says who has it: not in a list of one worker's items. */
  readonly holders = input(true);

  /** The list's name. */
  readonly label = input.required<string>();

  /** How many it shows at first; undefined for all. */
  readonly first = input<number | undefined>(undefined);

  protected readonly all = signal(false);
  protected readonly folds = computed(() => this.items().length > (this.first() ?? Infinity));
  protected readonly shown = computed(() =>
    this.folds() && !this.all() ? this.items().slice(0, this.first()) : this.items(),
  );
  protected readonly id = computed(
    () => `queue-items-${this.label().toLowerCase().replace(/\W+/g, '-')}`,
  );

  protected readonly opening = outcomes('open-queue-item', {
    open: exit('work/detail/:id'),
  });

  protected readonly marks = {
    status: { derived: ['status'] },
    returned: { derived: ['returned'] },
    holder: { derived: ['holder'] },
  } as const;

  protected holderParts(holder: string): {
    readonly prefix: string;
    readonly name: string;
    readonly resolve: boolean;
  } {
    if (holder.startsWith('tok-')) {
      return { prefix: '', name: 'an agent', resolve: false };
    }
    if (holder === 'the new worker') {
      return { prefix: '', name: holder, resolve: false };
    }
    if (/^worker-\d+$/.test(holder)) {
      return { prefix: '', name: holder, resolve: true };
    }
    return { prefix: 'the agent ', name: holder, resolve: true };
  }

  protected projectOf(id: string): string {
    return projectOfItem(id) ?? '';
  }

  /** A status as words: `READY_FOR_DEV` is "ready for dev". */
  protected statusOf(status: string): string {
    return status.toLowerCase().replace(/_/g, ' ');
  }
}
