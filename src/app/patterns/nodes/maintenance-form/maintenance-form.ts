import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { QitsEntity, QitsField, type QitsResourceRef } from '@qits/angular';
import {
  holdsWorkspace,
  type MaintainedAs,
  maintainedLabel,
  type MaintenanceDraft,
  startedMeanwhile,
  windowProblem,
} from '$core/nodes/node-maintenance';
import type { MaintainedContainer } from '$core/nodes/nodes.consumes';
import {
  browserZone,
  scheduleValid,
  shortDay,
  WEEK_DAYS,
  type WeekDay,
} from '$core/system/target-maintenance';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';

const FIELD = 'h-8 rounded-md border border-line-strong bg-surface px-2 text-sm';

/** Numbers the forms, whose hints need ids of their own. */
let forms = 0;

/**
 * The form for a maintenance window of a node (qits-5349): the one by hand (`window`) or another
 * recurring one (`recurring`). It is dumb: `save` sends what was typed and answers why not, or null.
 *
 * What becomes of the containers there is a choice of two, and "Let them run on" is the default. "Stop
 * them" asks first, in words, with every container that would be stopped now (`running`), which the
 * parent reads again for it (`look`): `looking` keeps the button waiting until it has. While a workspace
 * or the desk is among them there is no such choice, only the reason: a stop would end it for good
 * (qits-5833). One that arrives while the question is open takes the question back.
 */
@Component({
  selector: 'app-maintenance-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, QitsEntity, QitsField],
  host: { class: 'block' },
  template: `
    <form
      class="grid max-w-[45rem] gap-3 rounded-md border border-line bg-surface-muted p-3 text-sm text-fg"
      [attr.aria-label]="title()"
      (submit)="$event.preventDefault(); submit()"
    >
      @if (kind() === 'window') {
        <div class="flex flex-wrap gap-3">
          @if (!holds()) {
            <label class="grid gap-1">
              Starts at
              <input
                type="datetime-local"
                name="startsAt"
                class="w-56 max-w-full {{ field }}"
                [value]="draft().startsAt"
                [attr.aria-describedby]="id + '-times'"
                (input)="edit({ startsAt: text($event) })"
              />
            </label>
          }
          <label class="grid gap-1">
            Ends at
            <input
              type="datetime-local"
              name="until"
              class="w-56 max-w-full {{ field }}"
              [value]="draft().until"
              [attr.aria-describedby]="id + '-times'"
              (input)="edit({ until: text($event) })"
            />
          </label>
        </div>
        <p class="m-0 text-xs text-fg-soft" [id]="id + '-times'">
          @if (problem(); as said) {
            <span class="text-danger" role="alert" data-problem>{{ said }}</span>
          } @else {
            Times are in your time zone, {{ zone }}.
            {{ holds() ? '' : 'Without a start it starts now.' }}
            Without an end it lasts until somebody ends it.
          }
        </p>
      } @else {
        <fieldset class="m-0 flex flex-wrap gap-x-3 gap-y-1 border-0 p-0">
          <legend class="mb-1 p-0">Days on which it starts (none: every day)</legend>
          @for (day of weekDays; track day) {
            <label class="flex items-center gap-1">
              <input
                type="checkbox"
                class="size-4 accent-accent"
                [name]="'day-' + day"
                [checked]="draft().days.includes(day)"
                (change)="toggle(day, $event)"
              />
              {{ shortDay(day) }}
            </label>
          }
        </fieldset>
        <div class="flex flex-wrap gap-3">
          <label class="grid gap-1">
            From
            <input
              type="time"
              name="start"
              class="w-28 {{ field }}"
              [value]="draft().start"
              (input)="edit({ start: text($event) })"
            />
          </label>
          <label class="grid gap-1">
            To
            <input
              type="time"
              name="end"
              class="w-28 {{ field }}"
              [value]="draft().end"
              [attr.aria-describedby]="id + '-times'"
              (input)="edit({ end: text($event) })"
            />
          </label>
          <label class="grid min-w-0 gap-1">
            Time zone
            <input
              type="text"
              name="zone"
              class="w-48 max-w-full {{ field }}"
              [value]="draft().zone"
              (input)="edit({ zone: text($event) })"
            />
          </label>
        </div>
        <p class="m-0 text-xs text-fg-soft" [id]="id + '-times'">
          An end before the start is on the next day; the same time is a whole day.
        </p>
      }

      <label class="grid gap-1">
        Reason
        <input
          type="text"
          name="reason"
          maxlength="1024"
          class="w-full {{ field }}"
          [value]="draft().reason"
          (input)="edit({ reason: text($event) })"
        />
      </label>

      <fieldset class="m-0 grid gap-1 border-0 p-0">
        <legend class="mb-1 p-0">Containers that run there when it starts</legend>
        <label class="flex items-start gap-2">
          <input
            type="radio"
            class="mt-0.5 size-4 shrink-0 accent-accent"
            [name]="id + '-containers'"
            value="keep"
            [checked]="containers() === 'keep'"
            (change)="choose('keep')"
          />
          Let them run on
        </label>
        @if (workspaces()) {
          <p class="m-0 text-xs text-fg-soft" data-no-stop>
            Stopping them is not offered: workspaces or the desk run on this node, and a stop would
            end them for good.
          </p>
        } @else {
          <label class="flex items-start gap-2">
            <input
              type="radio"
              class="mt-0.5 size-4 shrink-0 accent-accent"
              [name]="id + '-containers'"
              value="stop"
              [checked]="containers() === 'stop'"
              (change)="choose('stop')"
            />
            Stop them, and start them again when it ends
          </label>
        }
      </fieldset>

      @if (asking()) {
        <div
          class="rounded-md border border-danger-line bg-danger-soft px-4 py-3"
          role="alertdialog"
          aria-label="Stop the containers of {{ node() }}"
          [attr.aria-describedby]="id + '-asked'"
        >
          <div [id]="id + '-asked'">
            @if (looking()) {
              <p class="mt-0 mb-3">Looking what runs there now…</p>
            } @else if (running().length) {
              <p class="mt-0 mb-1 font-semibold">
                {{ later() ? 'These run there now, and would be stopped' : 'This stops' }}:
              </p>
              <ul class="mt-0 mb-3 list-disc pl-5" data-running>
                @for (container of running(); track container.id) {
                  <li
                    class="wrap-anywhere"
                    [qitsEntity]="container"
                    entityKey="id"
                    [entitySource]="read()"
                    [fieldOf]="container"
                    [qitsField]="{ derived: ['consumer', 'reference', 'memoryMb'] }"
                  >
                    {{ label(container) }}
                  </li>
                }
              </ul>
            } @else {
              <p class="mt-0 mb-3" data-nothing-runs>No container runs there now.</p>
            }
            @if (later()) {
              <p class="mt-0 mb-3" data-later>
                It stops whatever runs there when it starts. A workspace or the desk that is there
                by then ends for good.
              </p>
            }
          </div>
          <div class="flex flex-wrap gap-2">
            <ui-action-button [action]="confirm()" />
            <ui-action-button [action]="back()" />
          </div>
        </div>
      } @else {
        <div class="flex flex-wrap gap-2">
          <ui-action-button [action]="sending()" />
          <ui-action-button [action]="cancel()" />
        </div>
      }
      @if (refusal(); as text) {
        <p class="m-0 text-danger" role="alert" data-refusal>{{ text }}</p>
      }
    </form>
  `,
})
export class MaintenanceForm {
  /** The node's name. */
  readonly node = input.required<string>();
  readonly kind = input.required<'window' | 'recurring'>();
  /** What the form starts with. */
  readonly initial = input.required<MaintenanceDraft>();
  /** The window by hand holds already: its start stays. */
  readonly holds = input(false);
  /** The containers that run on the node, and whether they are being read just now. */
  readonly running = input.required<readonly MaintainedContainer[]>();
  readonly looking = input(false);
  /** The read they are from, for their marks. */
  readonly read = input.required<Pick<QitsResourceRef<unknown>, 'operation'>>();
  /** Sends what was typed; answers why it was refused, or null. */
  readonly save = input.required<(draft: MaintenanceDraft) => Promise<string | null>>();

  /** The form is done with. */
  readonly closed = output();
  /** The question is about to show: read again what runs on the node. */
  readonly look = output();

  protected readonly id = `maintenance-form-${++forms}`;
  protected readonly field = FIELD;
  protected readonly zone = browserZone();
  protected readonly weekDays = WEEK_DAYS;
  protected readonly shortDay = shortDay;
  protected readonly label = maintainedLabel;

  protected readonly draft = linkedSignal(() => this.initial());
  /** The same without a start that has come while the form was open. */
  private readonly effective = computed(() =>
    startedMeanwhile(this.draft(), this.initial(), this.holds()),
  );
  private readonly asked = signal(false);
  protected readonly pending = signal(false);
  protected readonly refusal = signal<string | null>(null);

  protected readonly workspaces = computed(() => holdsWorkspace(this.running()));
  /** What is sent: with a workspace there never a stop, whatever was chosen before. */
  protected readonly containers = computed((): MaintainedAs =>
    this.workspaces() ? 'keep' : this.draft().containers,
  );
  protected readonly asking = computed(() => this.asked() && this.containers() === 'stop');
  protected readonly problem = computed(() =>
    this.kind() === 'window' ? windowProblem(this.effective()) : null,
  );
  /** It starts later, so what runs there then may differ. */
  protected readonly later = computed(
    () => this.kind() === 'recurring' || !!this.effective().startsAt,
  );

  protected readonly title = computed(() =>
    this.kind() === 'window'
      ? `Maintenance window of ${this.node()}`
      : `Recurring maintenance window of ${this.node()}`,
  );
  private readonly verb = computed(() => {
    if (this.kind() === 'recurring') return 'Add window';
    if (this.holds()) return 'Save window';
    return this.effective().startsAt ? 'Set window' : 'Start maintenance';
  });
  private readonly ready = computed(() =>
    this.kind() === 'window' ? !this.problem() : scheduleValid(this.draft()),
  );

  protected readonly sending = computed((): Action => ({
    label: this.verb(),
    variant: 'success',
    disabled: this.pending() || !this.ready(),
    callback: () => this.submit(),
  }));
  protected readonly cancel = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: this.pending(),
    callback: () => this.closed.emit(),
  }));
  protected readonly confirm = computed((): Action => ({
    label: `${this.verb()} and stop containers`,
    variant: 'danger',
    disabled: this.pending() || this.looking() || !this.ready(),
    callback: () => void this.send(),
  }));
  protected readonly back = computed((): Action => ({
    label: 'Back',
    variant: 'muted',
    disabled: this.pending(),
    callback: () => this.asked.set(false),
  }));

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected edit(change: Partial<MaintenanceDraft>): void {
    this.draft.update((draft) => ({ ...draft, ...change }));
  }

  protected choose(containers: MaintainedAs): void {
    this.edit({ containers });
    this.asked.set(false);
  }

  protected toggle(day: WeekDay, event: Event): void {
    const others = this.draft().days.filter((each) => each !== day);
    this.edit({ days: (event.target as HTMLInputElement).checked ? [...others, day] : others });
  }

  /** Enter in a field too: a stop is asked first, and Enter never confirms it. */
  protected submit(): void {
    if (this.pending() || !this.ready() || this.asking()) return;
    this.refusal.set(null);
    if (this.containers() === 'stop') {
      this.asked.set(true);
      this.look.emit();
    } else {
      void this.send();
    }
  }

  private async send(): Promise<void> {
    if (this.pending()) return;
    this.pending.set(true);
    const refusal = await this.save()({
      ...startedMeanwhile(this.draft(), this.initial(), this.holds()),
      containers: this.containers(),
    });
    this.pending.set(false);
    this.asked.set(false);
    this.refusal.set(refusal);
    if (refusal === null) this.closed.emit();
  }
}
