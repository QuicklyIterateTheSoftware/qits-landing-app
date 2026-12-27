import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { QitsEntity, QitsField, qitsMutation } from '@qits/angular';
import { utcMinute } from '$core/projects/release-requests';
import {
  OPEN_RANGE,
  PER_WORKSPACE_RANGE,
  QUEUE_MODES,
  workersRefusal,
  type QueueMode,
  type WorkersRefusal,
} from '$core/work/workers';
import type { WorkQueueView } from '$core/work/workers.consumes';
import { WORK_QUEUE_SET } from '$core/work/workers.operations';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';

/** What a person has changed and not saved: only this is sent. */
interface Draft {
  readonly mode?: QueueMode;
  /** The numbers as they are typed. */
  readonly open?: string;
  readonly workersPerWorkspace?: string;
}

const FIELD =
  'h-9 w-20 rounded-md border border-line-strong bg-surface px-2 text-sm text-fg disabled:opacity-60 aria-invalid:border-danger';

/** A whole number in `range`, else undefined. */
function numberIn(text: string, { min, max }: { readonly min: number; readonly max: number }) {
  const value = /^\d+$/.test(text.trim()) ? Number(text) : NaN;
  return value >= min && value <= max ? value : undefined;
}

/**
 * The settings of the queue that gives work to the workers (qits-5552), once for the platform: off,
 * trial or on, how many tickets are in work at the same time, and how many workers share one
 * workspace. Save sends only what was changed here (`WORK_QUEUE_SET`), so a change that somebody else
 * made meanwhile to another setting stays. What is typed stays when the queue is read again.
 *
 * With `readOnly` (the service refused a change for the caller's role) the values show and nothing
 * can be changed. A 403 to Save emits `forbidden`, and the page says it.
 */
@Component({
  selector: 'app-queue-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, QitsEntity, QitsField],
  host: { class: 'block' },
  template: `
    <form
      class="grid gap-x-10 gap-y-5 md:grid-cols-2"
      aria-label="Settings of the queue"
      [qitsEntity]="queue()"
      entityKey="mode"
      (submit)="$event.preventDefault(); save()"
    >
      <fieldset class="m-0 border-0 p-0 md:row-span-2" [disabled]="locked()">
        <legend class="p-0 text-sm font-semibold">The queue</legend>
        <div
          class="mt-1 flex flex-col gap-1"
          [fieldOf]="queue()"
          [qitsField]="{ derived: ['mode'] }"
        >
          @for (choice of modes; track choice.mode) {
            <label class="flex cursor-pointer items-baseline gap-2 py-0.5 text-sm">
              <input
                type="radio"
                name="queue-mode"
                class="m-0 translate-y-0.5"
                [value]="choice.mode"
                [checked]="mode() === choice.mode"
                (change)="change({ mode: choice.mode })"
              />
              <span
                ><span class="font-medium">{{ choice.label }}</span
                ><span class="text-fg-soft"> – {{ choice.means }}</span></span
              >
            </label>
          }
        </div>
      </fieldset>

      <div>
        <label class="block text-sm font-semibold" for="queue-open"
          >Tickets in work at the same time</label
        >
        <p id="queue-open-hint" class="mt-0 mb-1 text-xs text-fg-soft">
          {{ openRange.min }} to {{ openRange.max }}. A lower number takes no ticket from anybody:
          the queue waits until fewer are open.
        </p>
        <input
          id="queue-open"
          type="number"
          inputmode="numeric"
          [class]="field"
          [min]="openRange.min"
          [max]="openRange.max"
          [value]="openText()"
          [disabled]="locked()"
          [attr.aria-invalid]="open() === undefined"
          aria-describedby="queue-open-hint"
          [fieldOf]="queue()"
          [qitsField]="{ derived: ['settings.open'] }"
          (input)="change({ open: text($event) })"
        />
      </div>

      <div>
        <label class="block text-sm font-semibold" for="queue-per-workspace"
          >Workers per workspace</label
        >
        <p id="queue-per-workspace-hint" class="mt-0 mb-1 text-xs text-fg-soft">
          {{ perWorkspaceRange.min }} to {{ perWorkspaceRange.max }}. They share the workspace’s
          memory, so two big builds at the same time can interrupt both.
        </p>
        <input
          id="queue-per-workspace"
          type="number"
          inputmode="numeric"
          [class]="field"
          [min]="perWorkspaceRange.min"
          [max]="perWorkspaceRange.max"
          [value]="perWorkspaceText()"
          [disabled]="locked()"
          [attr.aria-invalid]="perWorkspace() === undefined"
          aria-describedby="queue-per-workspace-hint"
          [fieldOf]="queue()"
          [qitsField]="{ derived: ['settings.workersPerWorkspace'] }"
          (input)="change({ workersPerWorkspace: text($event) })"
        />
      </div>

      <div class="flex flex-col gap-2 md:col-span-2">
        @if (invalid()) {
          <p
            class="m-0 text-sm text-danger"
            role="alert"
            [fieldOf]="queue()"
            [qitsField]="{ derived: ['settings.open', 'settings.workersPerWorkspace'] }"
          >
            {{ invalid() }}
          </p>
        }
        @if (refusal(); as refused) {
          <p class="m-0 text-sm text-danger wrap-anywhere" role="alert">
            {{ refused.text }} {{ refused.detail }}
          </p>
        }
        @if (saved()) {
          <p class="m-0 text-sm text-success" role="status">
            Saved. It counts within half a minute.
          </p>
        }
        @if (!readOnly()) {
          <div class="flex flex-wrap gap-2">
            <ui-action-button
              [action]="saving()"
              [fieldOf]="queue()"
              [qitsField]="{ derived: ['mode', 'settings.open', 'settings.workersPerWorkspace'] }"
            />
            @if (changed()) {
              <ui-action-button [action]="undo" />
            }
          </div>
        }
        <p
          class="m-0 text-xs text-fg-muted wrap-anywhere"
          [fieldOf]="queue()"
          [qitsField]="{ derived: ['settings.changedBy', 'settings.changedAt'] }"
          data-changed
        >
          {{ lastChange() }}
        </p>
      </div>
    </form>
  `,
})
export class QueueSettings {
  /** The queue as it was last read. */
  readonly queue = input.required<WorkQueueView>();

  /** The caller may not change it. */
  readonly readOnly = input(false);

  /** Saved: the queue as the service answered it. */
  readonly changedTo = output<WorkQueueView>();

  /** The service refused it for the caller's role. */
  readonly forbidden = output<void>();

  private readonly setting = qitsMutation(WORK_QUEUE_SET, { offline: 'online-only' });

  protected readonly modes = QUEUE_MODES;
  protected readonly openRange = OPEN_RANGE;
  protected readonly perWorkspaceRange = PER_WORKSPACE_RANGE;
  protected readonly field = FIELD;

  private readonly draft = signal<Draft>({});
  private readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly refusal = signal<WorkersRefusal | null>(null);

  protected readonly locked = computed(() => this.readOnly() || this.busy());

  protected readonly mode = computed(() => this.draft().mode ?? this.queue().mode);
  protected readonly openText = computed(
    () => this.draft().open ?? String(this.queue().settings.open),
  );
  protected readonly perWorkspaceText = computed(
    () => this.draft().workersPerWorkspace ?? String(this.queue().settings.workersPerWorkspace),
  );
  protected readonly open = computed(() => numberIn(this.openText(), OPEN_RANGE));
  protected readonly perWorkspace = computed(() =>
    numberIn(this.perWorkspaceText(), PER_WORKSPACE_RANGE),
  );

  /** Only what differs from what is set; undefined for nothing. */
  private readonly body = computed(() => {
    const { mode, settings } = this.queue();
    const draft = this.draft();
    const open = draft.open === undefined ? undefined : this.open();
    const workersPerWorkspace =
      draft.workersPerWorkspace === undefined ? undefined : this.perWorkspace();
    const body = {
      ...(draft.mode !== undefined && draft.mode !== mode ? { mode: draft.mode } : {}),
      ...(open !== undefined && open !== settings.open ? { open } : {}),
      ...(workersPerWorkspace !== undefined && workersPerWorkspace !== settings.workersPerWorkspace
        ? { workersPerWorkspace }
        : {}),
    };
    return Object.keys(body).length ? body : undefined;
  });

  protected readonly invalid = computed(() => {
    const draft = this.draft();
    const wrong = [
      ...(draft.open !== undefined && this.open() === undefined
        ? [`Tickets in work: a whole number from ${OPEN_RANGE.min} to ${OPEN_RANGE.max}.`]
        : []),
      ...(draft.workersPerWorkspace !== undefined && this.perWorkspace() === undefined
        ? [
            `Workers per workspace: a whole number from ${PER_WORKSPACE_RANGE.min} to ${PER_WORKSPACE_RANGE.max}.`,
          ]
        : []),
    ];
    return wrong.join(' ');
  });

  protected readonly changed = computed(() => !!this.body() || !!this.invalid());

  protected readonly lastChange = computed(() => {
    const changedAt = this.queue().settings.changedAt;
    const changedBy = this.queue().settings.changedBy;
    return changedAt
      ? `Last changed by ${changedBy ?? 'somebody'}, ${utcMinute(changedAt)}.`
      : 'Nobody has changed anything yet: these are the defaults.';
  });

  protected readonly saving = computed((): Action => ({
    label: this.busy() ? 'Saving…' : 'Save',
    variant: 'success',
    disabled: this.busy() || !this.body() || !!this.invalid(),
    callback: () => void this.save(),
  }));

  protected readonly undo: Action = {
    label: 'Undo',
    variant: 'muted',
    callback: () => this.reset(),
  };

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected change(change: Draft): void {
    this.saved.set(false);
    this.refusal.set(null);
    this.draft.update((draft) => ({ ...draft, ...change }));
  }

  private reset(): void {
    this.draft.set({});
    this.refusal.set(null);
  }

  protected async save(): Promise<void> {
    const body = this.body();
    if (!body || this.invalid() || this.locked()) return;
    this.busy.set(true);
    this.refusal.set(null);
    this.saved.set(false);
    try {
      const queue = await this.setting.run({ body });
      this.draft.set({});
      this.saved.set(true);
      if (queue) this.changedTo.emit(queue);
    } catch (failure) {
      const refusal = workersRefusal('settings', failure);
      if (refusal.forbidden) {
        this.draft.set({});
        this.forbidden.emit();
      } else this.refusal.set(refusal);
    } finally {
      this.busy.set(false);
    }
  }
}
