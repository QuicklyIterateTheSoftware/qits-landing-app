import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, PLATFORM_ID } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import {
  anonBytes,
  barWidth,
  byPressure,
  counted,
  DEFAULT_MEMORY_DAYS,
  MEMORY_DAYS,
  memoryBytes,
  memoryDaysLabel,
  memoryDaysOf,
  pressureBar,
  pressureLabel,
  pressureOf,
  pressureTone,
  sharePercent,
  versionDays,
  type MemoryPressure,
} from '$core/observability/memory';
import type { MemoryReport } from '$core/observability/observability.consumes';
import { MEMORY_REPORT } from '$core/observability/observability.operations';
import { refused } from '$core/observability/telemetry';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** What the page reads of the URL's query (`?days=&service=`). */
interface MemoryQuery {
  readonly days: number;
  readonly service: string | undefined;
}

/**
 * The Observability section's Memory page, at `/projects/<slug>/observability/memory` (qits-3830):
 * how much memory each platform service's containers used against their limit, from
 * qits-observability's daily memory table (every service container sampled by qits-system, the
 * daily peak, limit and OOM and limit-hit counts kept for 35 days), across the whole estate.
 *
 * It reads `MEMORY_REPORT` (`getMemoryReport`), the lens in the URL: `?days=` (1, 7, 10 or 35 UTC
 * days; 10, the default, is sent too, as the door's own default) and `?service=` (→ `service`, shown
 * as a filter to clear). Each row is a service, worst first (`byPressure`: OOM-killed, at the limit,
 * near it, with headroom, anon unknown, with no limit): its peak anon memory over the window against
 * its newest limit, as a figure, a share and a bar, its cgroup peak (which includes the page cache)
 * and the day of it, its OOM kills and limit hits (which count cache reclaim too), and a chip saying
 * how close it came. Its versions open below it (a native `<details>`), each with its own peak anon,
 * cgroup peak, limit, kills, hits and the days it ran: a service whose limit was raised shows the
 * old version squeezed and the new one with headroom.
 *
 * Everything that says how close a service came is judged on the peak anon memory (qits-4289): the
 * cgroup peak grows with the page cache until the limit stops it, so it read ~100% for every service
 * doing file I/O. Days the table kept before it recorded anon memory show it as unknown, never 0%.
 *
 * The read runs in the browser only (the server has no session), through `qitsResource`. A refusal
 * (403: only `qits:admin`, `qits:admin-agent`, `qits:desk-admin` and `qits:agent` may read it) is
 * said as such; any other failure offers Retry; an empty answer says nothing was sampled in the
 * window. Marks (qits-2141): the list is the report read, each row a service by its `service`, each
 * version by its `version`. No domain event follows the table (it is written every minute), so
 * Refresh reads it again.
 */
@Component({
  selector: 'app-observability-memory-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, LoadFailure, PageLayoutComponent, QitsEntity, QitsEntityList, QitsField, Spinner],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Memory" [actions]="actions">
        <p class="mt-0 mb-4 text-sm text-fg-soft">
          How much memory each service’s containers used against their limit: the highest anon
          memory of each day (the process’s own memory, which the limit is judged on), the cgroup
          peak (which includes the page cache, so it fills up to the limit), the limit in force, and
          how often the limit was hit or the kernel killed the container, kept for 35 days.
        </p>
        <p
          class="m-0 mb-4 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
          role="alert"
          [class.hidden]="!refusal()"
        >
          Reading container memory needs qits:admin, qits:admin-agent, qits:desk-admin or
          qits:agent.
        </p>

        <section aria-label="Service memory" [class.hidden]="refusal()">
          <div class="mb-3 flex flex-wrap items-center gap-3 text-sm">
            <div role="group" aria-label="Window" class="flex flex-wrap gap-1">
              @for (days of windows; track days) {
                <button
                  type="button"
                  class="cursor-pointer rounded px-2 py-0.5 text-xs font-semibold"
                  [class]="
                    days === query().days
                      ? 'bg-surface-inverse text-fg-on-inverse'
                      : 'bg-surface-muted text-fg-soft hover:bg-surface-active'
                  "
                  [attr.aria-pressed]="days === query().days"
                  [attr.data-qits-state]="'memory-days-' + days"
                  (click)="setQuery({ days: days === defaultDays ? null : '' + days })"
                >
                  {{ daysLabel(days) }}
                </button>
              }
            </div>
            <span
              class="items-center gap-1 rounded-md border border-line bg-surface-muted px-2 py-0.5 text-xs text-fg-muted"
              [class]="query().service ? 'inline-flex' : 'hidden'"
              data-service-filter
            >
              Service <span class="font-mono text-fg">{{ query().service }}</span>
              <button
                type="button"
                class="ml-1 cursor-pointer border-0 bg-transparent p-0 text-accent hover:underline"
                (click)="setQuery({ service: null })"
              >
                Clear
              </button>
            </span>
          </div>
          <ui-load-failure
            message="The memory report could not be read."
            [class.hidden]="reportState() !== 'error' || refusal()"
            (retry)="report.reload()"
          />
          <ui-spinner
            [state]="reportState()"
            class="min-h-32"
            [class.hidden]="reportState() === 'error'"
          >
            <p
              class="m-0 mb-2 text-xs text-fg-muted"
              [class.hidden]="rows().length === 0"
              [qitsEntityList]="report"
              [fieldOf]="reportValue()"
              [qitsField]="marks.window"
              data-summary
            >
              {{ reportValue().from }} to {{ reportValue().until }} (UTC) · {{ summary() }}
            </p>
            <ol
              class="m-0 flex list-none flex-col divide-y divide-line rounded-md border border-line bg-surface p-0"
              [class.hidden]="rows().length === 0"
              [qitsEntityList]="report"
            >
              @for (row of rows(); track row.service) {
                <li class="px-3 py-2 text-sm" [qitsEntity]="row" entityKey="service" data-service>
                  <div
                    class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto]"
                  >
                    <span class="flex min-w-0 flex-wrap items-baseline gap-2">
                      <span
                        class="min-w-0 font-mono font-semibold break-all text-fg"
                        [fieldOf]="row"
                        qitsField="service"
                        >{{ row.service }}</span
                      >
                      @if (label(pressure(row))) {
                        <ui-chip
                          [label]="label(pressure(row))"
                          [tone]="tone(pressure(row))"
                          [fieldOf]="row"
                          [qitsField]="marks.pressure"
                          data-pressure
                        />
                      }
                    </span>
                    <span
                      class="order-last col-span-2 flex h-2 overflow-hidden rounded-full bg-surface-muted sm:order-none sm:col-span-1 sm:self-center"
                      role="meter"
                      aria-label="Peak anon memory of the limit"
                      aria-valuemin="0"
                      aria-valuemax="100"
                      [attr.aria-valuenow]="width(row)"
                      [fieldOf]="row"
                      [qitsField]="marks.share"
                    >
                      <span
                        class="block h-full"
                        [class]="bar(pressure(row))"
                        [style.width.%]="width(row)"
                      ></span>
                    </span>
                    <span
                      class="text-right font-mono whitespace-nowrap text-fg tabular-nums"
                      [fieldOf]="row"
                      [qitsField]="marks.share"
                      data-peak
                    >
                      <span class="font-semibold">{{ anon(row) }}</span>
                      <span class="text-fg-muted"> / {{ limit(row.limitBytes) }}</span>
                      @if (share(row)) {
                        <span class="ml-1 text-fg-soft">{{ share(row) }}</span>
                      }
                    </span>
                  </div>
                  <p class="m-0 mt-1 flex flex-wrap gap-x-2 text-xs text-fg-muted">
                    <span [fieldOf]="row" [qitsField]="marks.cgroup" data-cgroup-peak
                      >cgroup peak (incl. page cache) {{ bytes(row.peakBytes) }}
                      @if (row.peakDay) {
                        on {{ row.peakDay }}
                      }
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      [class.font-semibold]="(row.oomKills ?? 0) > 0"
                      [class.text-danger-strong]="(row.oomKills ?? 0) > 0"
                      [fieldOf]="row"
                      [qitsField]="{ derived: ['oomKills'] }"
                      data-oom-kills
                      >{{ count(row.oomKills, 'OOM kill', 'OOM kills') }}</span
                    >
                    <span aria-hidden="true">·</span>
                    <span
                      [class.font-semibold]="(row.limitHits ?? 0) > 0"
                      [class.text-warning-strong]="(row.limitHits ?? 0) > 0"
                      [fieldOf]="row"
                      [qitsField]="{ derived: ['limitHits'] }"
                      data-limit-hits
                      >{{ count(row.limitHits, 'limit hit', 'limit hits') }} (incl. cache
                      reclaim)</span
                    >
                  </p>
                  @if ((row.versions ?? []).length > 0) {
                    <details class="mt-1 text-xs" data-versions>
                      <summary
                        class="cursor-pointer text-accent"
                        [fieldOf]="row"
                        [qitsField]="marks.versions"
                      >
                        {{ count((row.versions ?? []).length, 'version', 'versions') }}
                      </summary>
                      <table class="mt-1 w-full border-collapse text-left tabular-nums">
                        <thead class="text-fg-muted">
                          <tr>
                            <th class="py-0.5 pr-3 font-semibold" scope="col">Version</th>
                            <th class="py-0.5 pr-3 font-semibold" scope="col">Days</th>
                            <th class="py-0.5 pr-3 text-right font-semibold" scope="col">
                              Peak anon
                            </th>
                            <th class="py-0.5 pr-3 text-right font-semibold" scope="col">
                              cgroup peak (incl. page cache)
                            </th>
                            <th class="py-0.5 pr-3 text-right font-semibold" scope="col">Limit</th>
                            <th class="py-0.5 pr-3 text-right font-semibold" scope="col">
                              OOM kills
                            </th>
                            <th class="py-0.5 text-right font-semibold" scope="col">
                              Limit hits (incl. cache reclaim)
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          @for (version of row.versions ?? []; track version.version) {
                            <tr
                              class="border-t border-line-subtle"
                              [qitsEntity]="version"
                              entityKey="version"
                              data-version
                            >
                              <td class="py-0.5 pr-3 font-mono break-all text-fg">
                                <span [fieldOf]="version" qitsField="version">{{
                                  version.version
                                }}</span>
                                @if (
                                  label(pressure(version)) && pressure(version) !== 'unlimited'
                                ) {
                                  <ui-chip
                                    class="ml-1"
                                    [label]="label(pressure(version))"
                                    [tone]="tone(pressure(version))"
                                    [fieldOf]="version"
                                    [qitsField]="marks.pressure"
                                  />
                                }
                              </td>
                              <td
                                class="py-0.5 pr-3 whitespace-nowrap text-fg-muted"
                                [fieldOf]="version"
                                [qitsField]="marks.days"
                              >
                                {{ days(version) }}
                              </td>
                              <td
                                class="py-0.5 pr-3 text-right font-mono whitespace-nowrap text-fg"
                                [fieldOf]="version"
                                [qitsField]="marks.share"
                              >
                                {{ anon(version) }}
                                @if (share(version)) {
                                  <span class="text-fg-soft">{{ share(version) }}</span>
                                }
                              </td>
                              <td
                                class="py-0.5 pr-3 text-right font-mono whitespace-nowrap text-fg-muted"
                                [fieldOf]="version"
                                [qitsField]="{ derived: ['peakBytes'] }"
                                data-cgroup-peak
                              >
                                {{ bytes(version.peakBytes) }}
                              </td>
                              <td
                                class="py-0.5 pr-3 text-right font-mono whitespace-nowrap text-fg"
                                [fieldOf]="version"
                                [qitsField]="{ derived: ['limitBytes'] }"
                              >
                                {{ limit(version.limitBytes) }}
                              </td>
                              <td
                                class="py-0.5 pr-3 text-right font-mono text-fg"
                                [fieldOf]="version"
                                qitsField="oomKills"
                              >
                                {{ version.oomKills ?? 0 }}
                              </td>
                              <td
                                class="py-0.5 text-right font-mono text-fg"
                                [fieldOf]="version"
                                qitsField="limitHits"
                              >
                                {{ version.limitHits ?? 0 }}
                              </td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </details>
                  }
                </li>
              }
            </ol>
            <p
              class="m-0 px-3 py-8 text-center text-sm text-fg-muted"
              [class]="reportState() === 'loaded' && rows().length === 0 ? 'block' : 'hidden'"
            >
              {{ emptyText() }}
            </p>
          </ui-spinner>
        </section>
      </app-page-layout>
    </div>
  `,
})
export class ObservabilityMemoryPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly windows = MEMORY_DAYS;
  protected readonly defaultDays = DEFAULT_MEMORY_DAYS;
  protected readonly daysLabel = memoryDaysLabel;
  protected readonly pressure = pressureOf;
  protected readonly label = pressureLabel;
  protected readonly tone = pressureTone;
  protected readonly bar = pressureBar;
  protected readonly width = barWidth;
  protected readonly share = sharePercent;
  protected readonly bytes = memoryBytes;
  protected readonly anon = anonBytes;
  protected readonly count = counted;
  protected readonly days = versionDays;
  protected readonly marks = MARKS;

  private readonly params = toSignal(this.route.queryParamMap, { initialValue: null });

  /** What the URL asks for: the window and the service. */
  protected readonly query = computed((): MemoryQuery => ({
    days: memoryDaysOf(this.params()?.get('days')),
    service: this.params()?.get('service') || undefined,
  }));

  /** The daily memory table over the window, in the browser only; the window is always sent. */
  protected readonly report = qitsResource(MEMORY_REPORT, () => {
    const { days, service } = this.query();
    if (!this.browser) return undefined;
    return { query: { days, ...(service ? { service } : {}) } };
  });

  protected readonly reportValue = computed((): MemoryReport =>
    this.report.hasValue() ? (this.report.value() ?? {}) : {},
  );

  /** The services, worst first. */
  protected readonly rows = computed(() => byPressure(this.reportValue().services ?? []));

  protected readonly reportState = computed((): LoadState => loadState(this.report));

  protected readonly refusal = computed(() => refused(this.report));

  /** How many services were OOM-killed, at their limit or near it, of how many. */
  protected readonly summary = computed(() => {
    const rows = this.rows();
    const of = (pressure: MemoryPressure) => rows.filter((row) => pressureOf(row) === pressure);
    const killed = of('oom').length;
    const squeezed = of('limit').length + of('near').length;
    const services = counted(rows.length, 'service', 'services');
    if (killed === 0 && squeezed === 0) return `${services}, none near its limit`;
    const parts = [
      ...(killed > 0 ? [`${killed} OOM-killed`] : []),
      ...(squeezed > 0 ? [`${squeezed} at or near the limit`] : []),
    ];
    return `${services}: ${parts.join(', ')}`;
  });

  /** What an empty answer says, by the lens. */
  protected readonly emptyText = computed(() => {
    const { days, service } = this.query();
    const of = service ? ` of ${service}` : '';
    const window = days === 1 ? 'today' : `in the last ${days} days`;
    return `No container memory${of} was sampled ${window}.`;
  });

  /** Refresh: no domain event follows the table, so it reads it again. */
  protected readonly actions: readonly Action[] = [
    { label: 'Refresh', variant: 'muted', callback: () => this.report.reload() },
  ];

  /** A limit as the page shows it: none read reads as no limit. */
  protected limit(value: number | null | undefined): string {
    const shown = memoryBytes(value);
    return shown === '—' ? 'no limit' : shown;
  }

  /** Puts `change` into the URL's query, which is what reads the report again. */
  protected setQuery(change: Record<string, string | null>): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: change,
      queryParamsHandling: 'merge',
    });
  }
}

/** The marks of what a row computes from its service or version. */
const MARKS = {
  window: { derived: ['from', 'until', 'services'] },
  pressure: {
    derived: ['oomKills', 'limitHits', 'workingSetPeakBytes', 'peakBytes', 'limitBytes'],
  },
  share: { derived: ['workingSetPeakBytes', 'limitBytes'] },
  cgroup: { derived: ['peakBytes', 'peakDay'] },
  days: { derived: ['firstDay', 'lastDay'] },
  versions: { derived: ['versions'] },
} as const;
