import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { QitsOperationIdentity } from '@qits/angular';
import { addGoldenInteraction, assertPactFile } from '@qits/angular/testing';
import { client as observabilityClient } from '../../api/observability/client.gen';
import { provideHeyApiClient } from '../../api/observability/client/client.gen';
import type { InteractionSlug } from '../../interactions';
import type {
  ErrorIssues,
  MemoryReport,
  MetricRules,
  TelemetryMetricSeriesList,
  TelemetryTraces,
} from './observability.consumes';
import { isRecorded, observabilityGoldenMasters as masters } from '../../../testing/golden-masters';
import {
  CONTAINER_USAGE,
  DISMISS_ERROR_ISSUE,
  GET_ERROR_ISSUE,
  LIST_ERROR_ISSUES,
  MEMORY_REPORT,
  METRIC_RULE,
  METRIC_RULES,
  TELEMETRY_LOGS,
  TELEMETRY_METRIC_SERIES,
  TELEMETRY_METRICS,
  TELEMETRY_SOURCES,
  TELEMETRY_STORE,
  TELEMETRY_TRACE,
  TELEMETRY_TRACES,
} from './observability.operations';

/**
 * qits-landing-app's pact with qits-observability-goservice (qits-2313), in
 * `pacts/qits-landing-app_qits-observability-goservice.json`: the Observability section's reads
 * (`observability.operations.ts`). The operations are the only users of qits-observability's
 * client, so this file is the whole pact.
 *
 * The sources, in an empty buffer (the page's "nothing buffered") and in one holding one platform
 * service's telemetry (`telemetry from one platform service`), each row with its services' names
 * (the Traces page's service lens, qits-2342); the logs as the Logs page asks for them by
 * default, no source at all, every source merged (`telemetry from two platform services`,
 * qits-2534), with each line's service, source and trace id, and that state's sources (the
 * service filter's options), and the empty buffer's merged logs, none; that source's logs as an old
 * `?source=` link asks for them (the source alone), and the same narrowed to the last hour
 * (`sinceMinutes`, `telemetry records of every kind`); that source's metric series, the latest point of
 * each, as the Metrics page asks for them (the source alone, never `name`, qits-2340); that
 * source's traces as the Traces page asks for them by default (the source alone: newest first, no
 * floor, every service, everything buffered are the door's defaults, and `limit` is never sent,
 * qits-2342); and one of that source's traces as the trace page asks for it (the trace id in the
 * path and the source alone, never `repositoryId` or `workspaceId`, qits-2343), with the
 * buffer's own state, which the page reads after an empty trace for whether it ever evicted
 * spans (`evictedSpans`); the empty buffer's own trace, no spans and no logs, and its own
 * state, nothing evicted (from `@qits/observability-golden-masters` 2026.1120.180009 on).
 *
 * The stored error issues (qits-2538, `stored error issues`, from
 * `@qits/observability-golden-masters` 2026.1126.34016 on; each skips itself on an older pin): the
 * open issues as the Errors page asks for them by default (no query: OPEN, every service and the
 * door's `limit` are its defaults), one issue by its fingerprint as the issue page asks for it (the
 * path alone: the door's default `hours` is the chart's week), its dismissal, and the log lines of
 * that fingerprint as the issue page's Show log lines opens them (`fingerprint` alone), each line
 * carrying the `qits.error.fingerprint` attribute the Logs page's issue link reads.
 *
 * Metric history and rules (qits-3215, from the `@qits/observability-golden-masters` release that
 * records `metric history from one platform service` and `metric rules of a project asked for by its slug`;
 * each skips itself on an older pin): a source's latest points of every type (GAUGE, COUNTER,
 * UP_DOWN_COUNTER, HISTOGRAM, EXPONENTIAL_HISTOGRAM) as the Metrics page asks for them, one metric
 * name's series with their buffered points as History asks for them (`source` and `name`), the
 * rules as the Rules page lists them, and one rule as the rule page asks for it: by its
 * repository's name and its id, with the project's slug (`metric rules asked for by the names of
 * project and repository`, qits-4893). The rules' recording is the unfiltered list: the Rules page
 * sends its project's slug as `project`, which that recording does not hold, so the interaction
 * binds the list without it (the provider filters; the page does not).
 *
 * The daily memory table (qits-3830, `daily memory of two platform services`, from
 * `@qits/observability-golden-masters` 2026.1219.210944 on; it skips itself on an older pin): the
 * report as the Memory page asks for it by default (`days=10` alone: the page always sends its
 * window, and the service lens is not recorded), per service its limit, peak anon memory
 * (`workingSetPeakBytes`, qits-4289, from 2026.1220.160711 on), cgroup peak and its day, OOM kills
 * and limit hits, and the same per version.
 *
 * What the containers of one workspace use now (nodes-146), as the pages of a workspace and an agent
 * ask for it, and those of one deployment, by version, as the page of a deployment request does.
 *
 * Each interaction comes from the operation itself (`OP.operationId`, `OP.consumes`; `OP.provider`
 * checked against the spec's literal provider), and each test runs the operation's own `fetch`.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-observability-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

const EMPTY = 'an empty telemetry buffer';
const ONE_SERVICE = 'telemetry from one platform service';
const EVERY_KIND = 'telemetry records of every kind';
const TWO_SERVICES = 'telemetry from two platform services';
const STORED = 'stored error issues';
const HISTORY = 'metric history from one platform service';
const RULES = 'metric rules of a project asked for by its slug';
const RULE_BY_NAMES = 'metric rules asked for by the names of project and repository';
const OPEN_ISSUE =
  'a metric rule with an open issue asked for by the names of project and repository';
const MEMORY = 'daily memory of two platform services';
const TWO_VERSIONS = 'containers of a deployment in two versions, one of them not heard of';
const ONE_OF_THEM = 'containers of a deployment, a workspace and nobody, one of them';

/** Whether the installed golden masters record `operationId` in the stored issues' state. */
const stored = (operationId: string) => isRecorded(STORED, operationId, masters);

/** Whether the installed golden masters record `operationId` in `state` (qits-3215's states). */
const recorded = (state: string, operationId: string) => isRecorded(state, operationId, masters);

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-observability-operations-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** Runs `call` against the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(observabilityClient),
    ],
  });
  observabilityClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

/** The interaction for `op` in `state`, triggered by `interaction`; `op` must be `PROVIDER`'s. */
const given = (
  op: QitsOperationIdentity & { readonly consumes: readonly string[] },
  state: string,
  interaction: InteractionSlug,
) => {
  if (op.provider !== PROVIDER) throw new Error(`${op.operationId} is ${op.provider}'s`);
  return addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: op.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction },
    consumes: op.consumes,
  });
};

/** The source `state` recorded its logs read for. */
const sourceOf = (state: string): string =>
  masters.operation(state, 'searchTelemetryLogs').params['source'];

describe('qits-landing-app → qits-observability-goservice pact: the Observability section', () => {
  afterAll(() => {
    observabilityClient.setConfig({ baseUrl: '' });
    try {
      assertPactFile(join(dir, `${CONSUMER}-${PROVIDER}.json`), COMMITTED, 'QITS_GOLDEN_UPDATE');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('show-telemetry-sources: an empty buffer has no sources', () =>
    given(TELEMETRY_SOURCES, EMPTY, 'show-telemetry-sources').executeTest(async (server) => {
      const { data, error } = await at(server.url, () => TELEMETRY_SOURCES.fetch({}));
      expect(error).toBeUndefined();
      expect(data?.sources).toEqual([]);
    }));

  it('show-telemetry-sources: one platform service, with its counts and reach', () =>
    given(TELEMETRY_SOURCES, ONE_SERVICE, 'show-telemetry-sources').executeTest(async (server) => {
      const { data, error } = await at(server.url, () => TELEMETRY_SOURCES.fetch({}));
      expect(error).toBeUndefined();
      const [source] = data?.sources ?? [];
      expect(source?.kind).toBe('SERVICE');
      expect(source?.key).toBe(sourceOf(ONE_SERVICE));
      expect(source?.logs).toBeGreaterThan(0);
      expect(source?.oldestReceivedAt).toBeTruthy();
    }));

  it('show-telemetry-logs: every source’s logs merged, oldest first, each naming its service', () =>
    given(TELEMETRY_LOGS, TWO_SERVICES, 'show-telemetry-logs').executeTest(async (server) => {
      const { data, error } = await at(server.url, () => TELEMETRY_LOGS.fetch({ query: {} }));
      expect(error).toBeUndefined();
      // The mock answers each array with its first recorded element; the recording's merge of
      // two sources is checked on the recording itself.
      const logs = data?.logs ?? [];
      expect(logs.length).toBeGreaterThan(0);
      for (const line of logs) {
        expect(line.source).toBeTruthy();
        expect(line.serviceName).toBeTruthy();
        expect(line.traceId).toBeDefined();
      }
      const recorded = masters.body<{ logs: { source: string; epochNanos: number }[] }>(
        TWO_SERVICES,
        'searchTelemetryLogs',
      ).logs;
      expect(new Set(recorded.map((line) => line.source)).size).toBe(2);
      expect(recorded.map((line) => line.epochNanos)).toEqual(
        recorded.map((line) => line.epochNanos).sort((a, b) => a - b),
      );
      expect(data?.truncated).toBe(false);
    }));

  it('show-telemetry-logs: an empty buffer’s merged logs are none', () =>
    given(TELEMETRY_LOGS, EMPTY, 'show-telemetry-logs').executeTest(async (server) => {
      const { data, error } = await at(server.url, () => TELEMETRY_LOGS.fetch({ query: {} }));
      expect(error).toBeUndefined();
      expect(data?.logs).toEqual([]);
      expect(data?.truncated).toBe(false);
    }));

  it('show-telemetry-sources: two platform services, the Logs page’s service options', () =>
    given(TELEMETRY_SOURCES, TWO_SERVICES, 'show-telemetry-sources').executeTest(async (server) => {
      const { data, error } = await at(server.url, () => TELEMETRY_SOURCES.fetch({}));
      expect(error).toBeUndefined();
      for (const source of data?.sources ?? []) {
        expect(source.services?.[0]?.name).toBeTruthy();
      }
    }));

  it('show-telemetry-logs: a source’s logs, oldest first', () =>
    given(TELEMETRY_LOGS, ONE_SERVICE, 'show-telemetry-logs').executeTest(async (server) => {
      const { data, error } = await at(server.url, () =>
        TELEMETRY_LOGS.fetch({ query: { source: sourceOf(ONE_SERVICE) } }),
      );
      expect(error).toBeUndefined();
      const logs = data?.logs ?? [];
      expect(logs.length).toBeGreaterThan(1);
      expect(logs.map((line) => line.epochNanos ?? 0)).toEqual(
        logs.map((line) => line.epochNanos ?? 0).sort((a, b) => a - b),
      );
      expect(logs.every((line) => !!line.resourceAttributes?.['service.version'])).toBe(true);
      expect(data?.truncated).toBe(false);
    }));

  it('show-telemetry-logs: a source’s logs of the last hour', () =>
    given(TELEMETRY_LOGS, EVERY_KIND, 'show-telemetry-logs').executeTest(async (server) => {
      const { data, error } = await at(server.url, () =>
        TELEMETRY_LOGS.fetch({ query: { source: sourceOf(EVERY_KIND), sinceMinutes: 60 } }),
      );
      expect(error).toBeUndefined();
      expect(data?.logs?.length).toBeGreaterThan(0);
    }));

  it.skipIf(!stored('listErrorIssues'))(
    'show-telemetry-errors: the open error issues, most recently seen first',
    () =>
      given(LIST_ERROR_ISSUES, STORED, 'show-telemetry-errors').executeTest(async (server) => {
        const { data, error } = await at(server.url, () => LIST_ERROR_ISSUES.fetch({ query: {} }));
        expect(error).toBeUndefined();
        const issues = data?.issues ?? [];
        expect(issues.length).toBeGreaterThan(0);
        for (const issue of issues) {
          expect(issue.fingerprint).toMatch(/^[0-9a-f]{32}$/);
          expect(issue.state).toBe('OPEN');
          expect(issue.serviceName).toBeTruthy();
          expect(issue.message).toBeTruthy();
          expect(issue.lastSeen).toBeTruthy();
          expect(issue.occurrences).toBeGreaterThan(0);
          expect(issue.regressions).toBe(0);
        }
        expect(data?.truncated).toBe(false);
        // The mock answers the array with its recorded shapes; the recording itself holds an issue
        // with an exception and a location and one with neither (a log's message alone).
        const recorded = masters.body<ErrorIssues>(STORED, 'listErrorIssues').issues ?? [];
        const fingerprint = masters.operation(STORED, 'getErrorIssue').params['fingerprint'];
        expect(recorded.find((issue) => issue.fingerprint === fingerprint)?.exceptionType).toBe(
          'java.lang.IllegalStateException',
        );
        expect(recorded.some((issue) => issue.exceptionType === null)).toBe(true);
        expect(data?.total).toBe(recorded.length);
      }),
  );

  it.skipIf(!stored('getErrorIssue'))(
    'open-error-issue: one issue by its fingerprint, with its sample and hourly counts',
    () =>
      given(GET_ERROR_ISSUE, STORED, 'open-error-issue').executeTest(async (server) => {
        const fingerprint = masters.operation(STORED, 'getErrorIssue').params['fingerprint'];
        const { data, error } = await at(server.url, () =>
          GET_ERROR_ISSUE.fetch({ path: { fingerprint } }),
        );
        expect(error).toBeUndefined();
        expect(data?.fingerprint).toBe(fingerprint);
        expect(data?.state).toBe('OPEN');
        expect(data?.serviceName).toBe(
          masters.operation(STORED, 'getErrorIssue').params['service'],
        );
        expect(data?.exceptionType).toBeTruthy();
        expect(data?.location).toBeTruthy();
        expect(data?.firstVersion).toBeTruthy();
        expect(data?.lastVersion).toBeTruthy();
        expect(data?.firstSeen).toBeTruthy();
        expect(data?.sampleMessage).toBeTruthy();
        expect(data?.sampleStacktrace).toContain('\tat ');
        expect(data?.sampleTraceId).toBe(
          masters.operation(STORED, 'getErrorIssue').params['traceId'],
        );
        const hourly = data?.hourly ?? [];
        expect(hourly.length).toBeGreaterThan(0);
        for (const hour of hourly) {
          expect(hour.hour).toBeTruthy();
          expect(hour.count).toBeGreaterThan(0);
        }
        // The recording's hours add up to the issue's occurrences.
        const recorded = masters.body<{ occurrences: number; hourly: { count: number }[] }>(
          STORED,
          'getErrorIssue',
        );
        expect(recorded.hourly.reduce((sum, hour) => sum + hour.count, 0)).toBe(
          recorded.occurrences,
        );
      }),
  );

  it.skipIf(!stored('dismissErrorIssue'))(
    'dismiss-error-issue: an open issue dismissed answers it DISMISSED',
    () =>
      given(DISMISS_ERROR_ISSUE, STORED, 'dismiss-error-issue').executeTest(async (server) => {
        const fingerprint = masters.operation(STORED, 'dismissErrorIssue').params['fingerprint'];
        const { data, error } = await at(server.url, () =>
          DISMISS_ERROR_ISSUE.fetch({ path: { fingerprint } }),
        );
        expect(error).toBeUndefined();
        expect(data?.fingerprint).toBe(fingerprint);
        expect(data?.state).toBe('DISMISSED');
      }),
  );

  it.skipIf(!stored('searchTelemetryLogs'))(
    'open-error-issue-logs: an issue’s log lines by its fingerprint, each carrying it',
    () =>
      given(TELEMETRY_LOGS, STORED, 'open-error-issue-logs').executeTest(async (server) => {
        const fingerprint = masters.operation(STORED, 'searchTelemetryLogs').params['fingerprint'];
        const { data, error } = await at(server.url, () =>
          TELEMETRY_LOGS.fetch({ query: { fingerprint } }),
        );
        expect(error).toBeUndefined();
        const logs = data?.logs ?? [];
        expect(logs.length).toBeGreaterThan(0);
        for (const line of logs) {
          expect(line.severityText).toBe('ERROR');
          expect(line.attributes?.['qits.error.fingerprint']).toBe(fingerprint);
          expect(line.serviceName).toBeTruthy();
        }
      }),
  );

  it('show-telemetry-metrics: a source’s metric series, the latest point of each', () =>
    given(TELEMETRY_METRICS, ONE_SERVICE, 'show-telemetry-metrics').executeTest(async (server) => {
      const { data, error } = await at(server.url, () =>
        TELEMETRY_METRICS.fetch({ query: { source: sourceOf(ONE_SERVICE) } }),
      );
      expect(error).toBeUndefined();
      const metrics = data?.metrics ?? [];
      expect(metrics.length).toBeGreaterThan(0);
      for (const metric of metrics) {
        expect(metric.name).toBeTruthy();
        expect(typeof metric.value).toBe('number');
        expect(metric.epochNanos).toBeGreaterThan(0);
        expect(metric.serviceName).toBeTruthy();
        expect(metric.attributes).toBeDefined();
        // qits-4269: the sender's qits.* metadata, an empty map where it declares nothing.
        expect(metric.metadata).toBeDefined();
      }
      expect(metrics.some((metric) => metric.unit === 'By')).toBe(true);
    }));

  it('show-telemetry-trace: one trace of a source, its spans by start and its logs by time', () =>
    given(TELEMETRY_TRACE, ONE_SERVICE, 'show-telemetry-trace').executeTest(async (server) => {
      const traceId = masters.operation(ONE_SERVICE, 'getTelemetryTrace').params['traceId'];
      const { data, error } = await at(server.url, () =>
        TELEMETRY_TRACE.fetch({ path: { traceId }, query: { source: sourceOf(ONE_SERVICE) } }),
      );
      expect(error).toBeUndefined();
      const spans = data?.trace?.spans ?? [];
      expect(spans.length).toBeGreaterThan(1);
      expect(spans.map((span) => span.startEpochNanos ?? 0)).toEqual(
        spans.map((span) => span.startEpochNanos ?? 0).sort((a, b) => a - b),
      );
      const [root, child] = spans;
      expect(root.parentSpanId).toBe('');
      expect(child.parentSpanId).toBe(root.spanId);
      for (const span of spans) {
        expect(span.spanId).toBeTruthy();
        expect(span.serviceName).toBeTruthy();
        expect(span.scopeName).toBeTruthy();
        expect(span.name).toBeTruthy();
        expect(span.kind).toBeTruthy();
        expect(span.durationMs).toBeGreaterThan(0);
        expect(span.resourceAttributes?.['service.version']).toBeTruthy();
      }
      expect(root.status).toBe('ERROR');
      expect(root.statusMessage).toBeTruthy();
      expect(root.attributes?.['http.route']).toBeTruthy();
      const exception = root.events?.find((event) => event.exception === true);
      expect(exception?.attributes?.['exception.type']).toBeTruthy();
      expect(exception?.attributes?.['exception.stacktrace']).toBeTruthy();
      const logs = data?.trace?.logs ?? [];
      expect(logs.length).toBeGreaterThan(0);
      expect(logs.map((log) => log.epochNanos ?? 0)).toEqual(
        logs.map((log) => log.epochNanos ?? 0).sort((a, b) => a - b),
      );
      for (const log of logs) {
        expect(log.severityText).toBeTruthy();
        expect(log.body).toBeTruthy();
        expect(log.spanId).toBe(root.spanId);
      }
    }));

  it('show-telemetry-trace: the buffer’s state, how many spans it evicted', () =>
    given(TELEMETRY_STORE, ONE_SERVICE, 'show-telemetry-trace').executeTest(async (server) => {
      const { data, error } = await at(server.url, () => TELEMETRY_STORE.fetch({}));
      expect(error).toBeUndefined();
      expect(data?.evictedSpans).toBe(0);
    }));

  it('show-telemetry-trace: an empty buffer’s trace, no spans and no logs', () =>
    given(TELEMETRY_TRACE, EMPTY, 'show-telemetry-trace').executeTest(async (server) => {
      const traceId = masters.operation(EMPTY, 'getTelemetryTrace').params['traceId'];
      const source = masters.operation(EMPTY, 'getTelemetryTrace').params['source'];
      const { data, error } = await at(server.url, () =>
        TELEMETRY_TRACE.fetch({ path: { traceId }, query: { source } }),
      );
      expect(error).toBeUndefined();
      expect(data?.trace?.spans).toEqual([]);
      expect(data?.trace?.logs).toEqual([]);
    }));

  it('show-telemetry-trace: the empty buffer’s own state, nothing evicted', () =>
    given(TELEMETRY_STORE, EMPTY, 'show-telemetry-trace').executeTest(async (server) => {
      const { data, error } = await at(server.url, () => TELEMETRY_STORE.fetch({}));
      expect(error).toBeUndefined();
      expect(data?.evictedSpans).toBe(0);
    }));

  it('show-telemetry-traces: a source’s traces, newest first', () =>
    given(TELEMETRY_TRACES, ONE_SERVICE, 'show-telemetry-traces').executeTest(async (server) => {
      const { data, error } = await at(server.url, () =>
        TELEMETRY_TRACES.fetch({ query: { source: sourceOf(ONE_SERVICE) } }),
      );
      expect(error).toBeUndefined();
      const traces = data?.traces ?? [];
      expect(traces.length).toBeGreaterThan(1);
      expect(traces.map((trace) => trace.startEpochNanos ?? 0)).toEqual(
        traces.map((trace) => trace.startEpochNanos ?? 0).sort((a, b) => b - a),
      );
      for (const trace of traces) {
        expect(trace.traceId).toBeTruthy();
        expect(trace.rootName).toBeTruthy();
        expect(trace.rootService).toBeTruthy();
        expect(trace.rootRoute).toBeTruthy();
        expect(trace.services?.length).toBeGreaterThan(0);
        expect(trace.durationMs).toBeGreaterThanOrEqual(0);
        expect(trace.spanCount).toBeGreaterThan(0);
        expect(trace.rootMissing).toBe(false);
      }
      expect(data?.total).toBe(traces.length);
      expect(data?.truncated).toBe(false);
      // The mock answers each array with its first recorded element, matched by type; the
      // recording itself is the newest-first pair the Traces page shows, one of them errored.
      const recorded =
        masters.body<TelemetryTraces>(ONE_SERVICE, 'listTelemetryTraces').traces ?? [];
      expect(recorded.map((trace) => trace.rootName)).toEqual(['GET /health', 'GET /invoices']);
      expect(recorded[0].startEpochNanos ?? 0).toBeGreaterThan(recorded[1].startEpochNanos ?? 0);
      expect(
        recorded.some((trace) => (trace.errorSpanCount ?? 0) > 0 && trace.hasException === true),
      ).toBe(true);
    }));
  it.skipIf(!recorded(HISTORY, 'listTelemetryMetrics'))(
    'show-telemetry-metrics: a source’s latest points of every metric type',
    () =>
      given(TELEMETRY_METRICS, HISTORY, 'show-telemetry-metrics').executeTest(async (server) => {
        const source = masters.operation(HISTORY, 'listTelemetryMetrics').params['source'];
        const { data, error } = await at(server.url, () =>
          TELEMETRY_METRICS.fetch({ query: { source } }),
        );
        expect(error).toBeUndefined();
        expect(data?.metrics?.length).toBeGreaterThan(0);
        // The mock answers the array with its recorded shapes; the recording itself holds every type.
        const recordedTypes = (
          masters.body<{ metrics: { type: string }[] }>(HISTORY, 'listTelemetryMetrics').metrics ??
          []
        ).map((metric) => metric.type);
        expect(new Set(recordedTypes)).toEqual(
          new Set(['GAUGE', 'COUNTER', 'UP_DOWN_COUNTER', 'HISTOGRAM', 'EXPONENTIAL_HISTOGRAM']),
        );
        // qits-4269: the recording holds a metric that declares a chart.
        const declared = (
          masters.body<{ metrics: { metadata?: Record<string, string> }[] }>(
            HISTORY,
            'listTelemetryMetrics',
          ).metrics ?? []
        ).map((metric) => metric.metadata?.['qits.chart']);
        expect(declared).toContain('line');
      }),
  );

  it.skipIf(!recorded(HISTORY, 'listTelemetryMetricSeries'))(
    'show-metric-history: one metric name’s series with their buffered points, oldest first',
    () =>
      given(TELEMETRY_METRIC_SERIES, HISTORY, 'show-metric-history').executeTest(async (server) => {
        const { source, name } = masters.operation(HISTORY, 'listTelemetryMetricSeries').params;
        const { data, error } = await at(server.url, () =>
          TELEMETRY_METRIC_SERIES.fetch({ query: { source, name } }),
        );
        expect(error).toBeUndefined();
        const series = data?.series ?? [];
        expect(series.length).toBeGreaterThan(0);
        for (const one of series) {
          expect(one.name).toBe(name);
          expect(one.type).toBe('HISTOGRAM');
          expect(one.temporality).toBe('CUMULATIVE');
          expect(one.serviceName).toBeTruthy();
          expect(one.attributes?.['http.route']).toBeTruthy();
          for (const point of one.points ?? []) {
            expect(point.epochNanos).toBeGreaterThan(0);
            expect(typeof point.value).toBe('number');
            expect(point.count).toBeGreaterThan(0);
          }
        }
        // The recording itself: a series with several points, oldest first, counts climbing.
        const recordedSeries =
          masters.body<TelemetryMetricSeriesList>(HISTORY, 'listTelemetryMetricSeries').series ??
          [];
        const longest = recordedSeries.reduce((a, b) =>
          (b.points?.length ?? 0) > (a.points?.length ?? 0) ? b : a,
        );
        const stamps = (longest.points ?? []).map((point) => point.epochNanos ?? 0);
        expect(stamps.length).toBeGreaterThan(1);
        expect(stamps).toEqual([...stamps].sort((a, b) => a - b));
      }),
  );

  it.skipIf(!recorded(RULES, 'listMetricRules'))(
    'show-metric-rules: the rules with their states, what is not OK first',
    () =>
      given(METRIC_RULES, RULES, 'show-metric-rules').executeTest(async (server) => {
        const { project } = masters.operation(RULES, 'listMetricRules').params;
        const { data, error } = await at(server.url, () =>
          METRIC_RULES.fetch({ query: { project } }),
        );
        expect(error).toBeUndefined();
        const rules = data?.rules ?? [];
        expect(rules.length).toBeGreaterThan(0);
        for (const rule of rules) {
          expect(rule.repoName).toBeTruthy();
          expect(rule.ruleId).toBeTruthy();
          expect(rule.state).toBeTruthy();
          expect(rule.since).toBeTruthy();
        }
        // The recording itself: worst state first, and one rule of each kind the page tells apart.
        const recordedRules = masters.body<MetricRules>(RULES, 'listMetricRules').rules ?? [];
        expect(recordedRules.map((rule) => rule.state)).toEqual([
          'CRIT',
          'NO_DATA',
          'INVALID',
          'OK',
        ]);
        expect(recordedRules.find((rule) => rule.state === 'CRIT')?.warmingUp).toBe(true);
        expect(recordedRules.find((rule) => rule.state === 'INVALID')?.error).toBeTruthy();
        expect(recordedRules.find((rule) => rule.state === 'NO_DATA')?.note).toBe(
          'repository deploys nothing',
        );
      }),
  );

  it.skipIf(!recorded(RULE_BY_NAMES, 'getMetricRule'))(
    'open-metric-rule: one rule by its project’s slug, its repository’s name and its id, with its transitions and points',
    () =>
      given(METRIC_RULE, RULE_BY_NAMES, 'open-metric-rule').executeTest(async (server) => {
        const { project, repositoryName, ruleId } = masters.operation(
          RULE_BY_NAMES,
          'getMetricRule',
        ).params;
        const { data, error } = await at(server.url, () =>
          METRIC_RULE.fetch({
            path: { repositoryId: repositoryName, ruleId },
            query: { project },
          }),
        );
        expect(error).toBeUndefined();
        expect(data?.rule?.repoName).toBe(repositoryName);
        expect(data?.rule?.ruleId).toBe(ruleId);
        expect(data?.rule?.state).toBe('CRIT');
        expect(data?.rule?.warn).toBeLessThan(data?.rule?.crit ?? 0);
        expect(data?.rule?.where?.['http.route']).toBeTruthy();
        expect(data?.transitions?.length).toBeGreaterThan(0);
        expect(data?.points?.length).toBeGreaterThan(0);
        for (const transition of data?.transitions ?? []) expect(transition.to).toBeTruthy();
        for (const point of data?.points ?? []) {
          expect(point.at).toBeTruthy();
          expect(point.state).toBeTruthy();
        }
      }),
  );

  it.skipIf(!recorded(MEMORY, 'getMemoryReport'))(
    'show-memory-report: each service’s peak against its limit, OOM kills and limit hits, per version',
    () =>
      given(MEMORY_REPORT, MEMORY, 'show-memory-report').executeTest(async (server) => {
        const days = Number(masters.operation(MEMORY, 'getMemoryReport').params['days']);
        const { data, error } = await at(server.url, () =>
          MEMORY_REPORT.fetch({ query: { days } }),
        );
        expect(error).toBeUndefined();
        expect(data?.days).toBe(days);
        expect(data?.from).toBeTruthy();
        expect(data?.until).toBeTruthy();
        const services = data?.services ?? [];
        expect(services.length).toBeGreaterThan(0);
        for (const service of services) {
          expect(service.service).toBeTruthy();
          expect(service.peakDay).toBeTruthy();
          expect(service.oomKills).toBeGreaterThanOrEqual(0);
          expect(service.limitHits).toBeGreaterThanOrEqual(0);
          expect(service.versions?.length).toBeGreaterThan(0);
          for (const version of service.versions ?? []) {
            expect(version.version).toBeTruthy();
            expect(version.firstDay).toBeTruthy();
            expect(version.lastDay).toBeTruthy();
          }
        }
        // The recording itself: one service OOM-killed in its older, squeezed version, one with
        // no limit, which the page tells apart.
        const report = masters.body<MemoryReport>(MEMORY, 'getMemoryReport').services ?? [];
        const killed = report.find((service) => (service.oomKills ?? 0) > 0);
        expect(killed?.versions?.some((version) => (version.limitHits ?? 0) > 0)).toBe(true);
        // The peak anon memory the page judges the limit on (qits-4289), below the cgroup peak.
        expect(killed?.workingSetPeakBytes).toBeGreaterThan(0);
        expect(killed?.workingSetPeakBytes ?? 0).toBeLessThanOrEqual(killed?.peakBytes ?? 0);
        expect(report.some((service) => service.limitBytes === null)).toBe(true);
      }),
  );

  // The filters beside the defaults (qits-4751), each with the answer its screenshot shows.
  for (const [filter, state] of [
    ['the dismissed ones', 'DISMISSED'],
    ['all of them', 'ALL'],
  ] as const) {
    const filtered = `${STORED}, ${filter}`;
    it(`show-telemetry-errors: ${filter}, by state`, () =>
      given(LIST_ERROR_ISSUES, filtered, 'show-telemetry-errors').executeTest(async (server) => {
        const { data, error } = await at(server.url, () =>
          LIST_ERROR_ISSUES.fetch({ query: { state } }),
        );
        expect(error).toBeUndefined();
        expect(data?.issues?.length).toBeGreaterThan(0);
        const states = masters
          .body<ErrorIssues>(filtered, 'listErrorIssues')
          .issues?.map((issue) => issue.state);
        expect(new Set(states)).toEqual(
          new Set(state === 'ALL' ? ['DISMISSED', 'OPEN'] : ['DISMISSED']),
        );
      }));
  }

  for (const [window, days] of [
    ['today', 1],
    ['7 days', 7],
    ['35 days', 35],
  ] as const) {
    it(`show-memory-report: the window ${window}`, () =>
      given(MEMORY_REPORT, `${MEMORY}, ${window}`, 'show-memory-report').executeTest(
        async (server) => {
          const { data, error } = await at(server.url, () =>
            MEMORY_REPORT.fetch({ query: { days } }),
          );
          expect(error).toBeUndefined();
          expect(data?.days).toBe(days);
          expect(data?.services?.length).toBeGreaterThan(0);
        },
      ));
  }

  it('show-container-use: a workspace’s containers with their sum, an amount nobody knows null', () =>
    given(CONTAINER_USAGE, ONE_OF_THEM, 'show-container-use').executeTest(async (server) => {
      const { id } = masters.operation(ONE_OF_THEM, 'getContainerUsage').params;
      const { data, error } = await at(server.url, () =>
        CONTAINER_USAGE.fetch({ query: { kind: 'workspace', id } }),
      );
      expect(error).toBeUndefined();
      const [owner] = data?.owners ?? [];
      expect(owner?.id).toBe(id);
      expect(owner?.use?.workingSetBytes).toBeGreaterThan(0);
      expect(owner?.use?.diskReadBytes).toBeNull();
      expect(owner?.containers?.[0]?.use?.oomKills).toBe(1);
    }));

  it('show-container-use: a deployment’s containers by version, one of them not heard of', () =>
    given(CONTAINER_USAGE, TWO_VERSIONS, 'show-container-use').executeTest(async (server) => {
      const { id } = masters.operation(TWO_VERSIONS, 'getContainerUsage').params;
      const { data, error } = await at(server.url, () =>
        CONTAINER_USAGE.fetch({ query: { kind: 'deployment', id } }),
      );
      expect(error).toBeUndefined();
      expect(data?.measuredAt).toBeTruthy();
      expect(data?.deploymentsOnly).toBe(false);
      const [owner] = data?.owners ?? [];
      expect(owner?.versions?.map((each) => each.use?.silent)).toEqual([1, 0]);
      expect(owner?.containers?.[0]?.state).toBe('running');
      expect(owner?.containers?.[0]?.seenAt).toBeTruthy();
    }));

  it('open-metric-rule: a rule names its open issue (qits-4748)', () =>
    given(METRIC_RULE, OPEN_ISSUE, 'open-metric-rule').executeTest(async (server) => {
      const { project, repositoryName, ruleId } = masters.operation(
        OPEN_ISSUE,
        'getMetricRule',
      ).params;
      const { data, error } = await at(server.url, () =>
        METRIC_RULE.fetch({ path: { repositoryId: repositoryName, ruleId }, query: { project } }),
      );
      expect(error).toBeUndefined();
      expect(data?.rule?.openIssue).toBe('contract-00000001-9');
    }));
});
