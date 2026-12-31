import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { plainText } from '$core/release/ansi';
import { RouterLink } from '@angular/router';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsExit,
  QitsField,
  qitsMutation,
  type QitsResourceRef,
} from '@qits/angular';
import { OPEN_RELEASE_REQUEST } from '$core/release-requests/open-release-request';
import {
  isUpstreamInFlightStep,
  lifecycleSummary,
  overridesOneOfMany,
  releaseLifecycle,
  shieldOf,
  stepAnchor,
  type Step,
  type StepState,
} from '$core/release-requests/release-lifecycle';
import {
  AutomationCog,
  type AutomationCogState,
} from '$ui/components/automation-cog/automation-cog';
import { GateShield } from '$ui/components/gate-shield/gate-shield';
import { FailureList } from '$ui/components/failure-list/failure-list';
import {
  approvalLines,
  approvalOffer,
  type EligibilityRead,
} from '$core/release-requests/approval-requirements';
import { AgentName } from '$patterns/agents/agent-name/agent-name';
import { ApprovalRequirements } from '$patterns/release-requests/approval-requirements/approval-requirements';
import type {
  ReleaseAutomationsAnswer,
  ReleaseRequest,
} from '$core/release-requests/release-request.consumes';
import { automationsOf } from '$core/release-requests/release-pipeline';
import { describeRefusal } from '$core/release-requests/release-request-model';
import { RERUN_PHASE } from '$core/release-requests/release-request.operations';
import {
  addressOf,
  changeOutcome,
  rerunPhaseParams,
} from '$core/release-requests/release-request-writes';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Chip, type ChipTone } from '$ui/components/chip/chip';
import { QitsReleaseRequestRef } from '$ui/components/work-refs/release-request-ref';
import { ReleaseApproval } from '$patterns/release-requests/release-approval/release-approval';
import { ReleaseAutomations } from '$patterns/release-requests/release-automations/release-automations';
import { ReleaseConflictPanel } from '$patterns/release-requests/release-conflict/release-conflict';
import {
  NO_LONGER_BUILDING,
  UpstreamOverride,
} from '$patterns/release-requests/upstream-override/upstream-override';

const TONES: Readonly<Record<StepState, ChipTone>> = {
  passed: 'ok',
  running: 'waiting',
  pending: 'neutral',
  failed: 'failed',
  cancelled: 'failed',
  skipped: 'neutral',
  unknown: 'waiting',
  'not-reported': 'neutral',
};

const RAIL: Readonly<Record<StepState, string>> = {
  passed: 'bg-success',
  running: 'bg-accent',
  pending: 'bg-line-strong',
  failed: 'bg-danger',
  cancelled: 'bg-danger',
  skipped: 'bg-line',
  unknown: 'bg-accent',
  'not-reported': 'bg-line',
};

/**
 * A release request's whole lifecycle, top to bottom (`releaseLifecycle`): P1 the fold and its
 * automations, P2 the QA run (alongside the automations), P3 the quality gates, P4 publish, P5 the
 * deployment, P6 the deployment's gates, then the tag reaching main. Each stage has its state; the
 * current one is marked and the ones after it are greyed, so the whole way is always in view.
 *
 * Every check is its own row: its label, its state as the backend words it, its detail and
 * sub-checks, and a link to its CI run or deployment. Actions sit on the row they act on: the
 * conflict under the fold, each automation with Re-run and the waiver, "run again" on a phase that
 * can run again, Approve or Decline on the approval while a person must answer, and Override on
 * each upstream request still holding the upstream-in-flight gate (epic qits-897); with two or more,
 * one line above them says an override lifts the hold for its own upstream only, and the page's
 * `departures` say on that step which upstreams stopped holding and why (qits-5166). The approval
 * lists its requirements, one line each, and offers only the decisions the viewer may make
 * (`approvalOffer`, epic qits-1038); while a review thread is unresolved, not Approve (qits-3668). A check that
 * needs a person is marked and ringed; each row has an id (`stepAnchor`), so a link can open the
 * page at it. The automations' rows are the page's read of them (`automations`, qits-5158); until it
 * answers, and when it failed, the step shows the automations gate. P1's header carries the automations' cog, P3's and P6's their gates' shield.
 *
 * Each change is sent through `qitsMutation` (qits-2146; "run again" here, `RERUN_PHASE`, the others
 * in their patterns), and the answered request takes the shown one's place (`OPEN_RELEASE_REQUEST`).
 * Marks (qits-2141): the lifecycle is the request (`qitsEntity` by `id`), every stage, step and
 * check derived from its pipeline, gates, approval and release; the automations are a read of their own
 * (`releaseLifecycle`).
 */
@Component({
  selector: 'app-release-lifecycle',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    QitsEntity,
    QitsExit,
    QitsField,
    QitsReleaseRequestRef,
    RouterLink,
    ActionButton,
    AgentName,
    AutomationCog,
    Chip,
    FailureList,
    GateShield,
    ApprovalRequirements,
    ReleaseApproval,
    ReleaseAutomations,
    ReleaseConflictPanel,
    UpstreamOverride,
  ],
  host: { class: 'block' },
  template: `
    <section
      class="rounded-md border border-line bg-surface px-3 py-2"
      [qitsEntity]="request()"
      entityKey="qualifiedId"
    >
      <h2 class="m-0 mb-2 text-base font-semibold">Release lifecycle</h2>
      <ol class="m-0 list-none p-0" [fieldOf]="request()" [qitsField]="marks.lifecycle">
        @for (stage of stages(); track stage.key) {
          <!-- A stage still to come is greyed by its ink (fg-muted), not by opacity, which would
               take its text below AA contrast; its rail dot alone is faded. -->
          <li class="relative pb-3 pl-6" [class.text-fg-muted]="stage.future">
            <span
              class="absolute top-1.5 left-1 size-3 rounded-full ring-2 ring-surface"
              [class]="rail(stage.state)"
              [class.opacity-50]="stage.future"
              aria-hidden="true"
            ></span>
            @if (!$last) {
              <span
                class="absolute top-5 bottom-0 left-[0.6875rem] w-0.5 bg-line"
                aria-hidden="true"
              ></span>
            }
            <div
              class="flex flex-wrap items-center gap-2 rounded px-1"
              [class.bg-accent-soft]="stage.current"
            >
              @if (stage.key === 'fold' && cog(); as point) {
                <ui-automation-cog
                  [state]="cogState(point.state)"
                  [count]="point.count ?? ''"
                  [label]="point.title"
                />
              }
              @if (stage.key === 'gates' || stage.key === 'deploy-gates') {
                <ui-gate-shield [state]="shield(stage.steps)" [label]="stage.label" />
              }
              @if (stage.key === 'finalized') {
                <h3
                  class="m-0 text-sm"
                  [class.grayscale]="stage.state !== 'passed'"
                  [class.opacity-40]="stage.state !== 'passed'"
                  [title]="stage.label"
                  [attr.aria-label]="stage.label"
                >
                  ✅
                </h3>
              } @else {
                <h3 class="m-0 text-sm font-semibold">{{ stage.label }}</h3>
              }
              <ui-chip [label]="stageWord(stage.state)" [tone]="tone(stage.state)" />
              @if (stage.current) {
                <span class="text-xs font-semibold text-accent">now</span>
              }
            </div>
            @if (stage.note) {
              <p class="m-0 mt-0.5 px-1 text-xs text-fg-muted">{{ stage.note }}</p>
            }
            <ul class="m-0 mt-1 flex list-none flex-col gap-1 p-0">
              @for (step of stage.steps; track step.key) {
                <li
                  class="scroll-mt-24 rounded border px-2 py-1 text-sm"
                  [class]="
                    step.attention
                      ? 'border-warning-line bg-warning-soft ring-1 ring-warning-line'
                      : 'border-line-subtle'
                  "
                  [id]="anchor(step.key)"
                >
                  <div class="flex flex-wrap items-center gap-2">
                    @if (step.attention) {
                      <svg
                        viewBox="0 0 24 24"
                        class="size-4 shrink-0 text-warning-strong"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        role="img"
                        aria-label="Needs you"
                      >
                        <path d="M12 3 2.5 20h19z" />
                        <path d="M12 10v4M12 17v.01" />
                      </svg>
                    }
                    <span class="font-semibold">{{ step.label }}</span>
                    @if (step.word) {
                      <ui-chip [label]="step.word" [tone]="tone(step.state)" />
                    }
                    @if (step.deploymentRequestId; as requestId) {
                      <a
                        class="text-accent no-underline hover:underline"
                        [qitsExit]="deployment.request"
                        [exitParams]="{ slug: slug(), requestId }"
                        >the deployment</a
                      >
                    }
                    @if (step.phase === 'QA' && step.state === 'failed') {
                      <a
                        class="text-danger no-underline hover:underline"
                        [routerLink]="[]"
                        fragment="failed-tests"
                        queryParamsHandling="preserve"
                        >the failing tests</a
                      >
                    }
                    @if (step.rerunnable && step.phase) {
                      <ui-action-button [action]="rerunAction(step.phase)" />
                    }
                  </div>
                  @if (step.decision; as decision) {
                    <p class="m-0 mt-0.5 break-words text-fg-soft" data-decision>
                      {{ decision.verb }}
                      <app-agent-name [name]="decision.name" [agentId]="decision.agentId" />{{
                        decision.when
                      }}
                      {{ plain(step.detail) }}
                    </p>
                  } @else if (step.detail) {
                    <p class="m-0 mt-0.5 break-words text-fg-soft">{{ plain(step.detail) }}</p>
                  }
                  <!-- A red build: its failing tests or compiler errors (qits-4026). -->
                  @if (step.failures?.length) {
                    <ui-failure-list class="mt-1" [failures]="step.failures ?? []" />
                  }
                  @if (oneOfMany(step)) {
                    <p class="m-0 mt-0.5 text-fg-soft" data-override-reach>{{ overrideReach }}</p>
                  }
                  @if (step.checks.length) {
                    <ul class="m-0 mt-1 flex list-none flex-col gap-0.5 p-0 pl-3">
                      @for (check of step.checks; track check.name) {
                        <li class="flex flex-wrap items-center gap-2">
                          @if (isUpstreamStep(step) && check.name) {
                            <qits-rr-ref class="font-mono" [qualifiedId]="check.name" />
                          } @else {
                            <span>{{ check.name }}</span>
                          }
                          <ui-chip [label]="check.word" [tone]="tone(check.state)" />
                          @if (check.detail) {
                            <span class="text-fg-soft">{{ plain(check.detail) }}</span>
                          }
                          @if (check.overridable) {
                            <app-upstream-override
                              class="w-full"
                              [request]="request()"
                              [upstream]="check.name"
                              (moot)="mooted.set({ key: step.key, upstream: $event })"
                              (overridden)="overridden.emit($event)"
                            />
                          }
                        </li>
                      }
                    </ul>
                  }
                  @if (mooted()?.key === step.key) {
                    <p class="m-0 mt-0.5 text-warning" role="alert">
                      {{ noLongerBuilding }} ({{ mooted()?.upstream }}).
                    </p>
                  }
                  @if (upstreamKey() === step.key) {
                    @for (line of departures(); track $index) {
                      <p class="m-0 mt-0.5 text-fg-soft" data-departure>{{ line }}</p>
                    }
                  }
                  @if (refusal()?.phase === step.phase && step.phase) {
                    <p class="m-0 mt-0.5 text-warning" role="alert">
                      {{ refusal()?.message }}
                    </p>
                  }
                  @if (step.kind === 'fold') {
                    <app-release-conflict [request]="request()" />
                  }
                  @if (step.kind === 'automations' && automationRows()) {
                    @if (automations(); as read) {
                      <app-release-automations
                        class="mt-1"
                        [request]="request()"
                        [automations]="read"
                      />
                    }
                  }
                  @if (step.kind === 'approval' && requirementLines()?.length) {
                    <app-approval-requirements
                      class="mt-1"
                      [lines]="requirementLines() ?? []"
                      [project]="slug()"
                    />
                  }
                  @if (step.kind === 'approval' && step.asks) {
                    <app-release-approval class="mt-1" [request]="request()" [offer]="offer()" />
                  }
                </li>
              }
            </ul>
          </li>
        }
      </ol>
      <!-- Without an upstream-in-flight step the departures still say what happened, below. -->
      @if (!upstreamKey()) {
        @for (line of departures(); track $index) {
          <p class="m-0 mt-0.5 text-sm text-fg-soft" data-departure>{{ line }}</p>
        }
      }
    </section>
  `,
})
export class ReleaseLifecycle {
  private readonly open = inject(OPEN_RELEASE_REQUEST, { optional: true });
  private readonly rerunningPhase = qitsMutation(RERUN_PHASE);

  readonly request = input.required<ReleaseRequest>();
  /** The page's read of the fold's automations. */
  readonly automations = input<QitsResourceRef<ReleaseAutomationsAnswer> | undefined>(undefined);
  /** The project's slug, for the deployment request's page. */
  readonly slug = input.required<string>();
  /**
   * What the viewer may approve (epic qits-1038); `undefined` when it was not read, and then the
   * approval is offered as before.
   */
  readonly eligibility = input<EligibilityRead>(undefined);
  /**
   * The upstream requests that stopped holding the request while its page was open, one sentence
   * each (qits-5166), shown on the upstream-in-flight step, or below the lifecycle without one.
   */
  readonly departures = input<readonly string[]>([]);
  /** An override of the upstream named (its qualified id) was taken on this page. */
  readonly overridden = output<string>();

  /** One line per approval requirement; null when the answer names none (an older service). */
  protected readonly requirementLines = computed(() => approvalLines(this.request()));

  /** Which of Approve and Decline the viewer is offered. */
  protected readonly offer = computed(() => approvalOffer(this.request(), this.eligibility()));

  /** The rows of the fold on show; undefined until they are read, and when that failed. */
  protected readonly automationRows = computed(() => {
    const read = this.automations();
    return automationsOf(this.request(), read?.hasValue() ? read.value() : undefined);
  });

  protected readonly stages = computed(() =>
    releaseLifecycle(this.request(), this.automationRows()),
  );

  /** The automations as the cog in P1's header (as in the lightning menu). */
  protected readonly cog = computed(() =>
    lifecycleSummary(this.request(), this.automationRows()).find((point) => point.kind === 'cog'),
  );

  /** The key of the upstream-in-flight step on show; undefined when none is. */
  protected readonly upstreamKey = computed(
    () =>
      this.stages()
        .flatMap((stage) => stage.steps)
        .find(isUpstreamInFlightStep)?.key,
  );

  protected readonly isUpstreamStep = isUpstreamInFlightStep;
  protected readonly oneOfMany = overridesOneOfMany;
  protected readonly overrideReach = OVERRIDE_REACH;
  protected readonly shield = shieldOf;
  protected readonly marks = MARKS;
  protected readonly anchor = stepAnchor;
  protected readonly plain = plainText;

  protected cogState(state: StepState): AutomationCogState {
    return state === 'passed' || state === 'failed' || state === 'running' ? state : 'pending';
  }

  protected tone(state: StepState): ChipTone {
    return TONES[state];
  }

  protected rail(state: StepState): string {
    return RAIL[state];
  }

  protected stageWord(state: StepState): string {
    return state === 'not-reported' ? 'not reported' : state;
  }

  /** "the deployment": the deployment request's page in this app (qits-2322). */
  protected readonly deployment = outcomes('open-release-deployment-request', {
    request: exit('projects/:slug/deployments/requests/:requestId'),
  });

  /** An upstream override the service found moot (409), on the row of the gate it was for. */
  protected readonly mooted = signal<{ readonly key: string; readonly upstream: string } | null>(
    null,
  );
  protected readonly noLongerBuilding = NO_LONGER_BUILDING;

  /** The phase being run again. */
  private readonly rerunning = signal<string | null>(null);

  /** A rerun the service would not do, in its words, by phase. */
  protected readonly refusal = signal<{ readonly phase: string; readonly message: string } | null>(
    null,
  );

  protected rerunAction(phase: string): Action {
    return {
      label: '⟳ Run again',
      variant: 'muted',
      disabled: this.rerunning() !== null,
      callback: () => void this.rerun(phase),
    };
  }

  private async rerun(phase: string): Promise<void> {
    if (this.rerunning() !== null) return;
    this.refusal.set(null);
    this.rerunning.set(phase);
    const request = this.request();
    const outcome = await changeOutcome(
      this.rerunningPhase,
      rerunPhaseParams(addressOf(request), phase),
    );
    this.rerunning.set(null);
    if (outcome.request) {
      this.open?.put(outcome.request);
      return;
    }
    this.refusal.set({
      phase,
      message:
        outcome.status === 409
          ? (outcome.message ??
            'The service would not run that phase again. Nothing changed; the page may have gone stale under you.')
          : `That phase was not run again — ${describeRefusal(outcome.status, outcome.message)}.`,
    });
  }
}

export type { Step };

/** Above two or more Override offers: what one of them does (qits-5166). */
export const OVERRIDE_REACH =
  'An override lifts the hold for one upstream request only; the others still hold.';

/** What `releaseLifecycle` derives the stages, steps and checks from. */
const MARKS = {
  lifecycle: {
    derived: [
      'state',
      'mergedSha',
      'conflict',
      'pipeline',
      'qualityGates',
      'approvalRequired',
      'approvalState',
      'approvedByAgentId',
      'approvalRequirements',
      'version',
      'mergedToMainAt',
    ],
  },
} as const;
