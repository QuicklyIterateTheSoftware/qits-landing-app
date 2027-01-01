import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import {
  QitsEntity,
  QitsEntityList,
  QitsField,
  qitsMutation,
  type QitsResourceRef,
} from '@qits/angular';
import { OPEN_RELEASE_REQUEST } from '$core/release-requests/open-release-request';
import { outputSegments, type AnsiSegment } from '$core/release/ansi';
import { requestTitle } from '$core/projects/release-requests';
import type {
  ReleaseAutomation,
  ReleaseAutomationsAnswer,
  ReleaseRequest,
} from '$core/release-requests/release-request.consumes';
import { describeRefusal, shortShaOrNone } from '$core/release-requests/release-request-model';
import {
  automationRerunnable,
  automationSentence,
  automationSetAside,
  automationsOf,
  failureLine,
  movedFold,
} from '$core/release-requests/release-pipeline';
import {
  RERUN_AUTOMATION,
  WAIVE_AUTOMATIONS,
} from '$core/release-requests/release-request.operations';
import {
  acceptedOutcome,
  addressOf,
  changeOutcome,
  rerunAutomationParams,
  waiveParams,
} from '$core/release-requests/release-request-writes';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';

/**
 * A request's automations (qits-978), ported from qits-projects-frontend's `release-automations`:
 * each row's label, state and detail, Re-run for a failed, unknown, fresh or deferred one, and for a
 * failed one the step it stopped at with the log's excerpt. The rows are the page's read of them
 * (`RELEASE_AUTOMATIONS`, qits-5158), of the fold on show alone (`automationsOf`). Re-run does not
 * look at the request's state: a REJECTED request is where a stale output is regenerated.
 *
 * An automation that does not apply to this repository (`NOT_APPLICABLE`) is greyed, with the
 * service's reason. So is one QA checks instead of a run before it (`DEFERRED`, "checked by QA",
 * qits-1178): QA fails when its output is stale, and Re-run is how it is regenerated.
 *
 * Below the rows, "Waive for this fold" asks for a reason and waives the automations gate for the
 * fold on show (admins and the desk only). A 403 hides it for the rest of the visit. A 409 that names
 * another fold says the fold moved.
 *
 * Re-run answers 202 and no request: the rows are read again, as after a waiver, and the row says
 * what happens next. A 409 is "one is already running".
 */
/** What a re-run the service took says: the output comes back as a commit, and QA follows. */
export const ASKED =
  'asked — the request folds again when the output is committed; QA then runs again';

@Component({
  selector: 'app-release-automations',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, QitsEntity, QitsEntityList, QitsField],
  host: { class: 'block' },
  template: `
    @if (rows().length === 0) {
      <span class="text-sm text-fg-soft">— nothing applies to this repository</span>
    } @else {
      <ul class="m-0 flex list-none flex-col gap-1 p-0" [qitsEntityList]="automations()">
        @for (row of rows(); track row.kind) {
          <li
            [qitsEntity]="row"
            entityKey="kind"
            class="rounded border px-2 py-1 text-sm"
            [class]="
              row.state === 'FAILED'
                ? 'border-danger-line bg-danger-soft'
                : setAside(row)
                  ? 'border-dashed border-line bg-surface text-fg-faint'
                  : 'border-line bg-surface'
            "
          >
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-semibold" [fieldOf]="row" qitsField="label">{{ row.label }}</span>
              <span
                class="text-fg-soft"
                [fieldOf]="row"
                [qitsField]="{ derived: ['state', 'detail'] }"
                >{{ sentence(row) }}</span
              >
              @if (rerunnable(row)) {
                <ui-action-button
                  [action]="rerunAction(row)"
                  [fieldOf]="row"
                  [qitsField]="{ derived: ['kind'] }"
                />
              }
              @if (messages()[row.kind]; as message) {
                <span
                  class="text-xs text-fg-soft"
                  [fieldOf]="row"
                  [qitsField]="{ derived: ['kind'] }"
                  >{{ message }}</span
                >
              }
            </div>
            @if (row.state === 'FAILED' && row.failure; as failure) {
              <p
                class="mt-1 mb-0 font-mono text-xs text-danger-strong"
                [fieldOf]="row"
                [qitsField]="{ derived: ['state', 'failure'] }"
              >
                {{ failed(failure) }}
              </p>
              @if (failure.excerpt) {
                <pre
                  class="mt-1 mb-0 max-h-48 overflow-auto rounded bg-surface-muted p-2 font-mono text-xs wrap-anywhere whitespace-pre-wrap text-fg"
                  [fieldOf]="row"
                  [qitsField]="failureMark"
                >@for (segment of excerptSegments()[row.kind]; track $index) {<span [class]="segment.classes">{{ segment.text }}</span>}</pre>
              }
            }
          </li>
        }
      </ul>
    }

    @if (admin()) {
      <div class="mt-2 flex flex-wrap items-center gap-2">
        @if (!waiving()) {
          <ui-action-button [action]="startWaive" />
        } @else {
          <input
            class="h-8 min-w-48 flex-1 rounded-md border border-line-strong px-2 text-sm"
            type="text"
            [value]="reason()"
            (input)="reasonTyped($event)"
            placeholder="Why this fold is waived"
            [attr.aria-label]="'A reason for waiving automations on ' + title()"
          />
          <div class="flex">
            <ui-action-button [action]="confirmWaive()" join="start" />
            <ui-action-button [action]="cancelWaive()" join="end" />
          </div>
          <span class="text-xs text-fg-muted" [qitsEntity]="request()" entityKey="qualifiedId"
            >of
            <span
              class="font-mono"
              [fieldOf]="request()"
              [qitsField]="{ derived: ['mergedSha'] }"
              >{{ fold() }}</span
            ></span
          >
        }
      </div>
      @if (waiveMoved(); as moved) {
        <p class="mt-1 mb-0 text-sm text-warning" role="alert">{{ moved }}</p>
      }
      @if (waiveFailure(); as failure) {
        <p class="mt-1 mb-0 text-sm text-danger" role="alert">
          That waiver was not recorded — {{ failure }}.
        </p>
      }
    }
  `,
})
export class ReleaseAutomations {
  private readonly open = inject(OPEN_RELEASE_REQUEST, { optional: true });
  private readonly rerunning_ = qitsMutation(RERUN_AUTOMATION);
  private readonly waiver = qitsMutation(WAIVE_AUTOMATIONS);

  readonly request = input.required<ReleaseRequest>();
  /** The page's read of the automations. */
  readonly automations = input.required<QitsResourceRef<ReleaseAutomationsAnswer>>();

  protected readonly rows = computed(() => {
    const read = this.automations();
    return automationsOf(this.request(), read.hasValue() ? read.value() : undefined) ?? [];
  });
  /** Parsed ANSI segments of each failed automation's excerpt, keyed by kind. */
  protected readonly excerptSegments = computed<Readonly<Record<string, readonly AnsiSegment[]>>>(
    () => {
      const result: Record<string, readonly AnsiSegment[]> = {};
      for (const row of this.rows()) {
        if (row.state === 'FAILED' && row.failure?.excerpt) {
          result[row.kind] = outputSegments(row.failure.excerpt);
        }
      }
      return result;
    },
  );
  protected readonly fold = computed(() => shortShaOrNone(this.request().mergedSha));
  /** What the request carries, naming it in the reason's label (qits-1673). */
  protected readonly title = computed(() => requestTitle(this.request()));
  protected readonly sentence = automationSentence;
  protected readonly rerunnable = automationRerunnable;
  protected readonly setAside = automationSetAside;
  protected readonly failed = failureLine;
  /** A failed automation's parsed excerpt is derived from its state and failure payload. */
  protected readonly failureMark = { derived: ['state', 'failure'] } as const;

  /** Shown until a waiver is refused 403: this viewer may not waive. */
  protected readonly admin = signal(true);

  /** The automation whose re-run is in flight. */
  private readonly rerunning = signal<string | null>(null);

  /** What a re-run of each automation answered, by kind. */
  protected readonly messages = signal<Readonly<Record<string, string>>>({});

  protected rerunAction(row: ReleaseAutomation): Action {
    return {
      label: 'Re-run',
      variant: 'muted',
      disabled: this.rerunning() === row.kind,
      callback: () => void this.rerun(row),
    };
  }

  private async rerun(row: ReleaseAutomation): Promise<void> {
    const kind = row.kind;
    const request = this.request();
    this.rerunning.set(kind);
    this.setMessage(kind, null);
    const outcome = await acceptedOutcome(
      this.rerunning_,
      rerunAutomationParams(addressOf(request), kind),
    );
    this.rerunning.set(null);
    if (outcome.status >= 200 && outcome.status < 300) {
      this.setMessage(kind, ASKED);
      this.automations().reload();
      return;
    }
    this.setMessage(
      kind,
      outcome.status === 409
        ? 'one is already running'
        : describeRefusal(outcome.status, outcome.message),
    );
  }

  private setMessage(kind: string, message: string | null): void {
    const next = { ...this.messages() };
    if (message) next[kind] = message;
    else delete next[kind];
    this.messages.set(next);
  }

  protected readonly waiving = signal(false);
  protected readonly reason = signal('');
  private readonly waiveBusy = signal(false);
  protected readonly waiveMoved = signal<string | null>(null);
  protected readonly waiveFailure = signal<string | null>(null);

  protected readonly startWaive: Action = {
    label: 'Waive for this fold',
    variant: 'muted',
    callback: () => {
      this.waiving.set(true);
      this.reason.set('');
      this.waiveMoved.set(null);
      this.waiveFailure.set(null);
    },
  };

  protected readonly confirmWaive = computed((): Action => ({
    label: 'Confirm waive',
    variant: 'success',
    disabled: this.waiveBusy() || !this.reason().trim(),
    callback: () => void this.waive(),
  }));

  protected readonly cancelWaive = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: this.waiveBusy(),
    callback: () => {
      this.waiving.set(false);
      this.reason.set('');
    },
  }));

  protected reasonTyped(event: Event): void {
    this.reason.set((event.target as HTMLInputElement).value);
  }

  private async waive(): Promise<void> {
    const reason = this.reason().trim();
    if (!reason) return;
    const request = this.request();
    const fold = request.mergedSha ?? '';
    this.waiveBusy.set(true);
    this.waiveMoved.set(null);
    this.waiveFailure.set(null);
    const outcome = await changeOutcome(this.waiver, waiveParams(addressOf(request), fold, reason));
    this.waiveBusy.set(false);
    if (outcome.request) {
      this.waiving.set(false);
      this.reason.set('');
      this.open?.put(outcome.request);
      this.automations().reload();
      return;
    }
    if (outcome.status === 403) this.admin.set(false);
    const moved = movedFold(
      outcome.status,
      outcome.message,
      fold,
      'Nothing was waived',
      'The service would not take that waiver.',
    );
    if (moved) this.waiveMoved.set(moved);
    else this.waiveFailure.set(describeRefusal(outcome.status, outcome.message));
  }
}
