import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, PLATFORM_ID } from '@angular/core';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
} from '@qits/angular';
import { projectRef } from '$core/events/project-ref';
import {
  aboutProjectRules,
  byStateOrder,
  noteRepeatsError,
  RULE_EVENTS,
  ruleReads,
  ruleStateLabel,
  ruleStateTone,
  ruleValue,
  thresholdText,
} from '$core/observability/metric-rules';
import type { MetricRules } from '$core/observability/observability.consumes';
import { METRIC_RULES } from '$core/observability/observability.operations';
import { refused } from '$core/observability/telemetry';
import { SelectedProject } from '$core/projects/selected-project';
import { formatInstant, formatRelativeTime } from '$core/release-requests/release-request-model';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/**
 * The Observability section's Rules page and landing, at `/projects/<slug>/observability/rules`
 * (qits-3215): the project's metric rules with their states, what is not OK on top.
 *
 * A rule is declared in a repository's `.config/qits/observability.yml` and read by
 * qits-observability at the repository's release; it turns one metric of the repository's deployed
 * application into a state (OK, WARN, CRIT, NO_DATA, INVALID). The page reads `METRIC_RULES`
 * (`listMetricRules`) by the open project's slug (`project`), and lists them worst first (CRIT, WARN,
 * NO_DATA, INVALID, then OK: the service's order, kept by `byStateOrder`). A row: the state, the
 * description, the repository and rule id, the value against the thresholds in the rule's direction
 * (`warn > 0.5 · crit > 1`), what it reads (`p95 of http.server.request.duration over 5m`), since
 * when it is in its state, and, where set, that it is still warming up (its data covers less than
 * its window), its error (an INVALID rule's) and its note (`repository deploys nothing`) and its open
 * issue. A row opens the rule's page (`open-metric-rule`), addressed by the repository's name and the
 * rule's id, which are its key in the list too: every rule here is the open project's.
 *
 * The read runs in the browser only (the server has no session), through `qitsResource`, once the
 * project list names the open project's id. A refusal (403: only `qits:admin`, `qits:admin-agent`,
 * `qits:desk-admin` and `qits:agent` may read observability) is said as such; any other failure
 * offers Retry; a project with no rule is told where rules are declared. Marks (qits-2141): the
 * list is the rules read, each row a rule by its `ruleId`.
 *
 * Staleness (qits-1270): Rules page → `RuleStateChanged` (`RULE_EVENTS`) whose `projectId` is the
 * open project (`aboutProjectRules`) → the rules read again (the resource's `refreshOn`). A rule
 * added or removed by a release announces nothing: Refresh reads again.
 */
@Component({
  selector: 'app-observability-rules-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Chip,
    LoadFailure,
    PageLayoutComponent,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Rules" [actions]="actions">
        <p class="mt-0 mb-4 text-sm text-fg-soft">
          The project’s metric rules, each turning a metric of a deployed application into a state.
          What is not OK comes first.
        </p>
        <p
          class="m-0 mb-4 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
          role="alert"
          [class.hidden]="!refusal()"
        >
          Reading metric rules needs qits:admin.
        </p>

        <section aria-label="Metric rules" [class.hidden]="refusal()">
          <ui-load-failure
            message="The metric rules could not be read."
            [class.hidden]="rulesState() !== 'error' || refusal()"
            (retry)="rules.reload()"
          />
          <ui-spinner
            [state]="rulesState()"
            class="min-h-32"
            [class.hidden]="rulesState() === 'error'"
          >
            <ol
              class="m-0 flex list-none flex-col divide-y divide-line rounded-md border border-line bg-surface p-0"
              [class.hidden]="rows().length === 0"
              [qitsEntityList]="rules"
            >
              @for (rule of rows(); track rule.repoName + '/' + rule.ruleId) {
                <li
                  class="text-sm"
                  [qitsEntity]="rule"
                  entityKey="ruleId"
                  [attr.aria-label]="rule.description || rule.ruleId"
                  data-rule
                >
                  <a
                    class="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 gap-y-1 px-3 py-2 text-fg no-underline hover:bg-surface-muted"
                    [qitsExit]="opening.rule"
                    [exitParams]="{
                      slug: slug(),
                      repositoryId: rule.repoName ?? '',
                      ruleId: rule.ruleId ?? '',
                    }"
                  >
                    <ui-chip
                      class="self-start"
                      [label]="stateLabel(rule.state)"
                      [tone]="stateTone(rule.state)"
                      [fieldOf]="rule"
                      [qitsField]="{ derived: ['state'] }"
                      data-state
                    />
                    <span class="flex min-w-0 flex-col gap-0.5">
                      <span
                        class="min-w-0 font-semibold break-words text-accent"
                        [fieldOf]="rule"
                        [qitsField]="marks.title"
                        >{{ rule.description || rule.ruleId }}</span
                      >
                      <span class="flex min-w-0 flex-wrap gap-x-2 text-xs text-fg-muted">
                        <span
                          class="font-semibold text-fg-soft"
                          [fieldOf]="rule"
                          qitsField="repoName"
                          >{{ rule.repoName }}</span
                        >
                        <span aria-hidden="true">·</span>
                        <span class="font-mono" [fieldOf]="rule" qitsField="ruleId">{{
                          rule.ruleId
                        }}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          class="font-mono break-all"
                          [fieldOf]="rule"
                          [qitsField]="marks.reads"
                          >{{ reads(rule) }}</span
                        >
                      </span>
                      @if (rule.warmingUp) {
                        <span
                          class="text-xs text-fg-muted"
                          [fieldOf]="rule"
                          [qitsField]="marks.warmingUp"
                          data-warming-up
                          >Warming up: its data covers less than its window
                          {{
                            rule.coveredFrom ? '(from ' + instant(rule.coveredFrom) + ')' : ''
                          }}.</span
                        >
                      }
                      @if (rule.error) {
                        <span
                          class="text-xs break-words text-danger"
                          [fieldOf]="rule"
                          qitsField="error"
                          data-error
                          >{{ rule.error }}</span
                        >
                      }
                      @if (rule.note && !repeats(rule)) {
                        <span
                          class="text-xs break-words text-fg-soft"
                          [fieldOf]="rule"
                          qitsField="note"
                          data-note
                          >{{ rule.note }}</span
                        >
                      }
                    </span>
                    <span class="flex flex-col items-end gap-0.5 text-right">
                      <span
                        class="font-mono font-semibold whitespace-nowrap text-fg tabular-nums"
                        [fieldOf]="rule"
                        [qitsField]="{ derived: ['value'] }"
                        data-value
                        >{{ value(rule.value) }}</span
                      >
                      <span
                        class="font-mono text-xs whitespace-nowrap text-fg-muted"
                        [fieldOf]="rule"
                        [qitsField]="marks.thresholds"
                        data-thresholds
                        >{{ thresholds(rule) }}</span
                      >
                      <span
                        class="text-xs whitespace-nowrap text-fg-muted"
                        [title]="instant(rule.since)"
                        [fieldOf]="rule"
                        [qitsField]="{ derived: ['since'] }"
                        >since {{ ago(rule.since) }}</span
                      >
                      @if (rule.openIssue) {
                        <span
                          class="font-mono text-xs font-semibold whitespace-nowrap text-danger-strong"
                          [fieldOf]="rule"
                          qitsField="openIssue"
                          data-open-issue
                          >issue {{ rule.openIssue }}</span
                        >
                      }
                    </span>
                  </a>
                </li>
              }
            </ol>
            <div
              class="m-0 px-3 py-8 text-center text-sm text-fg-muted"
              [class]="rulesState() === 'loaded' && rows().length === 0 ? 'block' : 'hidden'"
              [qitsEntityList]="rules"
              [fieldOf]="rulesValue()"
              [qitsField]="{ derived: ['rules'] }"
              data-no-rules
            >
              <p class="m-0">This project has no metric rules.</p>
              <p class="m-0 mt-1">
                A rule is declared in a repository’s
                <code class="font-mono text-fg">.config/qits/observability.yml</code> and read when
                the repository is released.
              </p>
            </div>
          </ui-spinner>
        </section>
      </app-page-layout>
    </div>
  `,
})
export class ObservabilityRulesPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly selected = inject(SelectedProject);

  protected readonly stateLabel = ruleStateLabel;
  protected readonly stateTone = ruleStateTone;
  protected readonly reads = ruleReads;
  protected readonly value = ruleValue;
  protected readonly thresholds = thresholdText;
  protected readonly repeats = noteRepeatsError;
  protected readonly instant = formatInstant;
  protected readonly marks = MARKS;

  protected readonly slug = computed(() => this.selected.slug() ?? '');

  /**
   * The open project's rules, by its slug, in the browser only, once the list names the project;
   * read again on a rule of the project changing state.
   */
  protected readonly rules = qitsResource(
    METRIC_RULES,
    () => {
      if (!this.browser || !this.selected.project()) return undefined;
      return { query: { project: this.slug() } };
    },
    {
      refreshOn: {
        names: RULE_EVENTS,
        when: (event) =>
          aboutProjectRules(event, projectRef(this.selected.project()?.id, this.slug())),
      },
    },
  );

  protected readonly rulesValue = computed((): MetricRules =>
    this.rules.hasValue() ? (this.rules.value() ?? {}) : {},
  );

  /** The rules, worst state first. */
  protected readonly rows = computed(() => byStateOrder(this.rulesValue().rules ?? []));

  /** The read's state; the project list's own until it names the open project. */
  protected readonly rulesState = computed((): LoadState => {
    const list = this.selected.listState();
    if (list !== 'loaded') return list;
    if (!this.selected.project()) return 'error';
    return loadState(this.rules);
  });

  protected readonly refusal = computed(() => refused(this.rules));

  /** A row: its rule's page (qits-3215), a declared exit (epic qits-2000). */
  protected readonly opening = outcomes('open-metric-rule', {
    rule: exit('projects/:slug/observability/rules/:repositoryId/:ruleId'),
  });

  /** Refresh: no domain event follows the rules here (qits-1270), so it reads them again. */
  protected readonly actions: readonly Action[] = [
    { label: 'Refresh', variant: 'muted', callback: () => this.rules.reload() },
  ];

  protected ago(iso: string | undefined): string {
    return formatRelativeTime(iso);
  }
}

/** The marks of what a row computes from its rule. */
const MARKS = {
  title: { derived: ['description', 'ruleId'] },
  reads: { derived: ['aggregation', 'metric', 'window'] },
  thresholds: { derived: ['warn', 'crit', 'direction'] },
  warmingUp: { derived: ['warmingUp', 'coveredFrom'] },
} as const;
