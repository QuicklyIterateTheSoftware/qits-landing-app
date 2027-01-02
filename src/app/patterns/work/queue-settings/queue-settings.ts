import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { QitsEntity, QitsField, qitsMutation } from '@qits/angular';
import { harnessName } from '$core/agent-configuration/harness-names';
import { utcMinute } from '$core/projects/release-requests';
import {
  batchesInWords,
  MAX_WORKER_WORKSPACES_RANGE,
  NEW_WORKER_AT_RANGE,
  PER_WORKER_RANGE,
  PER_WORKSPACE_RANGE,
  QUEUE_MODES,
  TARGET_PER_WORKER_RANGE,
  turnsInWords,
  WORKER_HARNESSES,
  workersRefusal,
  type Harness,
  type QueueMode,
  type WorkersRefusal,
  readableName,
} from '$core/work/workers';
import type { WorkQueueView } from '$core/work/workers.consumes';
import { WORK_QUEUE_SET } from '$core/work/workers.operations';
import { AgentName } from '$patterns/agents/agent-name/agent-name';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';

type Setting =
  | 'mode'
  | 'perWorker'
  | 'targetPerWorker'
  | 'newWorkerAt'
  | 'workersPerWorkspace'
  | 'maxWorkerWorkspaces'
  | 'harnesses';

/** What a person has changed and not saved: only this is sent. */
interface Typed {
  /** The mode, the number as it is typed, or the harnesses in their order, with commas. */
  readonly text: string;
  /** What was set when they changed it. */
  readonly was: string;
  /** Who set something else since then; null when that is not known. */
  readonly changedBy?: string | null;
}

type Draft = Readonly<Partial<Record<Setting, Typed>>>;

/** What Save sends. */
interface Change {
  readonly mode?: QueueMode;
  readonly perWorker?: number;
  readonly targetPerWorker?: number;
  readonly newWorkerAt?: number;
  readonly workersPerWorkspace?: number;
  readonly maxWorkerWorkspaces?: number;
  readonly harnesses?: Harness[];
}

/** What is set, as text. */
const SET: Readonly<Record<Setting, (queue: WorkQueueView) => string>> = {
  mode: (queue) => queue.mode,
  perWorker: (queue) => String(queue.settings.perWorker),
  targetPerWorker: (queue) => String(queue.settings.targetPerWorker ?? queue.settings.perWorker),
  newWorkerAt: (queue) => String(queue.settings.newWorkerAt),
  workersPerWorkspace: (queue) => String(queue.settings.workersPerWorkspace),
  maxWorkerWorkspaces: (queue) => String(queue.settings.maxWorkerWorkspaces),
  // A service from before qits-5618 names none.
  harnesses: (queue) =>
    ((queue.settings.harnesses as readonly Harness[] | undefined) ?? []).join(','),
};
const SETTINGS = Object.keys(SET) as readonly Setting[];

/** Two texts of one setting are the same value: `07` is `7`. */
const same = (a: string, b: string) =>
  a === b || (/^\d+$/.test(a.trim()) && Number(a) === Number(b));

/** The first word of a sentence; a login name stays as it is written. */
const capital = (who: string) =>
  /^(an agent|somebody)$/.test(who) ? who[0].toUpperCase() + who.slice(1) : who;

const wordOf = (setting: Setting, text: string) =>
  setting === 'harnesses'
    ? text.split(',').map(harnessName).join(', then ')
    : (QUEUE_MODES.find((each) => each.mode === text)?.label ?? text);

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
 * many workers share one workspace, and which harnesses new workers get (qits-5618), in the order they
 * were chosen; one stays chosen, and the choice is hidden where the service has none. A sentence says both numbers of the tickets in one, as typed. Save sends only what was changed here (`WORK_QUEUE_SET`), so a change that somebody else
 * made meanwhile to another setting stays. What is typed stays when the queue is read again; once it is
 * what is set anyway, it is no change any more. Where somebody else changed the same setting meanwhile, the
 * page says so beside it, before Save overwrites that.
 *
 * With `readOnly` (the service refused a change for the caller's role) the values show and nothing
 * can be changed. A 403 to Save emits `forbidden`, and the page says it.
 */
@Component({
  selector: 'app-queue-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, AgentName, QitsEntity, QitsField],
  host: { class: 'block' },
  template: `
    <form
      class="grid gap-x-10 gap-y-5 md:grid-cols-2"
      aria-label="Settings of the queue"
      [qitsEntity]="queue()"
      entityKey="mode"
      (submit)="$event.preventDefault(); save()"
    >
      <div class="flex flex-col gap-5 md:row-span-2">
        <fieldset class="m-0 border-0 p-0" [disabled]="locked()">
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
                  (change)="change('mode', choice.mode)"
                />
                <span
                  ><span class="font-medium">{{ choice.label }}</span
                  ><span class="text-fg-soft"> – {{ choice.means }}</span></span
                >
              </label>
            }
          </div>
          @if (meanwhile().mode; as said) {
            <p
              class="mt-1 mb-0 text-sm text-warning-strong wrap-anywhere"
              role="status"
              [fieldOf]="queue()"
              [qitsField]="setNow"
              data-meanwhile="mode"
            >
              {{ said }}
            </p>
          }
        </fieldset>
        @if (harnesses().length) {
          <fieldset class="m-0 border-0 p-0" [disabled]="locked()" data-harnesses>
            <legend class="p-0 text-sm font-semibold">Harnesses for new workers</legend>
            <p class="mt-0 mb-1 text-xs text-fg-soft">
              One or more. Several take turns in the order you choose them. Workers that run keep
              theirs.
            </p>
            <div
              class="flex flex-col gap-1"
              [fieldOf]="queue()"
              [qitsField]="{ derived: ['settings.harnesses'] }"
            >
              @for (harness of offered(); track harness) {
                <label class="flex cursor-pointer items-baseline gap-2 py-0.5 text-sm">
                  <input
                    type="checkbox"
                    class="m-0 translate-y-0.5"
                    [value]="harness"
                    [checked]="harnesses().includes(harness)"
                    [disabled]="harnesses().length === 1 && harnesses()[0] === harness"
                    (change)="toggle(harness)"
                  />
                  <span
                    ><span class="font-medium">{{ harnessName(harness) }}</span>
                    @if (signedOut().has(harness)) {
                      <span class="text-warning-strong">
                        – not signed in, so its turn is passed over</span
                      >
                    }
                  </span>
                </label>
              }
            </div>
            <p
              class="mt-1 mb-0 text-sm text-fg"
              [fieldOf]="queue()"
              [qitsField]="{ derived: ['settings.harnesses'] }"
              data-turns
            >
              {{ turns() }}
            </p>
            @if (meanwhile().harnesses; as said) {
              <p
                class="mt-1 mb-0 text-sm text-warning-strong wrap-anywhere"
                role="status"
                [fieldOf]="queue()"
                [qitsField]="setNow"
                data-meanwhile="harnesses"
              >
                {{ said }}
              </p>
            }
          </fieldset>
        }
      </div>

      <div class="flex flex-col gap-3">
        <div class="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <div>
            <label class="block text-sm font-semibold" for="queue-per-worker"
              >Tickets per worker</label
            >
            <p id="queue-per-worker-hint" class="mt-0 mb-1 text-xs text-fg-soft">
              {{ perWorkerRange.min }} to {{ perWorkerRange.max }} at once.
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
              (input)="change('perWorker', text($event))"
            />
            @if (meanwhile().perWorker; as said) {
              <p
                class="mt-1 mb-0 text-sm text-warning-strong wrap-anywhere"
                role="status"
                [fieldOf]="queue()"
                [qitsField]="setNow"
                data-meanwhile="perWorker"
              >
                {{ said }}
              </p>
            }
          </div>
          <div>
            <label class="block text-sm font-semibold" for="queue-target-per-worker"
              >Target tickets per worker</label
            >
            <p id="queue-target-per-worker-hint" class="mt-0 mb-1 text-xs text-fg-soft">
              {{ targetPerWorkerRange.min }} to {{ targetPerWorkerRange.max }} in total.
            </p>
            <input
              id="queue-target-per-worker"
              type="number"
              inputmode="numeric"
              [class]="field"
              [min]="targetPerWorkerRange.min"
              [max]="targetPerWorkerRange.max"
              [value]="targetPerWorkerText()"
              [disabled]="locked()"
              [attr.aria-invalid]="targetPerWorker() === undefined || targetTooLow()"
              aria-describedby="queue-target-per-worker-hint queue-batches"
              [fieldOf]="queue()"
              [qitsField]="{ derived: ['settings.targetPerWorker'] }"
              (input)="change('targetPerWorker', text($event))"
            />
            @if (meanwhile().targetPerWorker; as said) {
              <p
                class="mt-1 mb-0 text-sm text-warning-strong wrap-anywhere"
                role="status"
                [fieldOf]="queue()"
                [qitsField]="setNow"
                data-meanwhile="targetPerWorker"
              >
                {{ said }}
              </p>
            }
          </div>
        </div>
        <div>
          <label class="block text-sm font-semibold" for="queue-new-worker-at"
            >Start the next worker when this many tickets are in work</label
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
            (input)="change('newWorkerAt', text($event))"
          />
          @if (meanwhile().newWorkerAt; as said) {
            <p
              class="mt-1 mb-0 text-sm text-warning-strong wrap-anywhere"
              role="status"
              [fieldOf]="queue()"
              [qitsField]="setNow"
              data-meanwhile="newWorkerAt"
            >
              {{ said }}
            </p>
          }
        </div>
        <p
          id="queue-batches"
          class="m-0 min-h-10 text-sm text-fg"
          [fieldOf]="queue()"
          [qitsField]="{
            derived: ['settings.perWorker', 'settings.targetPerWorker', 'settings.newWorkerAt'],
          }"
          data-batches
        >
          {{ batches() }}
        </p>
      </div>

      <div class="flex flex-col gap-3">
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
            (input)="change('workersPerWorkspace', text($event))"
          />
          @if (meanwhile().workersPerWorkspace; as said) {
            <p
              class="mt-1 mb-0 text-sm text-warning-strong wrap-anywhere"
              role="status"
              [fieldOf]="queue()"
              [qitsField]="setNow"
              data-meanwhile="workersPerWorkspace"
            >
              {{ said }}
            </p>
          }
        </div>
        <div>
          <label class="block text-sm font-semibold" for="queue-max-worker-workspaces"
            >Max parallel worker workspaces</label
          >
          <p id="queue-max-worker-workspaces-hint" class="mt-0 mb-1 text-xs text-fg-soft">
            {{ maxWorkerWorkspacesRange.min }} to {{ maxWorkerWorkspacesRange.max }}. Limits how
            many worker workspaces may run in parallel.
          </p>
          <input
            id="queue-max-worker-workspaces"
            type="number"
            inputmode="numeric"
            [class]="field"
            [min]="maxWorkerWorkspacesRange.min"
            [max]="maxWorkerWorkspacesRange.max"
            [value]="maxWorkerWorkspacesText()"
            [disabled]="locked()"
            [attr.aria-invalid]="maxWorkerWorkspaces() === undefined"
            aria-describedby="queue-max-worker-workspaces-hint"
            [fieldOf]="queue()"
            [qitsField]="{ derived: ['settings.maxWorkerWorkspaces'] }"
            (input)="change('maxWorkerWorkspaces', text($event))"
          />
          @if (meanwhile().maxWorkerWorkspaces; as said) {
            <p
              class="mt-1 mb-0 text-sm text-warning-strong wrap-anywhere"
              role="status"
              [fieldOf]="queue()"
              [qitsField]="setNow"
              data-meanwhile="maxWorkerWorkspaces"
            >
              {{ said }}
            </p>
          }
        </div>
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
                'settings.targetPerWorker',
                'settings.newWorkerAt',
                'settings.workersPerWorkspace',
                'settings.maxWorkerWorkspaces',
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
                  'settings.targetPerWorker',
                  'settings.newWorkerAt',
                  'settings.workersPerWorkspace',
                  'settings.maxWorkerWorkspaces',
                  'settings.harnesses',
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
          @if (lastChange(); as change) {
            Last changed by
            <app-agent-name
              [name]="change.name"
              [agentId]="null"
              [resolveByName]="change.resolve"
            />, {{ change.at }}.
          } @else {
            Nobody has changed anything yet: these are the defaults.
          }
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

  /** The harnesses that nobody is signed in to. */
  readonly signedOut = input<ReadonlySet<string>>(new Set());

  /** Saved: the queue as the service answered it. */
  readonly changedTo = output<WorkQueueView>();

  /** The service refused it for the caller's role. */
  readonly forbidden = output<void>();

  private readonly setting = qitsMutation(WORK_QUEUE_SET, { offline: 'online-only' });

  /** What the line about somebody else's change reads. */
  protected readonly setNow = {
    derived: [
      'mode',
      'settings.perWorker',
      'settings.targetPerWorker',
      'settings.newWorkerAt',
      'settings.workersPerWorkspace',
      'settings.maxWorkerWorkspaces',
      'settings.harnesses',
      'settings.changedBy',
    ],
  } as const;

  protected readonly modes = QUEUE_MODES;
  protected readonly perWorkerRange = PER_WORKER_RANGE;
  protected readonly targetPerWorkerRange = TARGET_PER_WORKER_RANGE;
  protected readonly newWorkerAtRange = NEW_WORKER_AT_RANGE;
  protected readonly perWorkspaceRange = PER_WORKSPACE_RANGE;
  protected readonly maxWorkerWorkspacesRange = MAX_WORKER_WORKSPACES_RANGE;
  protected readonly field = FIELD;

  private readonly draft = signal<Draft>({});
  /** The queue that the draft was last held against. */
  private held: WorkQueueView | undefined;
  private readonly busy = signal(false);
  /** When the last Save here was, as the service said; undefined for none. */
  private readonly savedAt = signal<string | null | undefined>(undefined);
  /** Until somebody else changes something. */
  protected readonly saved = computed(
    () => this.savedAt() !== undefined && this.queue().settings.changedAt === this.savedAt(),
  );
  protected readonly refusal = signal<WorkersRefusal | null>(null);

  protected readonly locked = computed(() => this.readOnly() || this.busy());

  protected readonly mode = computed(() => this.draft().mode?.text ?? this.queue().mode);
  protected readonly perWorkerText = computed(
    () => this.draft().perWorker?.text ?? String(this.queue().settings.perWorker),
  );
  protected readonly targetPerWorkerText = computed(
    () => this.draft().targetPerWorker?.text ?? SET.targetPerWorker(this.queue()),
  );
  protected readonly newWorkerAtText = computed(
    () => this.draft().newWorkerAt?.text ?? String(this.queue().settings.newWorkerAt),
  );
  protected readonly perWorkspaceText = computed(
    () =>
      this.draft().workersPerWorkspace?.text ?? String(this.queue().settings.workersPerWorkspace),
  );
  protected readonly maxWorkerWorkspacesText = computed(
    () =>
      this.draft().maxWorkerWorkspaces?.text ?? String(this.queue().settings.maxWorkerWorkspaces),
  );
  protected readonly perWorker = computed(() => numberIn(this.perWorkerText(), PER_WORKER_RANGE));
  protected readonly targetPerWorker = computed(() =>
    numberIn(this.targetPerWorkerText(), TARGET_PER_WORKER_RANGE),
  );
  protected readonly newWorkerAt = computed(() =>
    numberIn(this.newWorkerAtText(), NEW_WORKER_AT_RANGE),
  );

  /** The next worker would come before the last one has got through any ticket. */
  protected readonly tooMany = computed(() => {
    const [perWorker, newWorkerAt] = [this.perWorker(), this.newWorkerAt()];
    return perWorker !== undefined && newWorkerAt !== undefined && newWorkerAt >= perWorker;
  });

  /** A worker takes at least its initial concurrent tickets in its life. */
  protected readonly targetTooLow = computed(() => {
    const [perWorker, targetPerWorker] = [this.perWorker(), this.targetPerWorker()];
    return perWorker !== undefined && targetPerWorker !== undefined && targetPerWorker < perWorker;
  });

  /** What the numbers do, as typed; empty while they are invalid. */
  protected readonly batches = computed(() => {
    const [perWorker, targetPerWorker, newWorkerAt] = [
      this.perWorker(),
      this.targetPerWorker(),
      this.newWorkerAt(),
    ];
    return perWorker === undefined ||
      targetPerWorker === undefined ||
      newWorkerAt === undefined ||
      this.tooMany() ||
      this.targetTooLow()
      ? ''
      : batchesInWords(perWorker, newWorkerAt, targetPerWorker);
  });

  protected readonly perWorkspace = computed(() =>
    numberIn(this.perWorkspaceText(), PER_WORKSPACE_RANGE),
  );
  protected readonly maxWorkerWorkspaces = computed(() =>
    numberIn(this.maxWorkerWorkspacesText(), MAX_WORKER_WORKSPACES_RANGE),
  );

  /** The harnesses chosen, in their order; none where the service has no such setting. */
  protected readonly harnesses = computed(() => {
    const text = this.draft().harnesses?.text ?? SET.harnesses(this.queue());
    return text ? (text.split(',') as Harness[]) : [];
  });

  /** One that the service has and this app does not know stands there, too. */
  protected readonly offered = computed(() => [
    ...new Set([...WORKER_HARNESSES, ...this.harnesses()]),
  ]);
  protected readonly harnessName = harnessName;
  protected readonly turns = computed(() => turnsInWords(this.harnesses()));

  /** What was changed; undefined for nothing. */
  private readonly body = computed((): Change | undefined => {
    const {
      mode,
      perWorker,
      targetPerWorker,
      newWorkerAt,
      workersPerWorkspace,
      maxWorkerWorkspaces,
      harnesses,
    } = this.draft();
    const body: Change = {
      ...(mode ? { mode: mode.text as QueueMode } : {}),
      ...(perWorker ? { perWorker: this.perWorker() } : {}),
      ...(targetPerWorker ? { targetPerWorker: this.targetPerWorker() } : {}),
      ...(newWorkerAt ? { newWorkerAt: this.newWorkerAt() } : {}),
      ...(workersPerWorkspace ? { workersPerWorkspace: this.perWorkspace() } : {}),
      ...(maxWorkerWorkspaces ? { maxWorkerWorkspaces: this.maxWorkerWorkspaces() } : {}),
      ...(harnesses ? { harnesses: this.harnesses() } : {}),
    };
    return Object.keys(body).length ? body : undefined;
  });

  /** For each changed setting that somebody else changed since: to what, and what Save does. */
  protected readonly meanwhile = computed((): Readonly<Partial<Record<Setting, string>>> => {
    const queue = this.queue();
    const valid = {
      mode: true,
      perWorker: this.perWorker() !== undefined,
      targetPerWorker: this.targetPerWorker() !== undefined,
      newWorkerAt: this.newWorkerAt() !== undefined,
      workersPerWorkspace: this.perWorkspace() !== undefined,
      maxWorkerWorkspaces: this.maxWorkerWorkspaces() !== undefined,
      harnesses: true,
    };
    const said: Partial<Record<Setting, string>> = {};
    for (const setting of SETTINGS) {
      const typed = this.draft()[setting];
      if (typed?.changedBy === undefined) continue;
      said[setting] =
        `${capital(typed.changedBy ? readableName(typed.changedBy) : 'somebody')} changed this to ${wordOf(setting, SET[setting](queue))} meanwhile.` +
        (valid[setting] ? ` Save sets it to ${wordOf(setting, typed.text.trim())}.` : '');
    }
    return said;
  });

  protected readonly invalid = computed(() => {
    const draft = this.draft();
    const wrong = [
      ...(draft.perWorker !== undefined && this.perWorker() === undefined
        ? [
            `Tickets per worker: a whole number from ${PER_WORKER_RANGE.min} to ${PER_WORKER_RANGE.max}.`,
          ]
        : []),
      ...(draft.targetPerWorker !== undefined && this.targetPerWorker() === undefined
        ? [
            `Target tickets per worker: a whole number from ${TARGET_PER_WORKER_RANGE.min} to ${TARGET_PER_WORKER_RANGE.max}.`,
          ]
        : []),
      ...((draft.perWorker !== undefined || draft.targetPerWorker !== undefined) &&
      this.targetTooLow()
        ? ['Target tickets per worker must be at least the tickets per worker.']
        : []),
      ...(draft.newWorkerAt !== undefined && this.newWorkerAt() === undefined
        ? [
            `Start the next worker: a whole number from ${NEW_WORKER_AT_RANGE.min} to ${NEW_WORKER_AT_RANGE.max}.`,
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
      ...(draft.maxWorkerWorkspaces !== undefined && this.maxWorkerWorkspaces() === undefined
        ? [
            `Max parallel worker workspaces: a whole number from ${MAX_WORKER_WORKSPACES_RANGE.min} to ${MAX_WORKER_WORKSPACES_RANGE.max}.`,
          ]
        : []),
    ];
    return wrong.join(' ');
  });

  protected readonly changed = computed(() => !!this.body() || !!this.invalid());

  protected readonly lastChange = computed(() => {
    const changedAt = this.queue().settings.changedAt;
    const changedBy = this.queue().settings.changedBy;
    if (!changedAt) return null;
    const name = changedBy ? readableName(changedBy) : 'somebody';
    const resolve = !!changedBy && !changedBy.startsWith('tok-');
    return { name, resolve, at: utcMinute(changedAt) };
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

  constructor() {
    effect(() => {
      const queue = this.queue();
      untracked(() => this.hold(queue));
    });
  }

  /** Holds the draft against a queue that was read again. */
  private hold(queue: WorkQueueView): void {
    const before = this.held;
    this.held = queue;
    if (!before) return;
    const next: Partial<Record<Setting, Typed>> = {};
    for (const setting of SETTINGS) {
      const typed = this.draft()[setting];
      const set = SET[setting](queue);
      if (!typed || same(typed.text, set)) continue;
      const { text, was, changedBy } = typed;
      if (set === was) next[setting] = { text, was };
      else if (set === SET[setting](before)) next[setting] = { text, was, changedBy };
      else next[setting] = { text, was, changedBy: queue.settings.changedBy };
    }
    this.draft.set(next);
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected change(setting: Setting, text: string): void {
    this.savedAt.set(undefined);
    this.refusal.set(null);
    const set = SET[setting](this.queue());
    const { [setting]: typed, ...others } = this.draft();
    // Back to what is set is no change, or Save would undo what somebody else sets meanwhile.
    this.draft.set(
      same(text, set) ? others : { ...others, [setting]: { was: set, ...typed, text } },
    );
  }

  /** Chosen now, it comes last in the turn. */
  protected toggle(harness: Harness): void {
    const chosen = this.harnesses();
    const left = chosen.filter((each) => each !== harness);
    this.change(
      'harnesses',
      (left.length === chosen.length ? [...chosen, harness] : left).join(','),
    );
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
    this.savedAt.set(undefined);
    try {
      const queue = await this.setting.run({ body });
      this.draft.set({});
      if (queue) {
        this.savedAt.set(queue.settings.changedAt);
        this.changedTo.emit(queue);
      }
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
