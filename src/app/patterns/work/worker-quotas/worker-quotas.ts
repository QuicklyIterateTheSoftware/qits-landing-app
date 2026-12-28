import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { QitsEntity, QitsField } from '@qits/angular';
import { quotaGroups } from '$core/work/quotas';
import { sentence } from '$core/work/workers';
import type { WorkQueueView } from '$core/work/workers.consumes';
import { Chip } from '$ui/components/chip/chip';
import { EmptyText } from '$ui/components/spinner/empty-text';

/**
 * How much of the usage limits of each harness's provider is used (qits-5726): each limit with its
 * reset and the time of the value, and whether it holds the harness back. Antigravity's limits are by
 * group of models, and the group that its workers do not use says so. Nothing with a service that does
 * not answer quotas.
 */
@Component({
  selector: 'app-worker-quotas',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, EmptyText, QitsEntity, QitsField],
  host: { class: 'block' },
  template: `
    @if (groups(); as shown) {
      <section
        class="mb-6 rounded-md border border-line bg-surface px-3 py-2 text-fg"
        aria-labelledby="quota-heading"
        [qitsEntity]="queue()"
        entityKey="mode"
        data-quotas
      >
        <h2 id="quota-heading" class="m-0 text-sm font-semibold">Quota of the providers</h2>
        @for (group of shown; track group.key) {
          <div class="mt-2" [attr.data-quota]="group.name">
            <h3 class="m-0 text-sm font-normal text-fg-soft">
              <span [fieldOf]="queue()" [qitsField]="marks.group">{{ group.name }}</span
              >&ngsp;
              @if (group.unused) {
                <span
                  class="text-xs text-fg-muted"
                  [fieldOf]="queue()"
                  [qitsField]="marks.counts"
                  data-unused
                  >(does not count: its workers do not use these)</span
                >
              }
            </h3>
            @if (group.lines.length) {
              <ul class="m-0 list-none p-0 text-sm" [attr.aria-label]="'Limits of ' + group.name">
                @for (line of group.lines; track line.key) {
                  <li
                    class="flex flex-wrap items-center gap-x-3 gap-y-1 py-1"
                    [qitsEntity]="line.quota"
                    entityKey="window"
                    data-limit
                  >
                    <span class="w-24 shrink-0" [fieldOf]="line.quota" [qitsField]="marks.window">{{
                      line.name
                    }}</span>
                    <span
                      class="h-2 w-32 shrink-0 overflow-hidden rounded-full bg-surface-active"
                      role="meter"
                      aria-valuemin="0"
                      aria-valuemax="100"
                      [attr.aria-label]="line.name + ' of ' + group.name"
                      [attr.aria-valuenow]="line.used"
                      [attr.aria-valuetext]="line.used + '% used'"
                    >
                      <span
                        class="block h-full rounded-full"
                        [class]="line.held ? 'bg-warning' : 'bg-fg-muted'"
                        [style.width.%]="line.used"
                      ></span>
                    </span>
                    <span
                      class="min-w-0 wrap-anywhere"
                      [fieldOf]="line.quota"
                      [qitsField]="marks.used"
                      data-used
                      >{{ line.text }}</span
                    >
                    @if (line.held) {
                      <ui-chip
                        label="held back"
                        tone="waiting"
                        [fieldOf]="line.quota"
                        [qitsField]="marks.held"
                      />
                    }
                    @if (line.why) {
                      <span
                        class="w-full text-warning-strong wrap-anywhere"
                        [fieldOf]="line.quota"
                        [qitsField]="marks.why"
                        data-held
                        >Held back: {{ sentence(line.why) }}</span
                      >
                    }
                  </li>
                }
              </ul>
            } @else {
              <p uiEmptyText class="m-0 text-sm text-fg-muted">Not known yet.</p>
            }
          </div>
        }
      </section>
    }
  `,
})
export class WorkerQuotas {
  readonly queue = input.required<WorkQueueView>();

  /** The time of the last read, against which resets are judged. */
  readonly now = input.required<number>();

  protected readonly groups = computed(() => {
    const groups = quotaGroups(this.queue(), this.now());
    return groups?.length ? groups : undefined;
  });

  protected readonly sentence = sentence;
  protected readonly marks = {
    group: { derived: ['quotas', 'settings.harnesses'] },
    counts: { derived: ['quotas'] },
    window: { derived: ['window'] },
    used: { derived: ['usedPercent', 'resetsAt', 'reportedAt'] },
    held: { derived: ['heldUntil'] },
    why: { derived: ['heldBecause'] },
  } as const;
}
