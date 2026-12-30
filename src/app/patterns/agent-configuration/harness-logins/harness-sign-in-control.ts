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
import { outcomes, QitsApiError, qitsMutation, stay } from '@qits/angular';
import { pollWhile } from '$core/events/poll-while';
import {
  explainSignInRefusal,
  isTerminalSignIn,
  runningSignInId,
  SIGN_IN_POLL_MS,
  signInHarnessLabel,
  signInRefusalOf,
  signInSentence,
} from '$core/workspaces/harness-logins';
import type { HarnessSignInFlow } from '$core/workspaces/harness-logins.consumes';
import {
  HARNESS_SIGN_IN_CANCEL,
  HARNESS_SIGN_IN_CODE,
  HARNESS_SIGN_IN_READ,
  HARNESS_SIGN_IN_START,
} from '$core/workspaces/harness-logins.operations';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import type { SignInHarness } from '../../../api/workspaces';

/**
 * Interactive platform-wide sign-in control for one harness (`claude` or `agy`) on
 * `/agent-configuration` (qits-5830), backed by `POST/GET/DELETE /workspaces/api/sign-ins*`.
 *
 * Actions (Start, Submit code, Cancel) are gated by `mayEdit` (`viewerHasRole(['qits:admin',
 * 'qits:admin-agent', 'qits:desk-admin'])`). While a sign-in is active (`STARTING` or
 * `AWAITING_CODE`), `HARNESS_SIGN_IN_READ` is polled every 2 s (`pollWhile`); reaching any
 * terminal state (`COMPLETED`, `FAILED`, `CANCELLED`) emits `settled` so the parent reloads
 * `GET /workspaces/api/logins`.
 */
@Component({
  selector: 'app-harness-sign-in-control',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton],
  host: { class: 'flex flex-col gap-2' },
  template: `
    @let signIn = flow();
    @if (startable()) {
      <div class="flex flex-wrap gap-2">
        <ui-action-button [action]="start()" />
      </div>
    }
    @if (signIn) {
      <div
        class="flex flex-col gap-2 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm"
        [attr.aria-label]="label() + ' sign-in'"
        role="group"
        data-harness-sign-in
      >
        <p class="m-0 text-fg" role="status">{{ sentence() }}</p>
        @if (signIn.url && !isSettled()) {
          <a
            class="break-all text-accent underline-offset-2 hover:underline"
            [href]="signIn.url"
            target="_blank"
            rel="noopener noreferrer"
            >Open the {{ label() }} sign-in page</a
          >
        }
        @if (signIn.state === 'AWAITING_CODE' && mayEdit()) {
          <form
            class="flex flex-wrap items-end gap-2"
            (submit)="$event.preventDefault(); submitCode()"
          >
            <label class="flex flex-col gap-1 text-xs text-fg-soft">
              Code from the browser
              <input
                class="h-8 w-72 max-w-full rounded-md border border-line-strong bg-surface px-2 font-mono text-sm text-fg"
                type="text"
                name="code"
                autocomplete="off"
                [value]="code()"
                [disabled]="codeSent()"
                (input)="code.set(text($event))"
              />
            </label>
            <ui-action-button [action]="submit()" />
          </form>
          @if (codeSent()) {
            <p class="m-0 text-xs text-fg-soft">Code sent: waiting for sign-in to complete.</p>
          }
        }
        @if (!isSettled() && mayEdit()) {
          <div class="flex flex-wrap gap-2">
            <ui-action-button [action]="cancel()" />
          </div>
        }
      </div>
    } @else if (activeSignInId() && !mayEdit()) {
      <p class="m-0 text-xs text-fg-soft" role="status">A sign-in is currently in progress.</p>
    }
    @if (refusal(); as refusal) {
      <p class="m-0 text-sm text-danger" role="alert">{{ refusal }}</p>
    }
  `,
})
export class HarnessSignInControl {
  /** Wire harness (`claude` | `agy`). */
  readonly harness = input.required<string>();
  /** Whether qits-egress already holds a credential for this harness. */
  readonly held = input(false);
  /** Active sign-in id reported by `listLogins`, if any. */
  readonly activeSignInId = input<string | null | undefined>(null);
  /** Whether the viewer holds an agent-configuration editor role. */
  readonly mayEdit = input(false);

  /** Emitted when a followed sign-in transitions to a terminal state so `listLogins` reloads. */
  readonly settled = output<void>();

  protected readonly starting = outcomes('start-harness-sign-in', { sent: stay() });
  protected readonly submitting = outcomes('submit-harness-sign-in-code', { sent: stay() });
  protected readonly cancelling = outcomes('cancel-harness-sign-in', { sent: stay() });

  private readonly startRun = qitsMutation(HARNESS_SIGN_IN_START, { offline: 'online-only' });
  private readonly codeRun = qitsMutation(HARNESS_SIGN_IN_CODE, { offline: 'online-only' });
  private readonly cancelRun = qitsMutation(HARNESS_SIGN_IN_CANCEL, { offline: 'online-only' });

  protected readonly flow = signal<HarnessSignInFlow | null>(null);
  protected readonly code = signal('');
  private readonly codeSentIn = signal<string | null>(null);
  protected readonly busy = signal<'start' | 'code' | 'cancel' | null>(null);
  protected readonly refusal = signal<string | null>(null);
  private generation = 0;

  protected readonly label = computed(() => signInHarnessLabel(this.harness()));
  protected readonly isSettled = computed(() => isTerminalSignIn(this.flow()?.state));
  protected readonly codeSent = computed(
    () => !!this.flow()?.state && this.codeSentIn() === this.flow()?.state,
  );
  protected readonly sentence = computed(() =>
    signInSentence(this.flow()?.state, this.flow()?.detail),
  );

  protected readonly startable = computed(
    () => this.mayEdit() && (this.flow() === null || this.isSettled()),
  );

  protected readonly start = computed((): Action => ({
    label:
      this.busy() === 'start'
        ? 'Starting…'
        : `Sign in to ${this.label()}${this.held() ? ' again' : ''}`,
    variant: 'muted',
    disabled: this.busy() !== null,
    outcomes: [this.starting.sent],
    callback: () => void this.begin(),
  }));

  protected readonly submit = computed((): Action => ({
    label: this.busy() === 'code' ? 'Submitting…' : 'Submit',
    variant: 'success',
    disabled: this.busy() !== null || this.codeSent() || !this.code().trim(),
    outcomes: [this.submitting.sent],
    callback: () => void this.submitCode(),
  }));

  protected readonly cancel = computed((): Action => ({
    label: this.busy() === 'cancel' ? 'Cancelling…' : 'Cancel sign-in',
    variant: 'muted',
    disabled: this.busy() !== null,
    outcomes: [this.cancelling.sent],
    callback: () => void this.end(),
  }));

  constructor() {
    // Attach to an already-running sign-in reported by `listLogins` when the viewer may act.
    effect(() => {
      const activeId = this.activeSignInId();
      const canEdit = this.mayEdit();
      untracked(() => {
        if (!activeId || !canEdit) return;
        const current = this.flow();
        if (current?.signInId === activeId) return;
        if (current && !isTerminalSignIn(current.state)) return;
        this.take({
          signInId: activeId,
          harness: this.harness() as SignInHarness,
          state: 'STARTING',
          url: null,
          detail: null,
          startedAt: '',
          updatedAt: '',
        });
        void this.follow();
      });
    });

    pollWhile({
      active: () => {
        const flow = this.flow();
        return !!flow?.signInId && !isTerminalSignIn(flow.state);
      },
      everyMs: SIGN_IN_POLL_MS,
      refresh: () => void this.follow(),
    });
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  private async begin(): Promise<void> {
    if (this.busy() || !this.mayEdit()) return;
    this.busy.set('start');
    this.refusal.set(null);
    this.codeSentIn.set(null);
    try {
      const signIn = await this.startRun.run({
        body: {
          harness: this.harness() as SignInHarness,
          ...(this.held() ? { renew: true } : {}),
        },
      });
      this.take(signIn ?? null);
    } catch (error) {
      const refusal = signInRefusalOf(error);
      const running =
        refusal.code === 'SIGN_IN_RUNNING'
          ? (runningSignInId(refusal.message) ?? this.activeSignInId() ?? undefined)
          : undefined;
      if (running) {
        this.take({
          signInId: running,
          harness: this.harness() as SignInHarness,
          state: 'STARTING',
          url: null,
          detail: null,
          startedAt: '',
          updatedAt: '',
        });
        void this.follow();
      } else {
        this.refusal.set(explainSignInRefusal(refusal, 'start the sign-in'));
      }
    } finally {
      this.busy.set(null);
      this.starting.sent.reach();
    }
  }

  protected async submitCode(): Promise<void> {
    const signIn = this.flow();
    const code = this.code().trim();
    if (!signIn?.signInId || this.busy() || this.codeSent() || !code || !this.mayEdit()) return;
    this.busy.set('code');
    this.refusal.set(null);
    try {
      const answer = await this.codeRun.run({
        path: { signInId: signIn.signInId },
        body: { code },
      });
      this.codeSentIn.set(answer?.state ?? signIn.state ?? null);
      this.code.set('');
      this.take(answer ?? signIn);
    } catch (error) {
      this.refusal.set(explainSignInRefusal(signInRefusalOf(error), 'submit the code'));
    } finally {
      this.busy.set(null);
      this.submitting.sent.reach();
    }
  }

  private async end(): Promise<void> {
    const signIn = this.flow();
    if (!signIn?.signInId || this.busy() || !this.mayEdit()) return;
    this.busy.set('cancel');
    this.refusal.set(null);
    try {
      const answer = await this.cancelRun.run({
        path: { signInId: signIn.signInId },
      });
      this.take(answer ?? null);
    } catch (error) {
      this.refusal.set(explainSignInRefusal(signInRefusalOf(error), 'cancel the sign-in'));
    } finally {
      this.busy.set(null);
      this.cancelling.sent.reach();
    }
  }

  private async follow(): Promise<void> {
    const signInId = this.flow()?.signInId;
    if (!signInId) return;
    const sent = this.generation;
    const { data, error, response } = await HARNESS_SIGN_IN_READ.fetch({
      path: { signInId },
    });
    if (sent !== this.generation || this.flow()?.signInId !== signInId) return;
    if (data) {
      this.apply(data);
    } else if (response?.status === 404 || error !== undefined) {
      const status = response?.status ?? 0;
      if (status === 404) {
        this.flow.set(null);
        this.refusal.set('This sign-in is gone: start again.');
        this.settled.emit();
      } else {
        this.refusal.set(
          explainSignInRefusal(
            signInRefusalOf(new QitsApiError(status, error, HARNESS_SIGN_IN_READ)),
            'follow the sign-in',
          ),
        );
      }
    }
  }

  private take(signIn: HarnessSignInFlow | null): void {
    this.generation++;
    if (signIn) this.apply(signIn);
    else this.flow.set(null);
  }

  private apply(signIn: HarnessSignInFlow): void {
    const was = this.flow();
    if (was?.state !== signIn.state && this.codeSentIn() !== signIn.state) {
      this.codeSentIn.set(null);
    }
    this.flow.set(signIn);
    if (isTerminalSignIn(signIn.state) && !isTerminalSignIn(was?.state)) {
      this.settled.emit();
    }
  }
}
