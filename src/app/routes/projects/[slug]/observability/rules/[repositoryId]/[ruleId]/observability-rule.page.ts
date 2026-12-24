import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, PLATFORM_ID } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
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
import { projectRef } from '$core/events/project-ref';
import {
  aboutRule,
  comparison,
  noteRepeatsError,
  RULE_EVENTS,
  ruleReads,
  rulePoints,
  ruleStateLabel,
  ruleStateTone,
  ruleThresholds,
  ruleValue,
  thresholdText,
} from '$core/observability/metric-rules';
import { formatMetricValue } from '$core/observability/metric-series';
import type { MetricRuleDetail } from '$core/observability/observability.consumes';
import { METRIC_RULE } from '$core/observability/observability.operations';
import { refused } from '$core/observability/telemetry';
import { SelectedProject } from '$core/projects/selected-project';
import { formatInstant, formatRelativeTime } from '$core/release-requests/release-request-model';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { Chip } from '$ui/components/chip/chip';
import { LineChart } from '$ui/components/line-chart/line-chart';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/**
 * One metric rule, at `/projects/<slug>/observability/rules/<repository>/<ruleId>` (qits-3215), the
 * repository by its name, as `components/<repository>` has it (qits-4893). A detail page with no
 * sidebar entry of its own (the sidebar keeps Rules current). qits-observability links here from the
 * ISSUE it opens when the rule goes CRIT, with the project's id and the repository's id: the guards
 * replace both (`projectIdToSlug`, `repositoryIdToName`), so old links in tickets keep working.
 *
 * It reads `METRIC_RULE` (`getMetricRule`) by the repository's name and the rule's id in the path
 * and the project's slug (`project`): the state, since when and the value
 * against the thresholds; the warming-up note (its data covers less than its window), the error
 * and the note where set; the open issue, linking its work item (`open-metric-rule-issue`); the
 * definition (repository, application, metric, where, aggregation, window, thresholds and
 * direction, and the release it was read from); a line graph of the window's aggregated value over
 * time (`ui-line-chart`), WARN and CRIT drawn as lines and each point marked in its state's colour,
 * a point with no data a gap; and the state transitions, newest first as the service answers them.
 *
 * A refusal (403) is said as such, an unknown rule (404) as such, any other failure offers Retry.
 * Marks (qits-2141): the page is the rule read, the rule by its `ruleId`, each transition a row.
 *
 * Staleness (qits-1270): rule page → `RuleStateChanged` (`RULE_EVENTS`) naming this rule's
 * project, repository and id (`aboutRule`) → the rule read again (the resource's `refreshOn`). Its points
 * move without an event: Refresh reads again.
 */
@Component({
  selector: 'app-observability-rule-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Chip,
    LineChart,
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
      <app-page-layout title="Metric rule" [actions]="actions">
        <p
          class="m-0 mb-4 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
          role="alert"
          [class.hidden]="!refusal()"
        >
          Reading metric rules needs qits:admin.
        </p>
        <p
          class="m-0 px-3 py-8 text-center text-sm text-fg-muted"
          [class.hidden]="!missing()"
          data-missing
        >
          No rule <span class="font-mono text-fg">{{ ruleId() }}</span> is declared by that
          repository: its release may have removed it.
        </p>
        <ui-load-failure
          message="This metric rule could not be read."
          [class.hidden]="state() !== 'error' || refusal() || missing()"
          (retry)="read.reload()"
        />
        <ui-spinner [state]="state()" class="min-h-32" [class.hidden]="state() === 'error'">
          @if (rule(); as rule) {
            <article
              class="flex flex-col gap-5"
              [qitsEntity]="rule"
              entityKey="ruleId"
              [entitySource]="read"
            >
              <header class="flex flex-col gap-2">
                <h2
                  class="m-0 text-lg font-semibold break-words text-fg"
                  [fieldOf]="rule"
                  [qitsField]="marks.title"
                >
                  {{ rule.description || rule.ruleId }}
                </h2>
                <div class="flex flex-wrap items-center gap-2 text-sm">
                  <ui-chip
                    [label]="stateLabel(rule.state)"
                    [tone]="stateTone(rule.state)"
                    [fieldOf]="rule"
                    [qitsField]="{ derived: ['state'] }"
                    data-state
                  />
                  <span
                    class="text-fg-muted"
                    [title]="instant(rule.since)"
                    [fieldOf]="rule"
                    [qitsField]="{ derived: ['since'] }"
                    >since {{ ago(rule.since) }}</span
                  >
                  <span aria-hidden="true" class="text-fg-muted">·</span>
                  <span
                    class="font-mono font-semibold text-fg tabular-nums"
                    [fieldOf]="rule"
                    [qitsField]="{ derived: ['value'] }"
                    data-value
                    >{{ value(rule.value) }}</span
                  >
                  <span
                    class="font-mono text-xs text-fg-muted"
                    [fieldOf]="rule"
                    [qitsField]="marks.thresholds"
                    data-thresholds
                    >{{ thresholds(rule) }}</span
                  >
                </div>
                @if (rule.warmingUp) {
                  <p
                    class="m-0 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
                    [fieldOf]="rule"
                    [qitsField]="marks.warmingUp"
                    data-warming-up
                  >
                    Warming up: the data covers less than the rule’s {{ rule.window }} window{{
                      rule.coveredFrom ? ', from ' + instant(rule.coveredFrom) : ''
                    }}. The value is computed on what is there.
                  </p>
                }
                @if (rule.error) {
                  <p
                    class="m-0 text-sm break-words text-danger"
                    role="status"
                    [fieldOf]="rule"
                    qitsField="error"
                    data-error
                  >
                    {{ rule.error }}
                  </p>
                }
                @if (rule.note && !repeats(rule)) {
                  <p
                    class="m-0 text-sm break-words text-fg-soft"
                    [fieldOf]="rule"
                    qitsField="note"
                    data-note
                  >
                    {{ rule.note }}
                  </p>
                }
                @if (rule.openIssue) {
                  <p class="m-0 text-sm text-fg">
                    Open issue
                    <a
                      class="font-mono font-semibold text-accent no-underline hover:underline"
                      [qitsExit]="issuing.issue"
                      [exitParams]="{ slug: slug(), id: rule.openIssue }"
                      [fieldOf]="rule"
                      qitsField="openIssue"
                      data-open-issue
                      >{{ rule.openIssue }}</a
                    >
                  </p>
                }
              </header>

              <section aria-label="Value over time" class="flex flex-col gap-1">
                <h3 class="m-0 text-sm font-semibold">Value over time</h3>
                <ui-line-chart
                  [label]="rule.description || rule.ruleId || 'Rule'"
                  [points]="points()"
                  [thresholds]="lines()"
                  [formatValue]="formatValue"
                  [fieldOf]="readValue()"
                  [qitsField]="marks.chart"
                  data-chart
                />
                <p class="m-0 text-xs text-fg-muted" [fieldOf]="rule" [qitsField]="marks.reads">
                  {{ reads(rule) }}, one point per evaluation; a gap is a point with no data.
                </p>
              </section>

              <section aria-label="Definition">
                <h3 class="mt-0 mb-1 text-sm font-semibold">Definition</h3>
                <dl class="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
                  <dt class="text-fg-muted">Repository</dt>
                  <dd class="m-0 text-fg" [fieldOf]="rule" qitsField="repoName">
                    {{ rule.repoName || '—' }}
                  </dd>
                  <dt class="text-fg-muted">Application</dt>
                  <dd class="m-0 font-mono text-fg" [fieldOf]="rule" qitsField="application">
                    {{ rule.application || 'none: the repository deploys nothing' }}
                  </dd>
                  <dt class="text-fg-muted">Rule</dt>
                  <dd class="m-0 font-mono text-fg" [fieldOf]="rule" qitsField="ruleId">
                    {{ rule.ruleId }}
                  </dd>
                  <dt class="text-fg-muted">Metric</dt>
                  <dd class="m-0 font-mono break-all text-fg" [fieldOf]="rule" qitsField="metric">
                    {{ rule.metric }}
                  </dd>
                  <dt class="text-fg-muted">Where</dt>
                  <dd
                    class="m-0 font-mono break-all text-fg"
                    [fieldOf]="rule"
                    [qitsField]="{ derived: ['where'] }"
                    data-where
                  >
                    {{ where(rule.where) }}
                  </dd>
                  <dt class="text-fg-muted">Aggregation</dt>
                  <dd
                    class="m-0 font-mono text-fg"
                    [fieldOf]="rule"
                    [qitsField]="{ derived: ['aggregation', 'window'] }"
                  >
                    {{ rule.aggregation }} over {{ rule.window }}
                  </dd>
                  <dt class="text-fg-muted">Thresholds</dt>
                  <dd class="m-0 font-mono text-fg" [fieldOf]="rule" [qitsField]="marks.thresholds">
                    {{ thresholds(rule) }} ({{ direction(rule.direction) }})
                  </dd>
                  <dt class="text-fg-muted">Released</dt>
                  <dd
                    class="m-0 font-mono text-fg"
                    [fieldOf]="rule"
                    [qitsField]="{ derived: ['version', 'commitSha'] }"
                  >
                    {{ rule.version || '—' }}
                    <span class="text-fg-muted">{{ rule.commitSha }}</span>
                  </dd>
                </dl>
                <p class="m-0 mt-2 text-xs text-fg-muted">
                  Declared in the repository’s
                  <code class="font-mono">.config/qits/observability.yml</code> and read at its
                  release; change it there.
                </p>
              </section>

              <section aria-label="Transitions" [qitsEntityList]="read">
                <h3 class="mt-0 mb-1 text-sm font-semibold">Transitions</h3>
                <p
                  class="m-0 text-sm text-fg-muted"
                  [class.hidden]="transitions().length > 0"
                  [fieldOf]="readValue()"
                  [qitsField]="{ derived: ['transitions'] }"
                >
                  The rule has not changed state.
                </p>
                <ol
                  class="m-0 flex list-none flex-col divide-y divide-line rounded-md border border-line bg-surface p-0"
                  [class.hidden]="transitions().length === 0"
                >
                  @for (transition of transitions(); track $index) {
                    <li
                      class="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5 text-sm"
                      [fieldOf]="transition"
                      [qitsField]="marks.transition"
                      data-transition
                    >
                      <span class="text-xs text-fg-muted" [title]="instant(transition.at)">{{
                        instant(transition.at)
                      }}</span>
                      <ui-chip
                        [label]="transition.from ? stateLabel(transition.from) : 'new'"
                        [tone]="stateTone(transition.from)"
                      />
                      <span aria-hidden="true" class="text-fg-muted">→</span>
                      <ui-chip
                        [label]="stateLabel(transition.to)"
                        [tone]="stateTone(transition.to)"
                      />
                      <span class="font-mono text-xs text-fg tabular-nums">{{
                        value(transition.value)
                      }}</span>
                    </li>
                  }
                </ol>
              </section>
            </article>
          }
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class ObservabilityRulePage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly route = inject(ActivatedRoute);
  private readonly selected = inject(SelectedProject);

  protected readonly stateLabel = ruleStateLabel;
  protected readonly stateTone = ruleStateTone;
  protected readonly reads = ruleReads;
  protected readonly value = ruleValue;
  protected readonly thresholds = thresholdText;
  protected readonly repeats = noteRepeatsError;
  protected readonly instant = formatInstant;
  protected readonly marks = MARKS;
  protected readonly formatValue = (value: number) => formatMetricValue(value, undefined);

  private readonly paramMap = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });

  /** The repository's name (its id only where the guard could not find the name). */
  protected readonly repository = computed(() => this.paramMap().get('repositoryId') ?? '');
  protected readonly ruleId = computed(() => this.paramMap().get('ruleId') ?? '');

  protected readonly slug = computed(() => this.selected.slug() ?? '');

  /** The rule, by its project, repository and id, in the browser only; read again when it changes. */
  protected readonly read = qitsResource(
    METRIC_RULE,
    () => {
      const project = this.slug();
      const repositoryId = this.repository();
      const ruleId = this.ruleId();
      if (!this.browser || !project || !repositoryId || !ruleId) return undefined;
      return { path: { repositoryId, ruleId }, query: { project } };
    },
    {
      refreshOn: {
        names: RULE_EVENTS,
        when: (event) =>
          aboutRule(
            event,
            projectRef(this.selected.project()?.id, this.slug()),
            this.rule()?.repoName ?? this.repository(),
            this.ruleId(),
          ),
      },
    },
  );

  protected readonly readValue = computed((): MetricRuleDetail =>
    this.read.hasValue() ? (this.read.value() ?? {}) : {},
  );

  protected readonly rule = computed(() => this.readValue().rule);

  protected readonly transitions = computed(() => this.readValue().transitions ?? []);

  /** The window's points as the chart's, each marked by its state. */
  protected readonly points = computed(() => rulePoints(this.readValue().points));

  /** WARN and CRIT, each drawn where the rule has it. */
  protected readonly lines = computed(() => ruleThresholds(this.rule() ?? {}));

  protected readonly state = computed((): LoadState => loadState(this.read));

  protected readonly refusal = computed(() => refused(this.read));

  /** Whether the read answered that no such rule exists. */
  protected readonly missing = computed(() => {
    if (this.read.status() !== 'error') return false;
    const error = this.read.error();
    return error instanceof QitsApiError && error.status === 404;
  });

  /** The rule's open issue: its work item's page (qits-3215), a declared exit (epic qits-2000). */
  protected readonly issuing = outcomes('open-metric-rule-issue', {
    issue: exit('projects/:slug/work/detail/:id'),
  });

  /** Refresh: the points move without an event (qits-1270), so it reads the rule again. */
  protected readonly actions: readonly Action[] = [
    { label: 'Refresh', variant: 'muted', callback: () => this.read.reload() },
  ];

  protected ago(iso: string | undefined): string {
    return formatRelativeTime(iso);
  }

  /** The `where` matches as `k=v, k=v`, or `every series of the metric` when there is none. */
  protected where(where: Readonly<Record<string, string>> | undefined): string {
    const pairs = Object.entries(where ?? {});
    return pairs.length
      ? pairs.map(([key, value]) => `${key}=${value}`).join(', ')
      : 'every series of the metric';
  }

  /** The direction in words: `bad above` (the default) or `bad below`. */
  protected direction(direction: string | undefined): string {
    return comparison(direction) === '<' ? 'bad below' : 'bad above';
  }
}

/** The marks of what the page computes from its rule. */
const MARKS = {
  title: { derived: ['description', 'ruleId'] },
  reads: { derived: ['aggregation', 'metric', 'window'] },
  thresholds: { derived: ['warn', 'crit', 'direction'] },
  warmingUp: { derived: ['warmingUp', 'coveredFrom', 'window'] },
  chart: { derived: ['points', 'rule'] },
  transition: { derived: ['at', 'from', 'to', 'value'] },
} as const;
