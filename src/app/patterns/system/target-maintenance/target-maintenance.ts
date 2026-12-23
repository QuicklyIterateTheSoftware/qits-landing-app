import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import {
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsField,
  qitsMutation,
  qitsResource,
  stay,
} from '@qits/angular';
import { loadState } from '$core/resources/load-state';
import {
  browserZone,
  EMPTY_MAINTENANCE,
  emptySchedule,
  holdsAdHocWindow,
  maintenanceBody,
  maintenanceDetail,
  maintenanceLine,
  scheduleBody,
  scheduleDays,
  scheduleNext,
  scheduleValid,
  scheduleWindow,
  shortDay,
  untilValid,
  upcomingWindowLine,
  WEEK_DAYS,
  type MaintenanceDraft,
  type ScheduleDraft,
  type WeekDay,
} from '$core/system/target-maintenance';
import type { MaintenanceSchedule } from '$core/system/target-maintenance.consumes';
import {
  TARGET_MAINTENANCE_CLEAR,
  TARGET_MAINTENANCE_SCHEDULE_ADD,
  TARGET_MAINTENANCE_SCHEDULE_REMOVE,
  TARGET_MAINTENANCE_SCHEDULES,
  TARGET_MAINTENANCE_SET,
} from '$core/system/target-maintenance.operations';
import { explainTargetRefusal, targetRefusalOf } from '$core/system/target-refusals';
import type { TargetRow } from '$core/system/targets.consumes';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';

/**
 * A target's maintenance windows (qits-3705), the Maintenance section of its card on the Targets
 * page (`section[app-target-maintenance]`), the row as its input so what it shows carries the
 * card's data marks.
 *
 * - While a window holds the target (the card's header shows an In maintenance chip): the headline (`In maintenance until
 *   18:00Z (kernel upgrade)`, or `until cleared`), and which kind of window it is (ad hoc or
 *   scheduled), who started it and when, and whether running leases drain or were ended
 *   (`maintenanceLine`, `maintenanceDetail`).
 * - An ad hoc window set to start later: when, until when, why and who set it
 *   (`upcomingWindowLine`). Otherwise "Not in maintenance."
 * - **Start maintenance…** (no ad hoc window held) opens a form: Until (optional, the browser's
 *   time; empty is until cleared), Reason, and **End running leases** (unticked, they drain and
 *   nothing new starts). Start sends `TARGET_MAINTENANCE_SET` (`start-target-maintenance`).
 * - **End maintenance** (an ad hoc window held, running or to come) sends
 *   `TARGET_MAINTENANCE_CLEAR` (`end-target-maintenance`); a scheduled window ends with its
 *   schedule.
 * - **Schedules**: a disclosure reading `TARGET_MAINTENANCE_SCHEDULES` on opening
 *   (`show-target-maintenance-schedules`): days, start–end and zone, next start, reason and who
 *   added it, each with **Remove** (`remove-target-maintenance-schedule`); **Add schedule…**
 *   opens a form (days, none for every day; start and end, HH:mm; zone, the browser's to begin
 *   with; reason) sent by `TARGET_MAINTENANCE_SCHEDULE_ADD` (`add-target-maintenance-schedule`).
 *
 * Nothing is hidden by role, as for the card's other writes: a viewer who may not write is refused
 * (403) and the section says so. After each write the card asks the page to read the targets again
 * (`changed`), and a schedule change reads the open list again too. A window starting or ending by
 * itself publishes `TargetMaintenanceStarted` / `TargetMaintenanceEnded`, which the page follows.
 */
@Component({
  selector: 'section[app-target-maintenance]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, EmptyText, QitsEntity, QitsEntityList, QitsField, Spinner],
  host: { class: 'block', 'data-maintenance': '' },
  template: `
    @let row = target();
    <div class="flex flex-col gap-2" [qitsEntity]="row" entityKey="id">
      <div class="flex flex-wrap items-center gap-2">
        <h3 class="m-0 text-sm font-semibold text-fg">Maintenance</h3>
        @if (!starting()) {
          @if (holdsWindow()) {
            <ui-action-button [action]="endAction()" />
          } @else {
            <ui-action-button [action]="openStart()" />
          }
        }
      </div>
      @if (line(); as said) {
        <p
          class="m-0 text-sm text-fg"
          [fieldOf]="row"
          [qitsField]="marks.line"
          data-maintenance-line
        >
          {{ said }}
        </p>
        @if (detail(); as said) {
          <p class="m-0 text-xs text-fg-soft" [fieldOf]="row" [qitsField]="marks.detail">
            {{ said }}
          </p>
        }
      } @else if (upcoming(); as said) {
        <p
          class="m-0 text-sm text-fg"
          [fieldOf]="row"
          [qitsField]="marks.upcoming"
          data-maintenance-upcoming
        >
          {{ said }}
        </p>
      } @else {
        <p class="m-0 text-sm text-fg-soft" [fieldOf]="row" [qitsField]="marks.active">
          Not in maintenance.
        </p>
      }

      @if (starting(); as draft) {
        <form
          class="flex max-w-xl flex-col gap-2 rounded-md border border-line bg-surface-muted p-3"
          [attr.aria-label]="'Start maintenance on ' + row.name"
          (submit)="$event.preventDefault(); start()"
        >
          <label class="flex flex-col gap-1 text-sm text-fg">
            Until (optional)
            <input
              class="h-8 w-60 rounded-md border border-line-strong bg-surface px-2 text-sm"
              type="datetime-local"
              name="until"
              [value]="draft.until"
              [attr.aria-invalid]="untilInvalid() ? 'true' : null"
              [attr.aria-describedby]="untilHintId()"
              (input)="editStart({ until: text($event) })"
            />
          </label>
          <span class="text-xs text-fg-soft" [id]="untilHintId()">
            @if (untilInvalid()) {
              <span class="text-danger">The end lies in the past.</span>
            } @else {
              Your browser’s local time. Empty: until it is ended here.
            }
          </span>
          <label class="flex flex-col gap-1 text-sm text-fg">
            Reason
            <input
              class="h-8 rounded-md border border-line-strong bg-surface px-2 text-sm"
              type="text"
              name="reason"
              maxlength="1024"
              [value]="draft.reason"
              (input)="editStart({ reason: text($event) })"
            />
          </label>
          <label class="flex items-center gap-2 text-sm text-fg">
            <input
              class="size-4 accent-accent"
              type="checkbox"
              name="endLeases"
              [checked]="draft.endLeases"
              [attr.aria-describedby]="leasesHintId()"
              (change)="editStart({ endLeases: ticked($event) })"
            />
            End running leases
          </label>
          <span class="text-xs text-fg-soft" [id]="leasesHintId()">
            Unticked, running leases finish first; either way no new lease starts here.
          </span>
          <div class="flex flex-wrap gap-2">
            <ui-action-button [action]="startAction()" />
            <ui-action-button [action]="cancelStart()" />
          </div>
        </form>
      }

      <div>
        <button
          type="button"
          class="inline-flex h-7 items-center rounded-md border border-line bg-surface px-2 text-xs font-semibold text-fg-soft hover:bg-surface-muted aria-expanded:border-accent-line aria-expanded:bg-accent-soft aria-expanded:text-accent"
          [attr.aria-expanded]="schedulesOpen()"
          (click)="schedulesOpen.set(!schedulesOpen())"
        >
          Schedules
        </button>
      </div>
      @if (schedulesOpen()) {
        <ui-spinner [state]="schedulesState()" class="min-h-8" data-maintenance-schedules>
          @if (schedules.status() === 'error') {
            <p class="m-0 text-sm text-danger" role="alert">
              This target’s maintenance schedules could not be read.
            </p>
          } @else if (scheduleRows().length === 0) {
            <p uiEmptyText class="m-0 text-sm text-fg-soft" role="status">
              No recurring maintenance windows.
            </p>
          } @else {
            <table
              class="w-full border-collapse text-left text-sm"
              [attr.aria-label]="row.name + ' maintenance schedules'"
            >
              <thead>
                <tr class="border-b border-line text-xs text-fg-muted">
                  <th class="py-1 pr-3 font-semibold">Days</th>
                  <th class="py-1 pr-3 font-semibold">Window</th>
                  <th class="py-1 pr-3 font-semibold">Next start</th>
                  <th class="py-1 pr-3 font-semibold">Reason</th>
                  <th class="py-1 font-semibold"><span class="sr-only">Remove</span></th>
                </tr>
              </thead>
              <tbody [qitsEntityList]="schedules">
                @for (schedule of scheduleRows(); track schedule.id) {
                  <tr
                    class="border-b border-line-subtle align-top"
                    [qitsEntity]="schedule"
                    entityKey="id"
                  >
                    <td class="py-1 pr-3" [fieldOf]="schedule" [qitsField]="marks.days">
                      {{ days(schedule) }}
                    </td>
                    <td
                      class="py-1 pr-3 font-mono text-xs"
                      [fieldOf]="schedule"
                      [qitsField]="marks.window"
                    >
                      {{ window(schedule) }}
                    </td>
                    <td class="py-1 pr-3 text-xs" [fieldOf]="schedule" [qitsField]="marks.next">
                      {{ next(schedule) }}
                    </td>
                    <td class="py-1 pr-3" [fieldOf]="schedule" [qitsField]="marks.reason">
                      {{ schedule.reason || '—' }}
                      @if (schedule.createdBy) {
                        <span class="block text-xs text-fg-soft"
                          >added by {{ schedule.createdBy }}</span
                        >
                      }
                    </td>
                    <td class="py-1">
                      <ui-action-button
                        [action]="removeAction(schedule)"
                        [fieldOf]="schedule"
                        [qitsField]="marks.remove"
                      />
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          }
        </ui-spinner>
        @if (adding(); as draft) {
          <form
            class="flex max-w-xl flex-col gap-2 rounded-md border border-line bg-surface-muted p-3"
            [attr.aria-label]="'Add a maintenance schedule to ' + row.name"
            (submit)="$event.preventDefault(); add()"
          >
            <fieldset class="m-0 flex flex-wrap gap-3 border-0 p-0">
              <legend class="mb-1 text-sm text-fg">Days (none: every day)</legend>
              @for (day of weekDays; track day) {
                <label class="flex items-center gap-1 text-xs text-fg">
                  <input
                    class="size-4 accent-accent"
                    type="checkbox"
                    [name]="'day-' + day"
                    [checked]="draft.days.includes(day)"
                    (change)="toggleDay(day, ticked($event))"
                  />
                  {{ shortDay(day) }}
                </label>
              }
            </fieldset>
            <div class="flex flex-wrap gap-3">
              <label class="flex flex-col gap-1 text-sm text-fg">
                Start
                <input
                  class="h-8 w-28 rounded-md border border-line-strong bg-surface px-2 text-sm"
                  type="time"
                  name="start"
                  [value]="draft.start"
                  (input)="editSchedule({ start: text($event) })"
                />
              </label>
              <label class="flex flex-col gap-1 text-sm text-fg">
                End
                <input
                  class="h-8 w-28 rounded-md border border-line-strong bg-surface px-2 text-sm"
                  type="time"
                  name="end"
                  [value]="draft.end"
                  (input)="editSchedule({ end: text($event) })"
                />
              </label>
              <label class="flex flex-col gap-1 text-sm text-fg">
                Time zone
                <input
                  class="h-8 w-48 rounded-md border border-line-strong bg-surface px-2 text-sm"
                  type="text"
                  name="zone"
                  [value]="draft.zone"
                  (input)="editSchedule({ zone: text($event) })"
                />
              </label>
            </div>
            <span class="text-xs text-fg-soft">
              An end at or before the start runs into the next day; equal to it is a whole day.
              Scheduled windows let running leases finish.
            </span>
            <label class="flex flex-col gap-1 text-sm text-fg">
              Reason
              <input
                class="h-8 rounded-md border border-line-strong bg-surface px-2 text-sm"
                type="text"
                name="scheduleReason"
                maxlength="1024"
                [value]="draft.reason"
                (input)="editSchedule({ reason: text($event) })"
              />
            </label>
            <div class="flex flex-wrap gap-2">
              <ui-action-button [action]="addAction()" />
              <ui-action-button [action]="cancelAdd()" />
            </div>
          </form>
        } @else {
          <div>
            <ui-action-button [action]="openAdd()" />
          </div>
        }
      }

      @if (note(); as said) {
        <p class="m-0 text-sm text-fg-soft" role="status">{{ said }}</p>
      }
      @if (refusal(); as said) {
        <p class="m-0 text-sm text-danger" role="alert">{{ said }}</p>
      }
    </div>
  `,
})
export class TargetMaintenance {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** The target, as `TARGET_ROWS` answered it. */
  readonly target = input.required<TargetRow>();

  /** A write landed: the page reads the targets again. */
  readonly changed = output<void>();

  protected readonly startingOutcome = outcomes('start-target-maintenance', { sent: stay() });
  protected readonly ending = outcomes('end-target-maintenance', { sent: stay() });
  protected readonly addingOutcome = outcomes('add-target-maintenance-schedule', { sent: stay() });
  protected readonly removing = outcomes('remove-target-maintenance-schedule', { sent: stay() });

  private readonly setRun = qitsMutation(TARGET_MAINTENANCE_SET, { offline: 'online-only' });
  private readonly clearRun = qitsMutation(TARGET_MAINTENANCE_CLEAR, { offline: 'online-only' });
  private readonly addRun = qitsMutation(TARGET_MAINTENANCE_SCHEDULE_ADD, {
    offline: 'online-only',
  });
  private readonly removeRun = qitsMutation(TARGET_MAINTENANCE_SCHEDULE_REMOVE, {
    offline: 'online-only',
  });

  protected readonly marks = MARKS;
  protected readonly weekDays = WEEK_DAYS;
  protected readonly shortDay = shortDay;
  protected readonly days = (schedule: MaintenanceSchedule) => scheduleDays(schedule.days);
  protected readonly window = scheduleWindow;
  protected readonly next = scheduleNext;

  /** The Start maintenance form's draft while it is open. */
  protected readonly starting = signal<MaintenanceDraft | null>(null);
  /** The Add schedule form's draft while it is open. */
  protected readonly adding = signal<ScheduleDraft | null>(null);
  /** The Schedules are open: they are read. */
  protected readonly schedulesOpen = signal(false);
  /** A write is on its way. */
  protected readonly busy = signal(false);
  /** What the last write came to. */
  protected readonly note = signal<string | null>(null);
  /** Why the last write was refused, in the page's words. */
  protected readonly refusal = signal<string | null>(null);

  private readonly id = computed(() => this.target().id ?? '');
  protected readonly untilHintId = computed(() => `target-maintenance-until-${this.id()}`);
  protected readonly leasesHintId = computed(() => `target-maintenance-leases-${this.id()}`);

  /** The target's recurring windows, read when Schedules open; again after a change of its own. */
  protected readonly schedules = qitsResource(TARGET_MAINTENANCE_SCHEDULES, () =>
    this.browser && this.schedulesOpen() && this.id() ? { path: { id: this.id() } } : undefined,
  );

  protected readonly scheduleRows = computed(
    (): readonly MaintenanceSchedule[] =>
      (this.schedules.hasValue() ? this.schedules.value() : []) ?? [],
  );
  protected readonly schedulesState = computed(() => loadState(this.schedules));

  protected readonly line = computed(() => maintenanceLine(this.target()));
  protected readonly detail = computed(() => maintenanceDetail(this.target()));
  protected readonly upcoming = computed(() => upcomingWindowLine(this.target()));
  /** An ad hoc window is held, running or to come: End maintenance clears it. */
  protected readonly holdsWindow = computed(() => holdsAdHocWindow(this.target()));

  /** The typed end lies in the past: said under it, and Start sends nothing. */
  protected readonly untilInvalid = computed(() => {
    const draft = this.starting();
    return !!draft && !untilValid(draft);
  });

  protected readonly openStart = computed((): Action => ({
    label: 'Start maintenance…',
    variant: 'muted',
    disabled: this.busy(),
    callback: () => {
      this.starting.set(EMPTY_MAINTENANCE);
      this.note.set(null);
      this.refusal.set(null);
    },
  }));

  protected readonly startAction = computed((): Action => ({
    label: this.busy() ? 'Starting…' : 'Start maintenance',
    variant: 'danger',
    disabled: this.busy() || this.untilInvalid(),
    outcomes: [this.startingOutcome.sent],
    callback: () => void this.start(),
  }));

  protected readonly cancelStart = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: this.busy(),
    callback: () => this.starting.set(null),
  }));

  protected readonly endAction = computed((): Action => ({
    label: this.busy() ? 'Ending…' : 'End maintenance',
    variant: 'success',
    disabled: this.busy(),
    outcomes: [this.ending.sent],
    callback: () => void this.end(),
  }));

  protected readonly openAdd = computed((): Action => ({
    label: 'Add schedule…',
    variant: 'muted',
    disabled: this.busy(),
    callback: () => {
      this.adding.set(emptySchedule(browserZone()));
      this.note.set(null);
      this.refusal.set(null);
    },
  }));

  protected readonly addAction = computed((): Action => {
    const draft = this.adding();
    return {
      label: this.busy() ? 'Adding…' : 'Add schedule',
      variant: 'success',
      disabled: this.busy() || !draft || !scheduleValid(draft),
      outcomes: [this.addingOutcome.sent],
      callback: () => void this.add(),
    };
  });

  protected readonly cancelAdd = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: this.busy(),
    callback: () => this.adding.set(null),
  }));

  /** Remove for one schedule row. */
  protected removeAction(schedule: MaintenanceSchedule): Action {
    return {
      label: 'Remove',
      variant: 'danger',
      disabled: this.busy(),
      outcomes: [this.removing.sent],
      callback: () => void this.remove(schedule.id ?? ''),
    };
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected ticked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected editStart(change: Partial<MaintenanceDraft>): void {
    this.starting.update((draft) => (draft ? { ...draft, ...change } : draft));
  }

  protected editSchedule(change: Partial<ScheduleDraft>): void {
    this.adding.update((draft) => (draft ? { ...draft, ...change } : draft));
  }

  protected toggleDay(day: WeekDay, on: boolean): void {
    this.adding.update((draft) =>
      draft
        ? {
            ...draft,
            days: on
              ? [...draft.days.filter((d) => d !== day), day]
              : draft.days.filter((d) => d !== day),
          }
        : draft,
    );
  }

  protected async start(): Promise<void> {
    const draft = this.starting();
    if (!draft || this.untilInvalid()) return;
    await this.write(this.startingOutcome.sent, 'start the maintenance', async () => {
      await this.setRun.run({ path: { id: this.id() }, body: maintenanceBody(draft) });
      this.starting.set(null);
      return draft.endLeases
        ? 'In maintenance: running leases were ended, and no new lease starts here.'
        : 'In maintenance: running leases finish, and no new lease starts here.';
    });
  }

  private end(): Promise<void> {
    return this.write(this.ending.sent, 'end the maintenance', async () => {
      await this.clearRun.run({ path: { id: this.id() } });
      return 'Maintenance ended.';
    });
  }

  protected async add(): Promise<void> {
    const draft = this.adding();
    if (!draft || !scheduleValid(draft)) return;
    await this.write(this.addingOutcome.sent, 'add the schedule', async () => {
      await this.addRun.run({ path: { id: this.id() }, body: scheduleBody(draft) });
      this.adding.set(null);
      this.schedules.reload();
      return 'Schedule added.';
    });
  }

  private remove(scheduleId: string): Promise<void> {
    return this.write(this.removing.sent, 'remove the schedule', async () => {
      await this.removeRun.run({ path: { id: this.id(), scheduleId } });
      this.schedules.reload();
      return 'Schedule removed.';
    });
  }

  /** Runs one write: its note, or its refusal said here; then the targets are read again. */
  private async write(
    outcome: { reach(): void },
    doing: string,
    run: () => Promise<string>,
  ): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.note.set(null);
    this.refusal.set(null);
    try {
      this.note.set(await run());
      this.changed.emit();
    } catch (error) {
      this.refusal.set(explainTargetRefusal(targetRefusalOf(error), doing));
    } finally {
      this.busy.set(false);
      outcome.reach();
    }
  }
}

/** The data marks of what the section derives (each a class constant, as the rule reads). */
const MARKS = {
  active: { derived: ['maintenance.active'] },
  line: { derived: ['maintenance.active', 'maintenance.until', 'maintenance.reason'] },
  detail: {
    derived: [
      'maintenance.kind',
      'maintenance.startedBy',
      'maintenance.startedAt',
      'maintenance.leases',
    ],
  },
  upcoming: { derived: ['maintenanceWindow'] },
  days: { derived: ['days'] },
  window: { derived: ['start', 'end', 'zone'] },
  next: { derived: ['nextStartsAt'] },
  reason: { derived: ['reason', 'createdBy'] },
  remove: { derived: ['id'] },
} as const;
