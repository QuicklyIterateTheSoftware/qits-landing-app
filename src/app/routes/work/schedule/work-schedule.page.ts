import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  PLATFORM_ID,
  signal,
  untracked,
} from '@angular/core';
import { exit, outcomes, QitsExit, sourceMark } from '@qits/angular';
import { projectOf } from '$core/work/work-ids';
import { AssigneeFilter } from '$core/work/assignee-filter';
import { SelectedWork } from '$core/work/selected-work';
import { WorkCriteriaReads, type WorkCriteria } from '$core/work/work-criteria';
import type { WorkEntry } from '$core/work/work.consumes';
import { WORK_MARKS } from '$core/work/work-marks';
import { formatWorkStatus } from '$core/work/work-statuses';
import { WorkMoves } from '$core/work/work-moves';
import { WORK_CRITERIA } from '$core/work/work-detail.operations';
import { Markdown } from '$ui/components/markdown/markdown';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';
import { Tag } from '$ui/components/tag/tag';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { ProjectTag } from '$patterns/projects/project-tag/project-tag';
import { WorkRef } from '$patterns/work/work-ref/work-ref';

/** One listed item, with what the page shows beside it. */
interface ScheduleRow {
  readonly entry: WorkEntry;
  readonly qualifiedId: string;
  /** Its acceptance criteria; undefined until their read starts. */
  readonly criteria: WorkCriteria | undefined;
  /** Why its last move failed (the service's 409, verbatim); empty when it did not. */
  readonly refusal: string;
  /** A move of it is on its way. */
  readonly moving: boolean;
}

/** The status a person schedules work into, and the one unscheduling takes it back to. */
const SCHEDULED = 'READY_FOR_DEV';
const REFINED = 'REFINED';

/**
 * The Schedule tab, at `/work/schedule`: where a person decides which refined work
 * an agent may start (qits-887). Three lists, epics and tickets only (a feature or a task moves with
 * its epic), each with its acceptance criteria (`WorkCriteriaReads`, one `getWork` read per item:
 * the project's work list does not carry them):
 *
 * - **To schedule**: every REFINED epic and ticket. The person ticks several and confirms
 *   "Schedule": each moves to READY_FOR_DEV through qits-projects' status door with the viewer's
 *   own session, which is the person's approval the service asks for. An epic takes its features
 *   and tasks along (the service's cascade).
 * - **Scheduled, not started**: every READY_FOR_DEV epic and ticket. "Unschedule" moves one back to
 *   REFINED.
 * - **Started, nobody assigned**: every epic or ticket past READY_FOR_DEV and not verified that
 *   nobody holds, with its status (qits-5519, qits-6079). It is not on In Progress: it waits here
 *   for somebody.
 *
 * Each item's title opens its page (the declared exit `open-scheduled-item` `open`, epic
 * qits-2000); its work reference does too (`app-work-ref`'s own).
 *
 * A move the service refuses (a 409: no acceptance criteria, or a caller it does not take for a
 * person) shows its message under the item, verbatim, until the item's next move. The lists follow
 * every `EntityTransitioned`, as every work page does (`WorkLayout`).
 */
@Component({
  selector: 'app-work-schedule-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    EmptyText,
    Markdown,
    NgTemplateOutlet,
    PageLayoutComponent,
    ProjectTag,
    QitsExit,
    Spinner,
    Tag,
    WorkRef,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-6 pb-12">
      <app-page-layout title="Schedule">
        <ui-spinner [state]="work.state()" class="min-h-48">
          <div class="flex flex-col gap-10">
            <section class="flex flex-col gap-3" aria-labelledby="schedule-to-schedule">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h2 id="schedule-to-schedule" class="m-0 text-lg font-semibold text-fg">
                  To schedule
                </h2>
                <button
                  type="button"
                  class="rounded-md border border-success bg-success px-3 py-1.5 text-sm text-fg-on-accent hover:bg-success/90 disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-muted disabled:text-fg-muted"
                  [disabled]="!chosen().length"
                  (click)="schedule()"
                >
                  {{ chosen().length ? 'Schedule ' + chosen().length : 'Schedule' }}
                </button>
              </div>
              <p class="m-0 text-sm text-fg-soft">
                Refined epics and tickets. Scheduling marks them ready for dev, so an agent may
                start them; an epic takes its features and tasks along.
              </p>
              <ul
                class="m-0 list-none flex-col gap-2 p-0"
                [class]="toSchedule().length ? 'flex' : 'hidden'"
                [attr.data-qits-source]="marks.source"
              >
                @for (row of toSchedule(); track row.qualifiedId) {
                  <li
                    class="flex min-w-0 flex-col gap-2.5 rounded-md border border-line bg-surface p-3 text-sm"
                    [attr.data-qits-source]="marks.source"
                    [attr.data-qits-item]="marks.item(row.entry)"
                  >
                    <div class="flex flex-wrap items-center gap-2">
                      <input
                        type="checkbox"
                        class="size-4 shrink-0 accent-success"
                        [checked]="picked().has(row.qualifiedId)"
                        [disabled]="row.moving"
                        [attr.aria-label]="'Select ' + row.qualifiedId"
                        (change)="toggle(row.qualifiedId)"
                      />
                      <app-work-ref [qualifiedId]="row.qualifiedId" />
                      <app-project-tag
                        data-qits-derived="projectSlug qualifiedId"
                        [slug]="projectOf(row.entry)"
                      />
                      @if (row.entry.blocked) {
                        <ui-tag
                          class="shrink-0"
                          data-schedule-status
                          data-qits-derived="status blocked"
                          [label]="statusOf(row.entry)"
                        />
                      }
                    </div>
                    <ng-container
                      *ngTemplateOutlet="itemBody; context: { $implicit: row }"
                    ></ng-container>
                  </li>
                }
              </ul>
              <p uiEmptyText class="m-0 text-sm text-fg-muted" [class.hidden]="toSchedule().length">
                Nothing to schedule.
              </p>
            </section>

            <section class="flex flex-col gap-3" aria-labelledby="schedule-scheduled">
              <h2 id="schedule-scheduled" class="m-0 text-lg font-semibold text-fg">
                Scheduled, not started
              </h2>
              <p class="m-0 text-sm text-fg-soft">
                Ready for dev and not started yet. Unscheduling takes one back to refined.
              </p>
              <ul
                class="m-0 list-none flex-col gap-2 p-0"
                [class]="scheduled().length ? 'flex' : 'hidden'"
                [attr.data-qits-source]="marks.source"
              >
                @for (row of scheduled(); track row.qualifiedId) {
                  <li
                    class="flex min-w-0 flex-col gap-2.5 rounded-md border border-line bg-surface p-3 text-sm"
                    [attr.data-qits-source]="marks.source"
                    [attr.data-qits-item]="marks.item(row.entry)"
                  >
                    <div class="flex flex-wrap items-center gap-2">
                      <app-work-ref [qualifiedId]="row.qualifiedId" />
                      <app-project-tag
                        data-qits-derived="projectSlug qualifiedId"
                        [slug]="projectOf(row.entry)"
                      />
                      @if (row.entry.blocked) {
                        <ui-tag
                          class="shrink-0"
                          data-schedule-status
                          data-qits-derived="status blocked"
                          [label]="statusOf(row.entry)"
                        />
                      }
                      <button
                        type="button"
                        class="ml-auto shrink-0 rounded-md border border-line-strong bg-surface px-3 py-1 text-sm text-fg-soft hover:bg-surface-muted hover:text-fg disabled:cursor-not-allowed disabled:text-fg-faint"
                        [disabled]="row.moving"
                        [attr.aria-label]="'Unschedule ' + row.qualifiedId"
                        (click)="unschedule(row.entry)"
                      >
                        Unschedule
                      </button>
                    </div>
                    <ng-container
                      *ngTemplateOutlet="itemBody; context: { $implicit: row }"
                    ></ng-container>
                  </li>
                }
              </ul>
              <p uiEmptyText class="m-0 text-sm text-fg-muted" [class.hidden]="scheduled().length">
                Nothing scheduled.
              </p>
            </section>

            <section
              class="flex-col gap-3"
              [class]="unheld().length ? 'flex' : 'hidden'"
              aria-labelledby="schedule-unheld"
            >
              <h2 id="schedule-unheld" class="m-0 text-lg font-semibold text-fg">
                Started, nobody assigned
              </h2>
              <p class="m-0 text-sm text-fg-soft">
                Epics and tickets somebody started and nobody holds now. Once assigned, one is in
                progress again.
              </p>
              <ul
                class="m-0 flex list-none flex-col gap-2 p-0"
                [attr.data-qits-source]="marks.source"
              >
                @for (row of unheld(); track row.qualifiedId) {
                  <li
                    class="flex min-w-0 flex-col gap-2.5 rounded-md border border-line bg-surface p-3 text-sm"
                    [attr.data-qits-source]="marks.source"
                    [attr.data-qits-item]="marks.item(row.entry)"
                  >
                    <div class="flex flex-wrap items-center gap-2">
                      <app-work-ref [qualifiedId]="row.qualifiedId" />
                      <app-project-tag
                        data-qits-derived="projectSlug qualifiedId"
                        [slug]="projectOf(row.entry)"
                      />
                      <ui-tag
                        class="shrink-0"
                        data-schedule-status
                        data-qits-derived="status blocked"
                        [label]="statusOf(row.entry)"
                      />
                    </div>
                    <ng-container
                      *ngTemplateOutlet="itemBody; context: { $implicit: row }"
                    ></ng-container>
                  </li>
                }
              </ul>
            </section>
          </div>
        </ui-spinner>
      </app-page-layout>
    </div>

    <ng-template #itemBody let-row>
      <a
        class="max-w-full self-start text-base leading-snug font-semibold text-fg no-underline wrap-anywhere hover:underline"
        data-qits-field="title"
        [qitsExit]="opening.open"
        [exitParams]="{ id: row.qualifiedId }"
        >{{ row.entry.title }}</a
      >
      <div class="flex min-w-0 flex-col gap-1">
        <p class="m-0 text-xs font-semibold tracking-wide text-fg-soft uppercase">
          Acceptance criteria
        </p>
        @switch (row.criteria?.status) {
          @case ('loaded') {
            @if (row.criteria.items.length) {
              <ul
                class="m-0 list-disc pl-5 text-fg"
                [attr.data-qits-source]="marks.criteria"
                [attr.data-qits-item]="marks.item(row.entry)"
                data-qits-field="acceptanceCriteria"
              >
                @for (criterion of row.criteria.items; track $index) {
                  <li><ui-markdown [text]="criterion" [workProject]="projectOf(row.entry)" /></li>
                }
              </ul>
            } @else {
              <p class="m-0 text-fg-soft">
                {{
                  optionalCriteria(row)
                    ? 'None (optional for bug and maintenance tickets).'
                    : 'None yet: scheduling is refused until it has some.'
                }}
              </p>
            }
          }
          @case ('error') {
            <p class="m-0 text-fg-soft">They could not be read.</p>
          }
          @default {
            <p class="m-0 text-fg-muted">Reading…</p>
          }
        }
      </div>
      <p
        role="alert"
        class="m-0 rounded-md bg-danger-soft px-2 py-1 text-danger-strong wrap-anywhere"
        [class.hidden]="!row.refusal"
      >
        {{ row.refusal }}
      </p>
    </ng-template>
  `,
})
export class WorkSchedulePage {
  protected readonly work = inject(SelectedWork);
  private readonly filter = inject(AssigneeFilter);
  private readonly moves = inject(WorkMoves);
  private readonly criteria = inject(WorkCriteriaReads);

  private readonly lists = computed(() => this.filter.graph().scheduling());

  /** The qualified ids the person ticked in "To schedule". */
  protected readonly picked = signal<ReadonlySet<string>>(new Set());

  protected readonly toSchedule = computed(() => this.rows(this.lists().toSchedule));
  protected readonly scheduled = computed(() => this.rows(this.lists().scheduled));
  protected readonly unheld = computed(() => this.rows(this.lists().unheld));

  /** The ticked items that are still to schedule and not moving: what "Schedule" sends. */
  protected readonly chosen = computed(() =>
    this.toSchedule()
      .filter((row) => this.picked().has(row.qualifiedId) && !row.moving)
      .map((row) => row.entry),
  );

  /** An item's own project: the work ids its criteria name link with their briefs (qits-1898). */
  protected readonly projectOf = projectOf;

  /**
   * The data marks (qits-2141), as plain attributes: each row is a work item of the project's work
   * (`work-marks.ts`: `SelectedWork`'s read, which the rule cannot trace), its criteria the same
   * item read by `WORK_CRITERIA`.
   */
  protected readonly marks = { ...WORK_MARKS, criteria: sourceMark(WORK_CRITERIA) };

  protected readonly opening = outcomes('open-scheduled-item', {
    open: exit('work/detail/:id'),
  });

  constructor() {
    // The open project's work is read once a page wants it (`SelectedWork`, qits-2146).
    this.work.want();
    // In the browser only, as the work: the server render holds no token to send.
    if (isPlatformBrowser(inject(PLATFORM_ID))) {
      effect(() => {
        const { toSchedule, scheduled, unheld } = this.lists();
        const refs = [...toSchedule, ...scheduled, ...unheld].flatMap((e) =>
          e.qualifiedId ? [e.qualifiedId] : [],
        );
        untracked(() => {
          for (const ref of refs) this.criteria.read(ref);
        });
      });
    }
  }

  protected toggle(id: string): void {
    this.picked.update((picked) => {
      const next = new Set(picked);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  /** Moves every ticked item to READY_FOR_DEV; a refused one stays ticked, with its reason. */
  protected async schedule(): Promise<void> {
    const entries = this.chosen();
    if (!entries.length) return;
    await this.moves.transitionAll(entries, SCHEDULED);
    const refusals = this.moves.refusals();
    this.picked.update((picked) => new Set([...picked].filter((id) => refusals[id])));
  }

  /** Formats the item's status with `(blocked)` when the backend reports `blocked === true`. */
  protected statusOf(entry: WorkEntry): string {
    return formatWorkStatus(entry.status, entry.blocked);
  }

  /** Moves `entry` back to REFINED. */
  protected unschedule(entry: WorkEntry): void {
    void this.moves.transition(entry, REFINED);
  }

  /** Whether acceptance criteria are optional for `row` (`BUG` and `MAINTENANCE` tickets, qits-6152). */
  protected optionalCriteria(row: ScheduleRow): boolean {
    const type = row.criteria?.ticketType?.toUpperCase();
    return row.entry.archetype === 'TICKET' && (type === 'BUG' || type === 'MAINTENANCE');
  }

  private rows(entries: readonly WorkEntry[]): readonly ScheduleRow[] {
    const moving = this.moves.transitioning();
    const refusals = this.moves.refusals();
    return entries.flatMap((entry) => {
      const { qualifiedId } = entry;
      if (!qualifiedId) return [];
      return [
        {
          entry,
          qualifiedId,
          criteria: this.criteria.of(qualifiedId),
          refusal: refusals[qualifiedId] ?? '',
          moving: moving[qualifiedId] === 'running',
        },
      ];
    });
  }
}
