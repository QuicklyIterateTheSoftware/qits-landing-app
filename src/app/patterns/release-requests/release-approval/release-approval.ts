import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { QitsEntity, QitsField, qitsMutation } from '@qits/angular';
import type { ApprovalOffer } from '$core/release-requests/approval-requirements';
import { requestTitle } from '$core/projects/release-requests';
import { OPEN_RELEASE_REQUEST } from '$core/release-requests/open-release-request';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import { describeRefusal, shortShaOrNone } from '$core/release-requests/release-request-model';
import { DECLINE_RELEASE } from '$core/release-requests/release-request.operations';
import {
  addressOf,
  changeOutcome,
  decisionParams,
} from '$core/release-requests/release-request-writes';
import { movedFold } from '$core/release-requests/release-pipeline';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';

/**
 * The lifecycle approval row's note and Decline control (ported from qits-projects-frontend's
 * gates and pipeline panels; Approve moved to the top-right header in qits-6100).
 *
 * Decline takes an optional note and asks once ("Confirm decline?") before sending the fold the
 * reader saw through `qitsMutation(DECLINE_RELEASE)`. A push that lands first is refused (409)
 * naming the fold the request is on now; the answered request takes the shown one's place
 * (`OPEN_RELEASE_REQUEST`).
 */
@Component({
  selector: 'app-release-approval',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, QitsEntity, QitsField],
  host: { class: 'block' },
  template: `
    @if (offer().note; as note) {
      <p class="m-0 text-sm text-fg-soft">{{ note }}</p>
    }
    @if (offer().decline) {
      <div class="flex flex-wrap items-center gap-2">
        <input
          class="h-8 min-w-48 flex-1 rounded-md border border-line-strong px-2 text-sm"
          type="text"
          [value]="note()"
          (input)="noteTyped($event)"
          placeholder="A note (optional)"
          [attr.aria-label]="'A note on the decision about ' + title()"
        />
        <ui-action-button [action]="decline()" />
        <span class="text-xs text-fg-muted" [qitsEntity]="request()" entityKey="qualifiedId"
          >of
          <span class="font-mono" [fieldOf]="request()" [qitsField]="{ derived: ['mergedSha'] }">{{
            fold()
          }}</span></span
        >
      </div>
    }
    @if (moved(); as moved) {
      <p class="mt-1 mb-0 text-sm text-warning" role="alert">{{ moved }}</p>
    }
    @if (failure(); as failure) {
      <p class="mt-1 mb-0 text-sm text-danger" role="alert">
        That decision was not recorded — {{ failure }}.
      </p>
    }
  `,
})
export class ReleaseApproval {
  private readonly open = inject(OPEN_RELEASE_REQUEST, { optional: true });
  private readonly declining = qitsMutation(DECLINE_RELEASE);

  readonly request = input.required<ReleaseRequest>();
  /** Which decisions the viewer is offered (`approvalOffer`); both unless something says otherwise. */
  readonly offer = input<ApprovalOffer>({ approve: true, decline: true, note: null });

  protected readonly fold = computed(() => shortShaOrNone(this.request().mergedSha));
  /** What the request carries, naming it in the note's label (qits-1673). */
  protected readonly title = computed(() => requestTitle(this.request()));

  /** Pressed once, waiting for confirmation. */
  protected readonly pending = signal(false);
  protected readonly note = signal('');
  protected readonly inFlight = signal(false);
  /** The fold moved, or the service refused the decision (409), in its words. */
  protected readonly moved = signal<string | null>(null);
  protected readonly failure = signal<string | null>(null);

  protected readonly decline = computed((): Action => ({
    label: this.pending() ? 'Confirm decline?' : 'Decline release',
    variant: 'muted',
    disabled: this.inFlight(),
    callback: () => void this.press(),
  }));

  protected noteTyped(event: Event): void {
    this.note.set((event.target as HTMLInputElement).value);
  }

  protected async press(): Promise<void> {
    this.failure.set(null);
    this.moved.set(null);
    if (!this.pending()) {
      this.pending.set(true);
      return;
    }
    // The fold this page drew, not whatever the request holds by the time the answer comes.
    const request = this.request();
    const fold = request.mergedSha ?? '';
    this.pending.set(false);
    this.inFlight.set(true);
    const outcome = await changeOutcome(
      this.declining,
      decisionParams(addressOf(request), fold, this.note()),
    );
    this.inFlight.set(false);
    if (outcome.request) {
      this.note.set('');
      this.open?.put(outcome.request);
      return;
    }
    const moved = movedFold(
      outcome.status,
      outcome.message,
      fold,
      'Nothing was decided',
      'The service would not take that decision.',
    );
    if (moved) this.moved.set(moved);
    else this.failure.set(describeRefusal(outcome.status, outcome.message));
  }
}
