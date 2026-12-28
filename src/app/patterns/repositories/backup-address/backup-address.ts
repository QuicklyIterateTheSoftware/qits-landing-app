import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import {
  QitsApiError,
  QitsEntity,
  QitsEntityList,
  QitsField,
  qitsMutation,
  qitsResource,
} from '@qits/angular';
import { formatInstant } from '$core/release-requests/release-request-model';
import type { BackupAddress, BackupAddressChanged } from '$core/repositories/repositories.consumes';
import {
  BACKUP_ADDRESS,
  REMOVE_BACKUP_ADDRESS,
  SET_BACKUP_ADDRESS,
} from '$core/repositories/repositories.operations';
import { loadState } from '$core/resources/load-state';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Spinner } from '$ui/components/spinner/spinner';

/** The input classes the form's fields share. */
const FIELD =
  'h-8 w-full max-w-xl rounded-md border border-line-strong bg-surface px-2 text-sm text-fg';

/**
 * Where the project's wrapper is backed up, on Setup under Backups (qits-5776). It publishes the
 * project's code, so nothing happens on the first press: Check (`SET_BACKUP_ADDRESS` without
 * `confirm`) lists every repository of the project, with the address it would be copied to or why
 * it is not; the button below that list sets the address, and the git host gives the declared
 * repositories theirs and queues a first backup. Stop the copies (`REMOVE_BACKUP_ADDRESS`) lists
 * and confirms the same way; what is on the forge stays. Both ask for a reason, which the git host
 * records with who and when. Editing the address or the reason drops the list, so what is
 * confirmed is what was listed.
 *
 * Who may: an admin, an admin agent, the delivery desk. The git host decides; its refusal is shown
 * with its sentence, which says what to do when a sign-in is missing.
 *
 * Staleness (qits-1270): the git host emits no event for it, so the address is read once per visit
 * and after a change made here.
 */
@Component({
  selector: 'app-backup-address',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, QitsEntity, QitsEntityList, QitsField, Spinner],
  host: { class: 'block' },
  template: `
    <ui-spinner [state]="state()" class="min-h-12">
      @let address = shown();
      <div [qitsEntity]="address" entityKey="wrapper" [entitySource]="held">
        <p class="m-0 text-sm" [fieldOf]="address" qitsField="backupUrl" data-backup-address>
          @if (address.backupUrl) {
            The project is copied to <code class="break-all">{{ address.backupUrl }}</code
            >.
          } @else {
            The project is copied nowhere.
          }
        </p>
        <p
          class="mt-1 mb-0 text-xs break-words text-fg-muted"
          [fieldOf]="address"
          qitsField="signIn.detail"
        >
          {{ address.signIn.detail }}
        </p>
      </div>
    </ui-spinner>
    <form class="mt-3 flex flex-col gap-3" (submit)="$event.preventDefault(); check()">
      <label class="flex flex-col gap-1 text-sm text-fg">
        Address of the wrapper’s copy
        <input
          class="{{ field }}"
          type="text"
          name="backup-url"
          placeholder="https://github.com/<organisation>/<wrapper>.git"
          autocomplete="off"
          spellcheck="false"
          [value]="url()"
          [disabled]="busy()"
          (input)="edit(url, $event)"
        />
        <span class="text-xs text-fg-muted">
          An empty repository on the forge. The project’s other repositories go beside it, each to
          an empty repository of its own name.
        </span>
      </label>
      <label class="flex flex-col gap-1 text-sm text-fg">
        Reason
        <input
          class="{{ field }}"
          type="text"
          name="backup-reason"
          autocomplete="off"
          [value]="reason()"
          [disabled]="busy()"
          (input)="edit(reason, $event)"
        />
        <span class="text-xs text-fg-muted">Recorded with your name and the time.</span>
      </label>
      <div class="flex flex-wrap gap-2">
        <ui-action-button [action]="checkAction()" />
        @if (shown().backupUrl) {
          <ui-action-button [action]="stopAction()" />
        }
      </div>
    </form>
    @if (planned(); as plan) {
      <div
        class="mt-3 rounded-md border border-warning-line bg-warning-soft px-3 py-2.5 text-sm"
        data-backup-plan
      >
        <p class="m-0 font-semibold text-warning-strong">{{ plan.title }}</p>
        <ul class="my-2 list-none p-0" aria-label="What happens to each repository">
          @for (line of plan.lines; track $index) {
            <li class="border-t border-line-subtle py-1.5 break-words">
              <code>{{ line.repository }}</code>
              <span class="font-semibold">&ngsp;{{ line.outcome }}&ngsp;</span>
              <span class="text-fg-soft">{{ line.detail }}</span>
            </li>
          }
        </ul>
        <p class="mt-0 mb-2 text-xs break-words text-fg-soft">{{ plan.signIn }}</p>
        <div class="flex flex-wrap gap-2">
          <ui-action-button [action]="cancelAction()" />
          <ui-action-button [action]="confirmAction()" />
        </div>
      </div>
    }
    @if (done(); as done) {
      <p class="mt-2 mb-0 text-sm text-fg-soft" role="status" data-backup-done>{{ done }}</p>
    }
    @if (failure(); as failure) {
      <p class="mt-2 mb-0 text-sm break-words text-danger" role="alert">{{ failure }}</p>
    }
    <div [class.hidden]="changes().length === 0">
      <h3 id="backup-changes" class="mt-4 mb-1 text-sm font-semibold">Decisions</h3>
      <ul
        class="m-0 list-none p-0 text-sm"
        aria-labelledby="backup-changes"
        [qitsEntityList]="held"
        listPath="changes"
      >
        @for (change of changes(); track $index) {
          <li
            class="border-t border-line-subtle py-1.5 break-words"
            [qitsEntity]="change"
            entityKey="decidedAt"
          >
            <span [fieldOf]="change" qitsField="decidedBy">{{ change.decidedBy }}</span>
            <time
              class="ml-2 text-fg-muted"
              [fieldOf]="change"
              [qitsField]="{ derived: ['decidedAt'] }"
              [attr.datetime]="change.decidedAt"
              >{{ formatInstant(change.decidedAt) }}</time
            >
            <span
              class="ml-2"
              [fieldOf]="change"
              [qitsField]="{ derived: ['repository', 'backupUrl', 'previousBackupUrl'] }"
              >{{ decisionOf(change) }}</span
            >
            <span class="ml-2 text-fg-muted" [fieldOf]="change" qitsField="reason">{{
              change.reason
            }}</span>
          </li>
        }
      </ul>
    </div>
  `,
})
export class BackupAddressPanel {
  /** The project's slug. */
  readonly project = input.required<string>();

  protected readonly field = FIELD;
  protected readonly decisionOf = decisionOf;
  protected readonly formatInstant = formatInstant;

  protected readonly held = qitsResource(BACKUP_ADDRESS, () => ({
    path: { project: this.project() },
  }));
  protected readonly state = computed(() => loadState(this.held));
  protected readonly shown = computed(
    (): BackupAddress => (this.held.hasValue() ? this.held.value() : undefined) ?? UNREAD,
  );
  protected readonly changes = computed(() => this.shown().changes);

  private readonly setting = qitsMutation(SET_BACKUP_ADDRESS);
  private readonly removing = qitsMutation(REMOVE_BACKUP_ADDRESS);

  protected readonly url = signal('');
  protected readonly reason = signal('');
  protected readonly busy = signal(false);
  protected readonly planned = signal<Plan | null>(null);
  protected readonly done = signal<string | null>(null);
  protected readonly failure = signal<string | null>(null);

  private readonly reasoned = computed(() => this.reason().trim() !== '');

  protected readonly checkAction = computed((): Action => ({
    label: this.busy() ? 'Asking the forge…' : 'Check what would be copied',
    variant: 'muted',
    disabled: this.busy() || !this.reasoned() || this.url().trim() === '',
    callback: () => void this.check(),
  }));

  protected readonly stopAction = computed((): Action => ({
    label: 'Stop the copies',
    variant: 'danger',
    disabled: this.busy() || !this.reasoned(),
    callback: () => void this.ask({ kind: 'remove', reason: this.reason().trim() }),
  }));

  protected readonly cancelAction = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: this.busy(),
    callback: () => this.planned.set(null),
  }));

  protected readonly confirmAction = computed((): Action => {
    const plan = this.planned();
    return {
      label: plan?.confirm ?? '',
      variant: plan?.change.kind === 'remove' ? 'danger' : 'success',
      disabled: this.busy() || !plan,
      callback: () => void (plan && this.ask(plan.change, true)),
    };
  });

  /** An edit drops the list: it was made for the old address or reason. */
  protected edit(field: { set(value: string): void }, event: Event): void {
    field.set((event.target as HTMLInputElement).value);
    this.planned.set(null);
    this.done.set(null);
    this.failure.set(null);
  }

  protected check(): void {
    if (this.checkAction().disabled) return;
    void this.ask({ kind: 'set', backupUrl: this.url().trim(), reason: this.reason().trim() });
  }

  /** Asks the git host what `change` does; with `confirm` it does it. */
  private async ask(change: Change, confirm = false): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.done.set(null);
    this.failure.set(null);
    const path = { project: this.project() };
    const { reason } = change;
    try {
      const answer =
        change.kind === 'set'
          ? await this.setting.run({ path, body: { backupUrl: change.backupUrl, reason, confirm } })
          : await this.removing.run({ path, body: { reason, confirm } });
      if (!answer) throw new Error('the git host answered nothing');
      if (!confirm) {
        this.planned.set(planOf(change, answer));
        return;
      }
      this.planned.set(null);
      this.url.set('');
      this.reason.set('');
      this.done.set(doneSentence(change, answer));
      this.held.reload();
    } catch (error) {
      this.planned.set(null);
      this.failure.set(refusalSentence(error));
    } finally {
      this.busy.set(false);
    }
  }
}

/** What a person asks for. */
type Change =
  | { readonly kind: 'set'; readonly backupUrl: string; readonly reason: string }
  | { readonly kind: 'remove'; readonly reason: string };

/** What a change would do, shown until it is confirmed or dropped. */
interface Plan {
  readonly change: Change;
  readonly title: string;
  readonly confirm: string;
  readonly signIn: string;
  readonly lines: readonly {
    readonly repository: string;
    readonly outcome: string;
    readonly detail: string;
  }[];
}

type Decision = BackupAddress['changes'][number];

/** What the panel holds before the address is read; its spinner covers it. */
const UNREAD: BackupAddress = {
  wrapper: null,
  backupUrl: null,
  signIn: { detail: '' },
  changes: [],
};

const OUTCOMES: Readonly<Record<Outcome, string>> = {
  COPIED: 'copied to',
  NOT_COPIED: 'not copied',
  STOPPED: 'no longer copied to',
};

type Outcome = BackupAddressChanged['repositories'][number]['outcome'];

const count = (answer: BackupAddressChanged, outcome: Outcome) => {
  const n = answer.repositories.filter((r) => r.outcome === outcome).length;
  return `${n} ${n === 1 ? 'repository' : 'repositories'}`;
};

function planOf(change: Change, answer: BackupAddressChanged): Plan {
  const set = change.kind === 'set';
  return {
    change,
    title: set
      ? `Nothing is copied yet. This publishes ${count(answer, 'COPIED')} of the project:`
      : `Nothing has changed yet. This ends the copies of ${count(answer, 'STOPPED')}; what is on the forge stays:`,
    confirm: set ? `Set it and copy ${count(answer, 'COPIED')}` : 'Confirm: stop the copies',
    signIn: set ? answer.signIn.detail : '',
    lines: answer.repositories.map((r) => ({
      repository: r.repository,
      outcome: OUTCOMES[r.outcome],
      detail: [r.outcome === 'STOPPED' ? r.previousBackupUrl : r.backupUrl, r.detail]
        .filter(Boolean)
        .join(' — '),
    })),
  };
}

function doneSentence(change: Change, answer: BackupAddressChanged): string {
  if (change.kind === 'remove') {
    return `The copies of ${count(answer, 'STOPPED')} ended. What is on the forge stays.`;
  }
  const left = answer.repositories.filter((r) => r.outcome === 'NOT_COPIED');
  const rest = left.length ? ` Not copied: ${left.map((r) => r.repository).join(', ')}.` : '';
  return `The address is set, and a first backup of ${count(answer, 'COPIED')} is queued.${rest}`;
}

/** "contract-contract: copied to https://…" or "contract-contract: no longer copied to https://…". */
function decisionOf(change: Decision): string {
  const what = change.backupUrl
    ? `copied to ${change.backupUrl}`
    : `no longer copied to ${change.previousBackupUrl}`;
  return `${change.repository ?? 'a deleted repository'}: ${what}`;
}

/** The git host's own sentence, or the status when it gave none. */
function refusalSentence(error: unknown): string {
  if (!(error instanceof QitsApiError)) return 'The git host is unreachable. Nothing was changed.';
  if (error.status === 403) {
    return 'You may not decide this: an admin, an admin agent or the delivery desk does.';
  }
  const detail = (error.error as { detail?: unknown } | null | undefined)?.detail;
  return typeof detail === 'string' && detail.trim()
    ? detail
    : `The git host refused it (${error.status ?? 0}).`;
}
