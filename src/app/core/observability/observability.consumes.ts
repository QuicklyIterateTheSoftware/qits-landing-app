import type {
  DismissErrorIssueResponses,
  GetContainerUsageResponses,
  GetErrorIssueResponses,
  GetMemoryReportResponses,
  GetMetricRuleResponses,
  GetTelemetryStoreResponses,
  GetTelemetryTraceResponses,
  ListErrorIssuesResponses,
  ListMetricRulesResponses,
  ListTelemetryMetricSeriesResponses,
  ListTelemetryMetricsResponses,
  ListTelemetrySourcesResponses,
  ListTelemetryTracesResponses,
  SearchTelemetryLogsResponses,
} from '../../api/observability';
import type { Consumed } from '@qits/angular';

/**
 * What the Observability section reads from qits-observability's telemetry buffer (qits-2313). Each
 * operation in `observability.operations.ts` passes its list to `consume(...)`, so it cannot read
 * any other field, and `observability.operations.pact.spec.ts` passes the same list as `consumes`.
 * To read another field, add it here.
 */

/**
 * `listTelemetrySources`: the source picker's rows, each with its counts and its reach, and the
 * names of the services that reported into it (the Traces page's service lens, qits-2342).
 */
export const LIST_TELEMETRY_SOURCES = [
  'sources[].key',
  'sources[].kind',
  'sources[].label',
  'sources[].services[].name',
  'sources[].logs',
  'sources[].spans',
  'sources[].metricSeries',
  'sources[].oldestReceivedAt',
] as const;

/**
 * `searchTelemetryLogs`: each line's time, level, body, the service that wrote it and the resource
 * attributes it shows `service.version` from and its own attributes, whose
 * `qits.error.fingerprint` links its error issue (qits-2538; both read whole: a key with a dot in
 * it is not a consumed path), its trace id and the source it lives in (its trace's page is read at that source,
 * qits-2535), and whether the buffer held more than the answer.
 */
export const SEARCH_TELEMETRY_LOGS = [
  'logs[].epochNanos',
  'logs[].severityText',
  'logs[].body',
  'logs[].serviceName',
  'logs[].traceId',
  'logs[].source',
  'logs[].resourceAttributes',
  'logs[].attributes',
  'truncated',
] as const;

/**
 * `listErrorIssues` (qits-2538): each stored issue's fingerprint (the issue page's address), state,
 * service, exception type, location and message (its title), when it was last seen, how often it
 * occurred and how often it regressed; and whether the answer left some out.
 */
export const ERROR_ISSUE_ROWS = [
  'issues[].fingerprint',
  'issues[].state',
  'issues[].serviceName',
  'issues[].exceptionType',
  'issues[].location',
  'issues[].message',
  'issues[].lastSeen',
  'issues[].occurrences',
  'issues[].regressions',
  'total',
  'truncated',
] as const;

/**
 * `getErrorIssue` (qits-2538): the row's fields, plus where and when (the first seen instant and
 * the first and last versions), the sample message, stack trace and trace id, and the hourly
 * occurrence counts the chart draws.
 */
export const ERROR_ISSUE_DETAIL = [
  'fingerprint',
  'state',
  'serviceName',
  'exceptionType',
  'location',
  'message',
  'lastSeen',
  'occurrences',
  'regressions',
  'firstSeen',
  'firstVersion',
  'lastVersion',
  'sampleMessage',
  'sampleStacktrace',
  'sampleTraceId',
  'hourly[].hour',
  'hourly[].count',
] as const;

/**
 * `dismissErrorIssue` (qits-2538): the dismissed issue's state, which the issue page shows in
 * place of the one it read.
 */
export const DISMISSED_ERROR_ISSUE = ['fingerprint', 'state'] as const;

/**
 * `listTelemetryMetrics` (qits-2340): one latest point per series, each with its metric's name,
 * description, unit and type, its value, when it was stamped, the service that reported it and its
 * attributes (read whole: the series' identity beside the name, keyed with dots), and the `qits.*`
 * metadata its sender declared (read whole, qits-4269: `qits.chart` and `qits.chart.levels` draw it
 * as a drill-down pie; `metric-metadata.ts`).
 */
export const LIST_TELEMETRY_METRICS = [
  'metrics[].name',
  'metrics[].description',
  'metrics[].unit',
  'metrics[].type',
  'metrics[].value',
  'metrics[].epochNanos',
  'metrics[].serviceName',
  'metrics[].attributes',
  'metrics[].metadata',
] as const;

/**
 * `listTelemetryMetricSeries` (qits-3215): the points the buffer keeps of each series of one metric
 * name, oldest first, for the Metrics page's history graph: each series' name, unit, type and
 * temporality (which say how it is graphed: a cumulative counter as its rate, a delta counter per
 * point, a histogram as its mean), the service and its attributes (read whole, keys with dots), and
 * each point's stamp, value (a histogram's mean) and count (a histogram's).
 */
export const LIST_TELEMETRY_METRIC_SERIES = [
  'series[].name',
  'series[].unit',
  'series[].type',
  'series[].temporality',
  'series[].serviceName',
  'series[].attributes',
  'series[].points[].epochNanos',
  'series[].points[].value',
  'series[].points[].count',
] as const;

/**
 * `listMetricRules` (qits-3215): each rule of the project as the Rules page lists it: its
 * repository's name and rule id (the rule page's address), what it reads (metric,
 * aggregation, window), its thresholds and direction, its state, since when, its value, whether it
 * is still warming up and from when its data covers the window, its error and note, and its open
 * issue.
 */
export const METRIC_RULE_ROWS = [
  'rules[].repoName',
  'rules[].ruleId',
  'rules[].description',
  'rules[].metric',
  'rules[].aggregation',
  'rules[].window',
  'rules[].warn',
  'rules[].crit',
  'rules[].direction',
  'rules[].state',
  'rules[].since',
  'rules[].value',
  'rules[].warmingUp',
  'rules[].coveredFrom',
  'rules[].error',
  'rules[].note',
  'rules[].openIssue',
] as const;

/**
 * `getMetricRule` (qits-3215): the rule's row as the list carries it, plus the application it reads,
 * its `where` (read whole: attribute keys with dots) and the release it was read from (version and
 * commit); its state transitions (when, from, to, at what value) and the window's aggregated
 * points (when, value, state) the graph draws.
 */
export const METRIC_RULE_DETAIL = [
  'rule.repoName',
  'rule.application',
  'rule.ruleId',
  'rule.description',
  'rule.metric',
  'rule.where',
  'rule.aggregation',
  'rule.window',
  'rule.warn',
  'rule.crit',
  'rule.direction',
  'rule.state',
  'rule.since',
  'rule.value',
  'rule.warmingUp',
  'rule.coveredFrom',
  'rule.error',
  'rule.note',
  'rule.version',
  'rule.commitSha',
  'rule.openIssue',
  'transitions[].at',
  'transitions[].from',
  'transitions[].to',
  'transitions[].value',
  'points[].at',
  'points[].value',
  'points[].state',
] as const;

/**
 * `getTelemetryTrace` (qits-2343): every span of the trace with what the waterfall and the span
 * detail show (its id and parent, service, scope, name, kind, start, duration, status and status
 * message, its attributes, events and resource attributes, each read whole: keys with dots, an
 * event's `exception` flag, name, time and attributes), and each correlated log's time, level,
 * body and span id.
 */
export const GET_TELEMETRY_TRACE = [
  'trace.spans[].spanId',
  'trace.spans[].parentSpanId',
  'trace.spans[].serviceName',
  'trace.spans[].scopeName',
  'trace.spans[].name',
  'trace.spans[].kind',
  'trace.spans[].startEpochNanos',
  'trace.spans[].durationMs',
  'trace.spans[].status',
  'trace.spans[].statusMessage',
  'trace.spans[].attributes',
  'trace.spans[].events',
  'trace.spans[].resourceAttributes',
  'trace.logs[].epochNanos',
  'trace.logs[].severityText',
  'trace.logs[].body',
  'trace.logs[].spanId',
] as const;

/**
 * `getTelemetryStore` (qits-2343): how many spans the buffer has evicted, which alone lets the
 * trace page offer eviction as the reason a trace answered no spans.
 */
export const GET_TELEMETRY_STORE = ['evictedSpans'] as const;

/**
 * `listTelemetryTraces` (qits-2342): each trace's id, its root span's name, service and route, the
 * services it touched, its start, duration and span count, how many of its spans are errors,
 * whether any recorded an exception and whether its root is missing from the buffer; and how many
 * traces matched and whether the answer left some out.
 */
export const LIST_TELEMETRY_TRACES = [
  'traces[].traceId',
  'traces[].rootName',
  'traces[].rootService',
  'traces[].rootRoute',
  'traces[].services',
  'traces[].startEpochNanos',
  'traces[].durationMs',
  'traces[].spanCount',
  'traces[].errorSpanCount',
  'traces[].hasException',
  'traces[].rootMissing',
  'total',
  'truncated',
] as const;

/**
 * `getMemoryReport` (qits-3830): the window (its days, first and last UTC day), and per service its
 * newest limit, its peak anon memory over the window (`workingSetPeakBytes`, which the page judges
 * the limit on, qits-4289; null for days before the table kept it), its cgroup peak (which includes
 * the page cache) and the day of it, its OOM kills and limit hits, and per deployed version the same
 * with the first and last day it ran. The per-day list is not read.
 */
export const GET_MEMORY_REPORT = [
  'days',
  'from',
  'until',
  'services[].service',
  'services[].peakBytes',
  'services[].workingSetPeakBytes',
  'services[].limitBytes',
  'services[].oomKills',
  'services[].limitHits',
  'services[].peakDay',
  'services[].versions[].version',
  'services[].versions[].peakBytes',
  'services[].versions[].workingSetPeakBytes',
  'services[].versions[].limitBytes',
  'services[].versions[].oomKills',
  'services[].versions[].limitHits',
  'services[].versions[].firstDay',
  'services[].versions[].lastDay',
] as const;

/**
 * `getContainerUsage` (nodes-146): what the containers of one owner use now, added up, and each of
 * them. `running` counts those that run and were read within five minutes; an amount that is null
 * is not known.
 */
export const GET_CONTAINER_USAGE = [
  'measuredAt',
  'deploymentsOnly',
  'owners[].kind',
  'owners[].id',
  'owners[].use.running',
  'owners[].use.silent',
  'owners[].use.workingSetBytes',
  'owners[].use.usageBytes',
  'owners[].use.limitBytes',
  'owners[].use.workingSetPeakBytes',
  'owners[].use.oomKills',
  'owners[].use.limitHits',
  'owners[].use.cpuCores',
  'owners[].use.diskReadBytes',
  'owners[].use.diskWriteBytes',
  'owners[].versions[].version',
  'owners[].versions[].use.running',
  'owners[].versions[].use.silent',
  'owners[].versions[].use.workingSetBytes',
  'owners[].versions[].use.usageBytes',
  'owners[].versions[].use.limitBytes',
  'owners[].versions[].use.workingSetPeakBytes',
  'owners[].versions[].use.oomKills',
  'owners[].versions[].use.limitHits',
  'owners[].versions[].use.cpuCores',
  'owners[].versions[].use.diskReadBytes',
  'owners[].versions[].use.diskWriteBytes',
  'owners[].containers[].id',
  'owners[].containers[].name',
  'owners[].containers[].node',
  'owners[].containers[].version',
  'owners[].containers[].state',
  'owners[].containers[].seenAt',
  'owners[].containers[].use.workingSetBytes',
  'owners[].containers[].use.limitBytes',
  'owners[].containers[].use.workingSetPeakBytes',
  'owners[].containers[].use.oomKills',
  'owners[].containers[].use.cpuCores',
  'owners[].containers[].use.diskReadBytes',
  'owners[].containers[].use.diskWriteBytes',
] as const;

/**
 * `T` with every field optional, at any depth; a map (`attributes`) stays as it is. The shaping
 * functions and the pages take an answer this way, so that they hold for a part of one: an answer
 * that is not read yet, or the few fields a function shapes.
 */
type Partly<T> = T extends readonly (infer Item)[]
  ? Partly<Item>[]
  : T extends object
    ? string extends keyof T
      ? T
      : { [Key in keyof T]?: Partly<T[Key]> }
    : T;

/** The buffer's sources, cut to what the picker reads. */
export type TelemetrySources = Partly<
  Consumed<ListTelemetrySourcesResponses[200], typeof LIST_TELEMETRY_SOURCES>
>;

/** One telemetry source, cut to what the picker reads. */
export type TelemetrySourceRow = NonNullable<TelemetrySources['sources']>[number];

/** The buffered log lines, cut to what the logs page reads. */
export type TelemetryLogs = Partly<
  Consumed<SearchTelemetryLogsResponses[200], typeof SEARCH_TELEMETRY_LOGS>
>;

/** One log line, cut to what the logs page reads. */
export type TelemetryLogLine = NonNullable<TelemetryLogs['logs']>[number];

/** The stored error issues, cut to what the Errors page reads. */
export type ErrorIssues = Partly<Consumed<ListErrorIssuesResponses[200], typeof ERROR_ISSUE_ROWS>>;

/** One stored error issue, as a row of the Errors page. */
export type ErrorIssueRow = NonNullable<ErrorIssues['issues']>[number];

/** One stored error issue, cut to what the issue page reads. */
export type ErrorIssueDetail = Partly<
  Consumed<GetErrorIssueResponses[200], typeof ERROR_ISSUE_DETAIL>
>;

/** One hour of an issue's occurrences. */
export type ErrorIssueHour = NonNullable<ErrorIssueDetail['hourly']>[number];

/** A dismissed issue, cut to what the issue page reads of it. */
export type DismissedErrorIssue = Partly<
  Consumed<DismissErrorIssueResponses[200], typeof DISMISSED_ERROR_ISSUE>
>;

/** A source's metric series, cut to what the metrics page reads. */
export type TelemetryMetrics = Partly<
  Consumed<ListTelemetryMetricsResponses[200], typeof LIST_TELEMETRY_METRICS>
>;

/** One metric series at its latest point. */
export type TelemetryMetricPoint = NonNullable<TelemetryMetrics['metrics']>[number];

/** A source's traces, cut to what the traces page reads. */
export type TelemetryTraces = Partly<
  Consumed<ListTelemetryTracesResponses[200], typeof LIST_TELEMETRY_TRACES>
>;

/** One trace's summary. */
export type TelemetryTraceSummary = NonNullable<TelemetryTraces['traces']>[number];

/** A trace, cut to what the trace page reads. */
export type TelemetryTrace = Partly<
  Consumed<GetTelemetryTraceResponses[200], typeof GET_TELEMETRY_TRACE>
>;

/** One span of a trace. */
export type TelemetryTraceSpan = NonNullable<NonNullable<TelemetryTrace['trace']>['spans']>[number];

/** One log line correlated to a trace. */
export type TelemetryTraceLog = NonNullable<NonNullable<TelemetryTrace['trace']>['logs']>[number];

/** The buffer's own state, cut to what the trace page reads. */
export type TelemetryStore = Partly<
  Consumed<GetTelemetryStoreResponses[200], typeof GET_TELEMETRY_STORE>
>;

/** One metric name's series with their buffered points, cut to what the history graph reads. */
export type TelemetryMetricSeriesList = Partly<
  Consumed<ListTelemetryMetricSeriesResponses[200], typeof LIST_TELEMETRY_METRIC_SERIES>
>;

/** One series of a metric with its buffered points. */
export type TelemetryMetricHistory = NonNullable<TelemetryMetricSeriesList['series']>[number];

/** One buffered point of a series. */
export type TelemetryMetricHistoryPoint = NonNullable<TelemetryMetricHistory['points']>[number];

/** The project's metric rules, cut to what the Rules page reads. */
export type MetricRules = Partly<Consumed<ListMetricRulesResponses[200], typeof METRIC_RULE_ROWS>>;

/** One metric rule, as a row of the Rules page. */
export type MetricRuleRow = NonNullable<MetricRules['rules']>[number];

/** One metric rule with its transitions and points, cut to what the rule page reads. */
export type MetricRuleDetail = Partly<
  Consumed<GetMetricRuleResponses[200], typeof METRIC_RULE_DETAIL>
>;

/** One rule's definition and state, as the rule page reads it. */
export type MetricRuleOfDetail = NonNullable<MetricRuleDetail['rule']>;

/** One state transition of a rule. */
export type MetricRuleTransition = NonNullable<MetricRuleDetail['transitions']>[number];

/** One aggregated point of a rule's window. */
export type MetricRulePoint = NonNullable<MetricRuleDetail['points']>[number];

/** The daily memory table over a window, cut to what the Memory page reads. */
export type MemoryReport = Partly<
  Consumed<GetMemoryReportResponses[200], typeof GET_MEMORY_REPORT>
>;

/** One service's memory over the window. */
export type MemoryServiceRow = NonNullable<MemoryReport['services']>[number];

/** One deployed version of a service. */
export type MemoryVersionRow = NonNullable<MemoryServiceRow['versions']>[number];

/** What the containers of an owner use, cut to what `app-container-use` reads. */
export type ContainerUsage = Partly<
  Consumed<GetContainerUsageResponses[200], typeof GET_CONTAINER_USAGE>
>;

/** An owner with its containers. */
export type UsageOwner = NonNullable<ContainerUsage['owners']>[number];

/** One container of an owner. */
export type UsageContainer = NonNullable<UsageOwner['containers']>[number];
