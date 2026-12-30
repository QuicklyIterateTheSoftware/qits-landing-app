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
import { QitsEntity, QitsEntityList, QitsField, qitsMutation, qitsResource } from '@qits/angular';
import {
  draftOf,
  emptyDraft,
  localMinute,
  maintainedLabel,
  type MaintenanceDraft,
  recurringBody,
  windowBody,
  windowEnd,
} from '$core/nodes/node-maintenance';
import { followChanged, readSettled } from '$core/events/live-changes';
import { followNodes, nodesRefresh } from '$core/nodes/nodes-live';
import { nodesRefusal, READ_FORBIDDEN, readForbidden } from '$core/nodes/nodes-refusals';
import type { MaintenanceScheduleEntry } from '$core/nodes/nodes.consumes';
import {
  MAINTENANCE_OCCURRENCE_END,
  MAINTENANCE_SCHEDULE_ADD,
  MAINTENANCE_SCHEDULE_REMOVE,
  NODE_MAINTENANCE,
  NODE_MAINTENANCE_END,
  NODE_MAINTENANCE_PUT,
} from '$core/nodes/nodes.operations';
import { loadState } from '$core/resources/load-state';
import { browserZone, scheduleDays, scheduleWindow } from '$core/system/target-maintenance';
import { MaintenanceForm } from '$patterns/nodes/maintenance-form/maintenance-form';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';

/** Why a write was refused for its role, for a person who does not know the roles by name. */
const NOT_ALLOWED =
  'Only an administrator may change the maintenance of a node. Ask one to do it for you.';

/**
 * Which occurrence of a recurring window is meant: the one that the page showed, never one that has
 * started since. A nodes-control from before that has no `startedAt`, and ends the one that holds.
 */
const occurrenceOf = ({ startedAt }: { startedAt?: string | null }) =>
  startedAt ? { query: { startedAt } } : {};

/** The derived marks of the section's values. */
const marks = {
  held: {
    derived: [
      'maintenance.since',
      'maintenance.until',
      'maintenance.reason',
      'maintenance.containers',
    ],
  },
  next: { derived: ['maintenance', 'nextStartsAt'] },
  window: { derived: ['window.startsAt', 'window.until', 'window.reason', 'window.containers'] },
  label: { derived: ['consumer', 'reference', 'memoryMb'] },
  stopped: { derived: ['stopped'] },
  days: { derived: ['days'] },
  times: { derived: ['start', 'end', 'zone'] },
  starts: { derived: ['nextStartsAt', 'holds', 'endedAt'] },
  containers: { derived: ['containers'] },
  reason: { derived: ['reason'] },
  remove: { derived: ['id'] },
  endOnce: { derived: ['holds'] },
  byHand: { derived: ['window'] },
} as const;

/**
 * The maintenance windows of a node (qits-5349, nodes-control's contract §14.13): whether one holds and
 * until when, the one by hand with Change and End, the recurring ones with Remove and, while one
 * holds, End for this time (qits-5915), and what a window has stopped. The forms are `app-maintenance-form`'s, which asks before a window that stops containers.
 *
 * Writes need an administrator's role; a refusal says so. After each one the page
 * reads the node again too (`changed`), whose `maintenance` it shows.
 *
 * Staleness (qits-1270): nodes-control's live stream (`followNodes`) tells of a window that is set,
 * ended, added or removed, and of one that starts or ends by the clock; without it `NODES_EVENTS` do.
 */
@Component({
  selector: 'app-node-maintenance',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    EmptyText,
    LoadFailure,
    MaintenanceForm,
    QitsEntity,
    QitsEntityList,
    QitsField,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <section aria-labelledby="maintenance-heading">
      <h2 id="maintenance-heading" class="m-0 mb-1 text-base font-semibold">Maintenance</h2>
      <p class="mt-0 mb-2 max-w-[60rem] text-sm text-fg-soft">
        During a maintenance no new workspace, build or other job starts on this node. The services
        deployed on it go on running, whatever you choose for its containers.
      </p>
      @if (forbidden()) {
        <p
          class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
          role="alert"
        >
          {{ readForbiddenText }}
        </p>
      } @else {
        <ui-load-failure
          message="The maintenance windows could not be read."
          [class.hidden]="state() !== 'error'"
          (retry)="reload()"
        />
        <ui-spinner [state]="state()" class="min-h-12" [class.hidden]="state() === 'error'">
          @if (answer(); as shown) {
            <div
              class="grid grid-cols-[minmax(0,1fr)] gap-3 text-sm"
              [qitsEntity]="shown.node"
              entityKey="target"
              [entitySource]="read"
            >
              @if (shown.maintenance; as held) {
                <div
                  class="rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-warning-strong"
                  [fieldOf]="shown"
                  [qitsField]="marks.held"
                  data-held
                >
                  <p class="m-0 font-semibold wrap-anywhere">
                    In maintenance since {{ minute(held.since) }}, {{ end(held.until)
                    }}{{ held.reason ? ': ' + held.reason : '' }}
                  </p>
                  <p class="m-0">
                    {{
                      held.containers === 'stop'
                        ? 'Its containers were stopped, and start again when it ends.'
                        : 'Its containers run on.'
                    }}
                  </p>
                </div>
              } @else {
                <p class="m-0" [fieldOf]="shown" [qitsField]="marks.next" data-not-held>
                  Not in maintenance.
                  @if (shown.nextStartsAt) {
                    The next one starts at {{ minute(shown.nextStartsAt) }}.
                  }
                </p>
              }

              @if (shown.stopped.length) {
                <div>
                  <h3
                    class="m-0 mb-1 text-sm font-semibold"
                    [fieldOf]="shown"
                    [qitsField]="marks.stopped"
                  >
                    Stopped until it ends
                  </h3>
                  <ul
                    class="m-0 list-disc pl-5"
                    [qitsEntityList]="read"
                    listPath="stopped"
                    data-stopped
                  >
                    @for (container of shown.stopped; track container.id) {
                      <li
                        class="wrap-anywhere"
                        [qitsEntity]="container"
                        entityKey="id"
                        [fieldOf]="container"
                        [qitsField]="marks.label"
                      >
                        {{ label(container) }}
                      </li>
                    }
                  </ul>
                </div>
              }

              @if (shown.window; as window) {
                @if (!window.holds) {
                  <p
                    class="m-0 wrap-anywhere"
                    [fieldOf]="shown"
                    [qitsField]="marks.window"
                    data-upcoming
                  >
                    Set for {{ minute(window.startsAt) }}, {{ end(window.until)
                    }}{{ window.reason ? ': ' + window.reason : '' }}. Its containers
                    {{ window.containers === 'stop' ? 'are stopped then.' : 'run on.' }}
                  </p>
                }
              }
              @if (form() === 'window') {
                <app-maintenance-form
                  kind="window"
                  [node]="node()"
                  [initial]="initial()"
                  [holds]="shown.window?.holds === true"
                  [running]="shown.running"
                  [looking]="read.isLoading()"
                  [read]="read"
                  [save]="set"
                  (look)="reload()"
                  (closed)="form.set(null)"
                />
              } @else {
                <div class="flex flex-wrap gap-2">
                  <ui-action-button
                    [action]="openWindow()"
                    [fieldOf]="shown"
                    [qitsField]="marks.byHand"
                  />
                  @if (shown.window) {
                    <ui-action-button
                      [action]="ending()"
                      [fieldOf]="shown"
                      [qitsField]="marks.byHand"
                    />
                  }
                </div>
              }

              <div>
                <h3 id="recurring-heading" class="mt-1 mb-1 text-sm font-semibold">
                  Recurring windows
                </h3>
                @if (shown.schedules.length) {
                  <div class="relative overflow-x-auto">
                    <table
                      class="w-full border-collapse text-left tabular-nums"
                      aria-labelledby="recurring-heading"
                    >
                      <thead>
                        <tr class="border-b border-line text-xs text-fg-muted">
                          <th scope="col" class="py-1.5 pr-3 font-semibold">Days</th>
                          <th scope="col" class="py-1.5 pr-3 font-semibold">Time</th>
                          <th scope="col" class="py-1.5 pr-3 font-semibold">Next start</th>
                          <th scope="col" class="py-1.5 pr-3 font-semibold">Containers</th>
                          <th scope="col" class="py-1.5 pr-3 font-semibold">Reason</th>
                          <th scope="col" class="sticky right-0 bg-surface py-1.5">
                            <span class="sr-only">End or remove</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody [qitsEntityList]="read" listPath="schedules">
                        @for (row of shown.schedules; track row.id) {
                          <tr
                            class="border-b border-line-subtle align-baseline"
                            [qitsEntity]="row"
                            entityKey="id"
                            [attr.data-recurring]="row.id"
                          >
                            <td class="py-1.5 pr-3" [fieldOf]="row" [qitsField]="marks.days">
                              {{ days(row.days) }}
                            </td>
                            <td
                              class="py-1.5 pr-3 whitespace-nowrap"
                              [fieldOf]="row"
                              [qitsField]="marks.times"
                            >
                              {{ times(row) }}
                            </td>
                            <td
                              class="py-1.5 pr-3 whitespace-nowrap"
                              [fieldOf]="row"
                              [qitsField]="marks.starts"
                            >
                              {{ start(row) }}
                            </td>
                            <td
                              class="py-1.5 pr-3 whitespace-nowrap"
                              [fieldOf]="row"
                              [qitsField]="marks.containers"
                            >
                              {{ row.containers === 'stop' ? 'are stopped' : 'run on' }}
                            </td>
                            <td
                              class="min-w-40 py-1.5 pr-3 wrap-anywhere"
                              [fieldOf]="row"
                              [qitsField]="marks.reason"
                            >
                              {{ row.reason || '–' }}
                            </td>
                            <td class="sticky right-0 bg-surface py-1.5 pl-2 text-right">
                              <div
                                class="flex flex-col items-end gap-1 whitespace-nowrap md:flex-row md:justify-end"
                              >
                                @if (canEndOnce(row)) {
                                  <ui-action-button
                                    [action]="endingOnce(row)"
                                    [fieldOf]="row"
                                    [qitsField]="marks.endOnce"
                                  />
                                }
                                <ui-action-button
                                  [action]="removing(row)"
                                  [fieldOf]="row"
                                  [qitsField]="marks.remove"
                                />
                              </div>
                            </td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                } @else {
                  <p uiEmptyText class="m-0 text-fg-muted">None.</p>
                }
                @if (form() === 'recurring') {
                  <app-maintenance-form
                    class="mt-3"
                    kind="recurring"
                    [node]="node()"
                    [initial]="initial()"
                    [running]="shown.running"
                    [looking]="read.isLoading()"
                    [read]="read"
                    [save]="add"
                    (look)="reload()"
                    (closed)="form.set(null)"
                  />
                } @else {
                  <div class="mt-2"><ui-action-button [action]="openRecurring()" /></div>
                }
              </div>
              @if (refusal(); as text) {
                <p class="m-0 text-danger" role="alert" data-maintenance-refusal>{{ text }}</p>
              }
            </div>
          }
        </ui-spinner>
      }
    </section>
  `,
})
export class NodeMaintenance {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly live = followNodes();

  /** The node's name, as its target is called. */
  readonly node = input.required<string>();
  /** A window was changed here: the node has to be read again. */
  readonly changed = output();

  protected readonly read = qitsResource(
    readSettled(NODE_MAINTENANCE, this.live),
    () => (this.browser && this.node() ? { path: { node: this.node() } } : undefined),
    { refreshOn: nodesRefresh(this.live) },
  );
  protected readonly answer = computed(() =>
    this.read.hasValue() ? this.read.value() : undefined,
  );
  protected readonly state = computed(() => loadState(this.read));
  protected readonly forbidden = computed(() => readForbidden(this.read));

  private readonly putting = qitsMutation(NODE_MAINTENANCE_PUT);
  private readonly clearing = qitsMutation(NODE_MAINTENANCE_END);
  private readonly adding = qitsMutation(MAINTENANCE_SCHEDULE_ADD);
  private readonly endingOccurrence = qitsMutation(MAINTENANCE_OCCURRENCE_END);
  private readonly taking = qitsMutation(MAINTENANCE_SCHEDULE_REMOVE);

  /** Which form is open, and what it started with. */
  protected readonly form = signal<'window' | 'recurring' | null>(null);
  protected readonly initial = signal<MaintenanceDraft>(emptyDraft('UTC'));
  protected readonly pending = signal(false);
  /** Why End or Remove was refused; a form says its own refusal. */
  protected readonly refusal = signal<string | null>(null);

  protected readonly marks = marks;
  protected readonly readForbiddenText = READ_FORBIDDEN;
  protected readonly minute = localMinute;
  protected readonly end = windowEnd;
  protected readonly label = maintainedLabel;
  protected readonly days = scheduleDays;
  protected readonly times = scheduleWindow;

  protected readonly openWindow = computed((): Action => {
    const window = this.answer()?.window;
    return {
      label: window ? 'Change…' : 'Start or plan maintenance…',
      variant: 'muted',
      disabled: this.pending(),
      callback: () => {
        const zone = browserZone();
        this.open('window', window ? draftOf(window, zone) : emptyDraft(zone));
      },
    };
  });
  protected readonly openRecurring = computed((): Action => ({
    label: 'Add a recurring window…',
    variant: 'muted',
    disabled: this.pending(),
    callback: () => this.open('recurring', emptyDraft(browserZone())),
  }));
  protected readonly ending = computed((): Action => ({
    label: this.answer()?.window?.holds ? 'End maintenance' : 'Cancel it',
    variant: 'success',
    disabled: this.pending(),
    callback: () => void this.press(() => this.clearing.run({ path: { node: this.node() } })),
  }));

  /** When a recurring window starts next, or that it holds or was ended for this time. */
  constructor() {
    followChanged(this.live, this.read);
  }

  protected start(row: MaintenanceScheduleEntry): string {
    if (row.holds) return 'holds now';
    const next = localMinute(row.nextStartsAt);
    return row.endedAt ? `ended for this time, next on ${next}` : next;
  }

  /** A nodes-control from before qits-5915 has no `endedAt`, and no call that ends one for this time. */
  protected canEndOnce(row: { holds: boolean; endedAt?: string | null }): boolean {
    return row.holds && row.endedAt !== undefined;
  }

  protected endingOnce(row: MaintenanceScheduleEntry): Action {
    return {
      label: 'End for this time',
      variant: 'success',
      disabled: this.pending(),
      callback: () =>
        void this.press(() =>
          this.endingOccurrence.run({
            path: { node: this.node(), schedule: row.id },
            ...occurrenceOf(row),
          }),
        ),
    };
  }

  protected removing(row: MaintenanceScheduleEntry): Action {
    return {
      label: 'Remove',
      variant: 'danger',
      disabled: this.pending(),
      callback: () =>
        void this.press(() => this.taking.run({ path: { node: this.node(), schedule: row.id } })),
    };
  }

  protected readonly set = (draft: MaintenanceDraft): Promise<string | null> =>
    this.write(() => this.putting.run({ path: { node: this.node() }, body: windowBody(draft) }));

  protected readonly add = (draft: MaintenanceDraft): Promise<string | null> =>
    this.write(() => this.adding.run({ path: { node: this.node() }, body: recurringBody(draft) }));

  /** Reads the windows and the containers again. */
  reload(): void {
    this.read.reload();
  }

  private open(form: 'window' | 'recurring', draft: MaintenanceDraft): void {
    this.refusal.set(null);
    this.initial.set(draft);
    this.form.set(form);
  }

  /** What a button of the section does; its refusal is the section's. */
  private async press(run: () => Promise<unknown>): Promise<void> {
    if (this.pending()) return;
    this.pending.set(true);
    this.refusal.set(await this.write(run));
    this.pending.set(false);
  }

  /** Runs one write and reads again; answers why it was refused, or null. */
  private async write(run: () => Promise<unknown>): Promise<string | null> {
    try {
      await run();
    } catch (error) {
      return nodesRefusal(error, NOT_ALLOWED);
    } finally {
      this.reload();
    }
    this.changed.emit();
    return null;
  }
}
