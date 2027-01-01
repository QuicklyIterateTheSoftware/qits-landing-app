import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { qitsMutation } from '@qits/angular';
import type { ApprovalKind } from '../../../api/release';
import {
  approvalActionsState,
  type EligibilityRead,
} from '$core/release-requests/approval-requirements';
import { OPEN_RELEASE_REQUEST } from '$core/release-requests/open-release-request';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import { describeRefusal } from '$core/release-requests/release-request-model';
import {
  APPROVE_RELEASE,
  REVOKE_RELEASE_APPROVAL,
} from '$core/release-requests/release-request.operations';
import {
  addressOf,
  approveParams,
  changeOutcome,
  revokeApprovalParams,
} from '$core/release-requests/release-request-writes';
import { movedFold } from '$core/release-requests/release-pipeline';

type InFlight = ApprovalKind | 'revoke';

const BUTTON_BASE =
  'relative inline-flex h-8 cursor-pointer items-center gap-1.5 border px-3 text-sm font-semibold whitespace-nowrap ' +
  'focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring ' +
  'disabled:cursor-not-allowed disabled:opacity-60';

const PRIMARY_IDLE =
  'border-success-line bg-success-soft text-success-strong hover:border-success hover:bg-success-line/40 hover:z-[1]';
const ACTIVE_APPROVED = 'border-success bg-success text-fg-on-accent hover:bg-success/90';
const MUTED_IDLE =
  'border-line-strong bg-surface-muted text-fg-soft hover:bg-surface-active hover:text-fg';

/**
 * Top-right header **Approve** action group for an open unreleased release request (qits-6100,
 * qits-6137, qits-6163), matching `PageLayoutComponent`'s `ActionGroup` + `ActionButton`
 * convention: joined buttons in a `role="group" aria-label="Approve"` container with an uppercase
 * `Approve` caption centred underneath.
 *
 * - **Commit** (left, soft success tint while unapproved): approves this fold only (`kind: 'SHA'`),
 *   transitions to solid approved fill with a checkmark and standalone rounded corners while hiding
 *   `Request`, and revokes on second click to restore both joined buttons.
 * - **Request** (right, secondary muted while unapproved): approves every fold of the request
 *   (`kind: 'REQUEST'`), transitions to solid approved fill with a checkmark and standalone rounded
 *   corners while hiding `Commit`, and revokes on second click to restore both joined buttons.
 *
 * Direct single-click toggle (no radio buttons, no two-step confirmation). Approve actions disable
 * with a clear tooltip while no fold SHA exists or review threads remain unresolved; revoking an
 * already-active approval stays enabled.
 */
@Component({
  selector: 'app-release-approval-actions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block min-w-0 max-w-full', '[class.hidden]': '!controls().visible' },
  template: `
    @if (controls().visible) {
      <div class="flex min-w-0 max-w-full flex-col items-end">
        <div
          class="flex min-w-0 max-w-full flex-col-reverse items-center gap-0.5"
          role="group"
          aria-label="Approve"
        >
          <span
            class="block text-[0.525rem] leading-none font-semibold tracking-wide text-fg-soft uppercase"
            aria-hidden="true"
            >Approve</span
          >
          <div class="flex flex-wrap justify-end gap-y-1">
            @if (controls().showFold) {
              <button
                type="button"
                [class]="foldClasses()"
                [attr.aria-pressed]="foldActive()"
                [disabled]="foldDisabled()"
                [title]="foldTitle()"
                data-approval-action="fold"
                (click)="toggleFold()"
              >
                @if (foldActive()) {
                  <svg
                    viewBox="0 0 20 20"
                    class="size-4 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M4.5 10.5 8.2 14.2 15.8 6.5" />
                  </svg>
                }
                <span>Commit</span>
              </button>
            }
            @if (controls().showRequest) {
              <button
                type="button"
                [class]="requestClasses()"
                [attr.aria-pressed]="requestActive()"
                [disabled]="requestDisabled()"
                [title]="requestTitle()"
                data-approval-action="request"
                (click)="toggleWholeRequest()"
              >
                @if (requestActive()) {
                  <svg
                    viewBox="0 0 20 20"
                    class="size-4 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M4.5 10.5 8.2 14.2 15.8 6.5" />
                  </svg>
                }
                <span>Request</span>
              </button>
            }
          </div>
        </div>
        @if (moved(); as moved) {
          <p class="mt-1 mb-0 text-right text-sm text-warning" role="alert">{{ moved }}</p>
        }
        @if (failure(); as failure) {
          <p class="mt-1 mb-0 text-right text-sm text-danger" role="alert">{{ failure }}</p>
        }
      </div>
    }
  `,
})
export class ReleaseApprovalActions {
  private readonly open = inject(OPEN_RELEASE_REQUEST, { optional: true });
  private readonly approving = qitsMutation(APPROVE_RELEASE);
  private readonly revoking = qitsMutation(REVOKE_RELEASE_APPROVAL);

  readonly request = input.required<ReleaseRequest>();
  readonly eligibility = input<EligibilityRead>(undefined);

  protected readonly controls = computed(() =>
    approvalActionsState(this.request(), this.eligibility()),
  );

  protected readonly inFlight = signal<InFlight | null>(null);
  protected readonly moved = signal<string | null>(null);
  protected readonly failure = signal<string | null>(null);

  protected readonly foldActive = computed(() => this.controls().activeKind === 'SHA');
  protected readonly requestActive = computed(() => this.controls().activeKind === 'REQUEST');

  protected readonly foldDisabled = computed(
    () =>
      this.inFlight() !== null ||
      (!this.foldActive() && this.controls().approveDisabledReason !== null),
  );

  protected readonly requestDisabled = computed(
    () =>
      this.inFlight() !== null ||
      (!this.requestActive() && this.controls().approveDisabledReason !== null),
  );

  protected readonly foldClasses = computed(() => {
    const join = this.controls().showRequest ? 'rounded-l-md' : 'rounded-md';
    return `${BUTTON_BASE} ${join} ${this.foldActive() ? ACTIVE_APPROVED : PRIMARY_IDLE}`;
  });

  protected readonly requestClasses = computed(() => {
    const join = this.controls().showFold ? '-ml-px rounded-r-md' : 'rounded-md';
    return `${BUTTON_BASE} ${join} ${this.requestActive() ? ACTIVE_APPROVED : MUTED_IDLE}`;
  });

  protected readonly foldTitle = computed(() => {
    if (this.foldActive()) return 'Fold approved — click to revoke approval';
    return (
      this.controls().approveDisabledReason ??
      'Approve this fold only; lapses if the request folds again'
    );
  });

  protected readonly requestTitle = computed(() => {
    if (this.requestActive()) return 'Whole request approved — click to revoke approval';
    return (
      this.controls().approveDisabledReason ?? 'Approve the whole request; carries to later folds'
    );
  });

  protected toggleFold(): void {
    if (this.foldActive()) void this.revoke();
    else void this.approve('SHA');
  }

  protected toggleWholeRequest(): void {
    if (this.requestActive()) void this.revoke();
    else void this.approve('REQUEST');
  }

  private async approve(kind: ApprovalKind): Promise<void> {
    if (this.inFlight() !== null) return;
    this.moved.set(null);
    this.failure.set(null);
    const request = this.request();
    const fold = request.mergedSha ?? '';
    this.inFlight.set(kind);
    const outcome = await changeOutcome(
      this.approving,
      approveParams(addressOf(request), fold, undefined, kind),
    );
    this.inFlight.set(null);
    if (outcome.request) {
      this.open?.put(outcome.request);
      return;
    }
    const moved = movedFold(
      outcome.status,
      outcome.message,
      fold,
      'Nothing was approved',
      'The service would not take that approval.',
    );
    if (moved) this.moved.set(moved);
    else
      this.failure.set(
        `Approval was not recorded — ${describeRefusal(outcome.status, outcome.message)}.`,
      );
  }

  private async revoke(): Promise<void> {
    if (this.inFlight() !== null) return;
    this.moved.set(null);
    this.failure.set(null);
    const request = this.request();
    this.inFlight.set('revoke');
    const outcome = await changeOutcome(this.revoking, revokeApprovalParams(addressOf(request)));
    this.inFlight.set(null);
    if (outcome.request) {
      this.open?.put(outcome.request);
      return;
    }
    if (outcome.status === 409) {
      this.moved.set(outcome.message ?? 'The service would not revoke that approval.');
    } else {
      this.failure.set(
        `Approval was not revoked — ${describeRefusal(outcome.status, outcome.message)}.`,
      );
    }
  }
}
