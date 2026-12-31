import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  PLATFORM_ID,
} from '@angular/core';
import {
  exit,
  outcomes,
  QitsApiError,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
} from '@qits/angular';
import type { MemoryLimitDecision, MemoryLimits } from '$core/maintenance/maintenance.consumes';
import { MEMORY_LIMITS_READ } from '$core/maintenance/maintenance.operations';
import {
  byApplication,
  decisionLabel,
  decisionTone,
  decisionWhy,
  headroomClass,
  headroomLabel,
  memoryFigure,
} from '$core/maintenance/memory-limits';
import { loadState } from '$core/resources/load-state';
import { CARD } from '$ui/components/card/base-card';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import type { LoadState } from '$ui/components/spinner/spinner';
import { Stat } from '$ui/components/stat/stat';

/** No answer yet. */
const NO_LIMITS: MemoryLimits = { window: { from: '', until: '' }, decisions: [] };

/**
 * The component page's Memory card (qits-3831): for each application the repository deploys, its
 * declared memory limit, the ten-day working-set peak (the process's own memory, the daily max of
 * the container's anonymous memory, not memory.peak with its page cache, qits-4289), the headroom
 * between the two (limit − peak, and its share of the limit) and what qits-maintenance's
 * memory-limit rule decides: keep, raise to a step because of an OOM kill, a squeezed day or the
 * peak, lower after ten quiet days, or held (the newest version's 24 h of history, the node's
 * budget), with the rule's own sentence. Each card links the project's Memory page narrowed to that
 * service (`open-repository-memory:service`), and the heading links it whole
 * (`open-repository-memory:page`).
 *
 * It reads `MEMORY_LIMITS_READ` (`getMemoryLimits?repository=`), in the browser only (the server
 * render has no session). A repository that deploys nothing answers no decisions, and the card is
 * not drawn at all; neither is it for a viewer the door refuses (403), since what the repository
 * deploys is not known then and most repositories deploy nothing. Any other failure offers Retry.
 *
 * Staleness (qits-1270): the decisions follow qits-observability's daily memory table, which no
 * domain event announces, so the page's Refresh calls `reload()`.
 */
@Component({
  selector: 'app-memory-limits-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CARD, Chip, LoadFailure, QitsEntity, QitsEntityList, QitsExit, QitsField, Stat],
  host: { class: 'block', '[class.hidden]': 'hidden()' },
  template: `
    <section aria-labelledby="repository-memory" [qitsEntityList]="limits">
      <h2
        class="m-0 mb-3 flex flex-wrap items-baseline gap-x-3 text-lg font-semibold text-fg"
        id="repository-memory"
      >
        Memory
        <span
          class="text-sm font-normal text-fg-muted tabular-nums"
          [class.hidden]="!answer().window"
          [fieldOf]="answer()"
          [qitsField]="marks.window"
          data-window
          >Ten-day peak, {{ answer().window?.from }} to {{ answer().window?.until }} (UTC)</span
        >
        <a
          class="ml-auto text-sm font-normal text-accent no-underline hover:underline"
          [qitsExit]="opening.page"
          [exitParams]="{ slug: slug() }"
          [exitCurrent]="null"
          >Memory page →</a
        >
      </h2>
      <ui-load-failure
        message="This repository’s memory limits could not be read."
        [class.hidden]="state() !== 'error'"
        (retry)="limits.reload()"
      />
      <ul
        class="m-0 grid list-none grid-cols-1 gap-4 p-0 lg:grid-cols-2"
        aria-label="Memory limits"
        [class.hidden]="decisions().length === 0"
      >
        @for (decision of decisions(); track decision.application) {
          <li [qitsEntity]="decision" entityKey="application" data-application>
            <ui-base-card>
              <card-header>
                <span class="flex flex-wrap items-baseline gap-2">
                  <span
                    class="min-w-0 font-mono break-all text-fg"
                    [fieldOf]="decision"
                    qitsField="application"
                    data-name
                    >{{ decision.application }}</span
                  >
                  <ui-chip
                    [label]="label(decision)"
                    [tone]="tone(decision)"
                    [fieldOf]="decision"
                    [qitsField]="marks.decision"
                    data-decision
                  />
                </span>
              </card-header>
              <card-body>
                <div class="grid grid-cols-3 gap-2 max-sm:grid-cols-1">
                  <ui-stat label="Limit">
                    <span [fieldOf]="decision" [qitsField]="marks.limit" data-limit>{{
                      decision.current ?? '—'
                    }}</span>
                  </ui-stat>
                  <ui-stat label="Peak, 10 days">
                    <span [fieldOf]="decision" [qitsField]="marks.peak" data-peak>{{
                      figure(decision.workingSetPeakBytes)
                    }}</span>
                  </ui-stat>
                  <ui-stat label="Headroom">
                    <span
                      [class]="headroomTone(decision)"
                      [fieldOf]="decision"
                      [qitsField]="marks.headroom"
                      data-headroom
                      >{{ headroom(decision) }}</span
                    >
                  </ui-stat>
                </div>
                <p
                  class="m-0 mt-3 text-sm text-fg-soft"
                  [class.hidden]="!why(decision)"
                  [fieldOf]="decision"
                  [qitsField]="marks.why"
                  data-why
                >
                  {{ why(decision) }}
                </p>
                <p class="m-0 mt-2 flex flex-wrap items-baseline gap-x-2 text-xs text-fg-muted">
                  <span class="font-mono break-all" [fieldOf]="decision" qitsField="file">{{
                    decision.file
                  }}</span>
                  @if ((decision.oomKills ?? 0) > 0) {
                    <span aria-hidden="true">·</span>
                    <span
                      class="font-semibold text-danger-strong"
                      [fieldOf]="decision"
                      [qitsField]="marks.oomKills"
                      data-oom-kills
                      >{{ kills(decision.oomKills) }}</span
                    >
                  }
                  <span aria-hidden="true">·</span>
                  <a
                    class="text-accent no-underline hover:underline"
                    [qitsExit]="opening.service"
                    [exitParams]="{ slug: slug() }"
                    [exitQueryParams]="{ service: decision.application ?? '' }"
                    [exitCurrent]="null"
                    [fieldOf]="decision"
                    qitsField="application"
                    >Its memory →</a
                  >
                </p>
              </card-body>
            </ui-base-card>
          </li>
        }
      </ul>
    </section>
  `,
})
export class MemoryLimitsCard {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** The repository's name, as qits-maintenance's inventory names it. */
  readonly repo = input.required<string>();

  /** The open project's slug, for the link to its Memory page. */
  readonly slug = input.required<string>();

  /** The project's Memory page, whole or narrowed to one service (`?service=`). */
  protected readonly opening = outcomes('open-repository-memory', {
    page: exit('projects/:slug/observability/memory'),
    service: exit('projects/:slug/observability/memory'),
  });

  /** The marks over values a helper derives (class constants, which the rule trusts). */
  protected readonly marks = {
    window: { derived: ['window'] },
    decision: { derived: ['reason', 'proposed', 'current'] },
    limit: { derived: ['current'] },
    peak: { derived: ['workingSetPeakBytes'] },
    headroom: { derived: ['headroomBytes', 'currentBytes'] },
    why: { derived: ['reason', 'heldBecause', 'explanation'] },
    oomKills: { derived: ['oomKills'] },
  } as const;

  /** The repository's decisions, in the browser only. */
  protected readonly limits = qitsResource(MEMORY_LIMITS_READ, () => {
    const repository = this.repo();
    return this.browser && repository ? { query: { repository } } : undefined;
  });

  /** The answer, once there; no decisions before. */
  protected readonly answer = computed(
    (): MemoryLimits => (this.limits.hasValue() ? this.limits.value() : undefined) ?? NO_LIMITS,
  );

  /** The decisions, by application. */
  protected readonly decisions = computed((): readonly MemoryLimitDecision[] =>
    byApplication(this.answer().decisions ?? []),
  );

  protected readonly state = computed((): LoadState => loadState(this.limits));

  /** Whether the door refused the viewer's roles. */
  private readonly refused = computed(() => {
    if (this.limits.status() !== 'error') return false;
    const error = this.limits.error();
    return error instanceof QitsApiError && error.status === 403;
  });

  /**
   * Hidden until there is something to say: a decision, or a failure other than a refusal. A
   * repository that deploys nothing never draws the card.
   */
  protected readonly hidden = computed(() => {
    if (this.state() === 'error') return this.refused();
    return this.decisions().length === 0;
  });

  /** Reads the decisions again (no domain event says the memory table moved). */
  reload(): void {
    this.limits.reload();
  }

  protected label(decision: MemoryLimitDecision): string {
    return decisionLabel(decision);
  }

  protected tone(decision: MemoryLimitDecision) {
    return decisionTone(decision.reason);
  }

  protected why(decision: MemoryLimitDecision): string {
    return decisionWhy(decision);
  }

  protected figure(bytes: number | null | undefined): string {
    return memoryFigure(bytes);
  }

  protected headroom(decision: MemoryLimitDecision): string {
    return headroomLabel(decision);
  }

  protected headroomTone(decision: MemoryLimitDecision): string {
    return headroomClass(decision);
  }

  protected kills(count: number | null | undefined): string {
    const n = count ?? 0;
    return `${n} OOM kill${n === 1 ? '' : 's'}`;
  }
}
