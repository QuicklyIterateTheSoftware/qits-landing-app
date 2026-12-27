import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { QitsEntity, QitsField, qitsMutation } from '@qits/angular';
import { utcMinute } from '$core/projects/release-requests';
import {
  batchesInWords,
  NEW_WORKER_AT_RANGE,
  PER_WORKER_RANGE,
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
  readonly perWorker?: string;
  readonly newWorkerAt?: string;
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
 * trial or on, how many tickets a worker gets, at how many tickets left the next worker comes, and how
 * many workers share one workspace. A sentence says both numbers of the tickets in one, as typed. Save sends only what was changed here (`WORK_QUEUE_SET`), so a change that somebody else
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

      <div class="flex flex-col gap-3">
        <div>
          <label class="block text-sm font-semibold" for="queue-per-worker"
            >Tickets per worker</label
          >
          <p id="queue-per-worker-hint" class="mt-0 mb-1 text-xs text-fg-soft">
            {{ perWorkerRange.min }} to {{ perWorkerRange.max }}.
          </p>
          <input
            id="queue-per-worker"
            type="number"
            inputmode="numeric"
            [class]="field"
            [min]="perWorkerRange.min"
            [max]="perWorkerRange.max"
            [value]="perWorkerText()"
            [disabled]="locked()"
            [attr.aria-invalid]="perWorker() === undefined"
            aria-describedby="queue-per-worker-hint queue-batches"
            [fieldOf]="queue()"
            [qitsField]="{ derived: ['settings.perWorker'] }"
            (input)="change({ perWorker: text($event) })"
          />
        </div>
        <div>
          <label class="block text-sm font-semibold" for="queue-new-worker-at"
            >Next worker when this many are left</label
          >
          <p id="queue-new-worker-at-hint" class="mt-0 mb-1 text-xs text-fg-soft">
            {{ newWorkerAtRange.min }} to {{ newWorkerAtRange.max }}, and lower than the tickets per
            worker.
          </p>
          <input
            id="queue-new-worker-at"
            type="number"
            inputmode="numeric"
            [class]="field"
            [min]="newWorkerAtRange.min"
            [max]="newWorkerAtRange.max"
            [value]="newWorkerAtText()"
            [disabled]="locked()"
            [attr.aria-invalid]="newWorkerAt() === undefined || tooMany()"
            aria-describedby="queue-new-worker-at-hint queue-batches"
            [fieldOf]="queue()"
            [qitsField]="{ derived: ['settings.newWorkerAt'] }"
            (input)="change({ newWorkerAt: text($event) })"
          />
        </div>
        <p
          id="queue-batches"
          class="m-0 min-h-10 text-sm text-fg"
          [fieldOf]="queue()"
          [qitsField]="{ derived: ['settings.perWorker', 'settings.newWorkerAt'] }"
          data-batches
        >
          {{ batches() }}
        </p>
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
            [qitsField]="{
              derived: [
                'settings.perWorker',
                'settings.newWorkerAt',
                'settings.workersPerWorkspace',
              ],
            }"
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
              [qitsField]="{
                derived: [
                  'mode',
                  'settings.perWorker',
                  'settings.newWorkerAt',
                  'settings.workersPerWorkspace',
                ],
              }"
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
  protected readonly perWorkerRange = PER_WORKER_RANGE;
  protected readonly newWorkerAtRange = NEW_WORKER_AT_RANGE;
  protected readonly perWorkspaceRange = PER_WORKSPACE_RANGE;
  protected readonly field = FIELD;

  private readonly draft = signal<Draft>({});
  private readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly refusal = signal<WorkersRefusal | null>(null);

  protected readonly locked = computed(() => this.readOnly() || this.busy());

  protected readonly mode = computed(() => this.draft().mode ?? this.queue().mode);
  protected readonly perWorkerText = computed(
    () => this.draft().perWorker ?? String(this.queue().settings.perWorker),
  );
  protected readonly newWorkerAtText = computed(
    () => this.draft().newWorkerAt ?? String(this.queue().settings.newWorkerAt),
  );
  protected readonly perWorkspaceText = computed(
    () => this.draft().workersPerWorkspace ?? String(this.queue().settings.workersPerWorkspace),
  );
  protected readonly perWorker = computed(() => numberIn(this.perWorkerText(), PER_WORKER_RANGE));
  protected readonly newWorkerAt = computed(() =>
    numberIn(this.newWorkerAtText(), NEW_WORKER_AT_RANGE),
  );

  /** The next worker would come before the last one has got through any ticket. */
  protected readonly tooMany = computed(() => {
    const [perWorker, newWorkerAt] = [this.perWorker(), this.newWorkerAt()];
    return perWorker !== undefined && newWorkerAt !== undefined && newWorkerAt >= perWorker;
  });

  /** What both numbers do, as typed; empty while they are none. */
  protected readonly batches = computed(() => {
    const [perWorker, newWorkerAt] = [this.perWorker(), this.newWorkerAt()];
    return perWorker === undefined || newWorkerAt === undefined || this.tooMany()
      ? ''
      : batchesInWords(perWorker, newWorkerAt);
  });

  protected readonly perWorkspace = computed(() =>
    numberIn(this.perWorkspaceText(), PER_WORKSPACE_RANGE),
  );

  /** Only what differs from what is set; undefined for nothing. */
  private readonly body = computed(() => {
    const { mode, settings } = this.queue();
    const draft = this.draft();
    const perWorker = draft.perWorker === undefined ? undefined : this.perWorker();
    const newWorkerAt = draft.newWorkerAt === undefined ? undefined : this.newWorkerAt();
    const workersPerWorkspace =
      draft.workersPerWorkspace === undefined ? undefined : this.perWorkspace();
    const body = {
      ...(draft.mode !== undefined && draft.mode !== mode ? { mode: draft.mode } : {}),
      ...(perWorker !== undefined && perWorker !== settings.perWorker ? { perWorker } : {}),
      ...(newWorkerAt !== undefined && newWorkerAt !== settings.newWorkerAt ? { newWorkerAt } : {}),
      ...(workersPerWorkspace !== undefined && workersPerWorkspace !== settings.workersPerWorkspace
        ? { workersPerWorkspace }
        : {}),
    };
    return Object.keys(body).length ? body : undefined;
  });

  protected readonly invalid = computed(() => {
    const draft = this.draft();
    const wrong = [
      ...(draft.perWorker !== undefined && this.perWorker() === undefined
        ? [
            `Tickets per worker: a whole number from ${PER_WORKER_RANGE.min} to ${PER_WORKER_RANGE.max}.`,
          ]
        : []),
      ...(draft.newWorkerAt !== undefined && this.newWorkerAt() === undefined
        ? [
            `Next worker when this many are left: a whole number from ${NEW_WORKER_AT_RANGE.min} to ${NEW_WORKER_AT_RANGE.max}.`,
          ]
        : []),
      ...((draft.perWorker !== undefined || draft.newWorkerAt !== undefined) && this.tooMany()
        ? ['The next worker must come at fewer tickets than one worker gets.']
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
