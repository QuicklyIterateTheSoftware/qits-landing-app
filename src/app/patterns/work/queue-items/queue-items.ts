import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { exit, outcomes, QitsEntity, QitsExit, QitsField } from '@qits/angular';
import { projectOfItem } from '$core/work/work-ids';
import { Chip } from '$ui/components/chip/chip';
import { Tag } from '$ui/components/tag/tag';

/** A ticket or an epic as the Workers page's lists have it; each list has some of the last three. */
export interface QueueItem {
  readonly qualifiedId: string;
  readonly title: string;
  readonly status: string;
  readonly holder?: string | null;
  readonly returned?: boolean;
  readonly note?: string | null;
}

/**
 * Tickets and epics of any project, one a line (qits-5552): the id and the title, which open the
 * item's page in its own project (`open-queue-item` `open`), its status, and what the list knows
 * besides: who holds it, that somebody gave it back, why the queue leaves it alone.
 */
@Component({
  selector: 'app-queue-items',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, QitsEntity, QitsExit, QitsField, Tag],
  host: { class: 'block' },
  template: `
    <ul class="m-0 flex list-none flex-col p-0 text-sm" [attr.aria-label]="label()">
      @for (item of items(); track item.qualifiedId) {
        <li
          class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-line-subtle py-1.5 last:border-b-0"
          [qitsEntity]="item"
          entityKey="qualifiedId"
        >
          <a
            class="min-w-0 text-fg no-underline wrap-anywhere hover:underline"
            [qitsExit]="opening.open"
            [exitParams]="{ slug: projectOf(item.qualifiedId), id: item.qualifiedId }"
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
              >with <span [fieldOf]="item" qitsField="holder">{{ item.holder }}</span></span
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
  `,
})
export class QueueItems {
  readonly items = input.required<readonly QueueItem[]>();

  /** Whether each item says who has it: not in a list of one worker's items. */
  readonly holders = input(true);

  /** The list's name. */
  readonly label = input.required<string>();

  protected readonly opening = outcomes('open-queue-item', {
    open: exit('projects/:slug/work/detail/:id'),
  });

  protected readonly marks = {
    status: { derived: ['status'] },
    returned: { derived: ['returned'] },
  } as const;

  protected projectOf(id: string): string {
    return projectOfItem(id) ?? '';
  }

  /** A status as words: `READY_FOR_DEV` is "ready for dev". */
  protected statusOf(status: string): string {
    return status.toLowerCase().replace(/_/g, ' ');
  }
}
