import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import { readSettled } from '$core/events/live-changes';
import { isAway } from '$core/events/live-subjects';
import { formatBytes } from '$core/artifacts/artifact-listings';
import { mayNameRequest } from '$core/projects/release-request-events';
import { followStepEnds } from '$core/release/live-reads';
import { followRequest } from '$core/release/release-live';
import { RELEASE_STEP_EVENTS } from '$core/release/release-step-events';
import { formatInstant } from '$core/release-requests/release-request-model';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import { readAddressOf, sameAddress } from '$core/release-requests/release-request-writes';
import {
  average,
  coresText,
  peak,
  shownSteps,
  usageByNode,
  waitText,
  type NodeUsage,
} from '$core/release-requests/usage';
import { RELEASE_USAGE } from '$core/release-requests/usage.operations';
import { loadState } from '$core/resources/load-state';
import { formatSeconds } from '$core/time/duration';
import { AreaChart, type AreaPoint, type AreaSeries } from '$ui/components/area-chart/area-chart';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';

/** `12.5 MiB/s`. */
const rateText = (bytes: number): string => `${formatBytes(bytes)}/s`;

/** The legend: this request, then the rest of the node where the points have it. */
function legend(points: readonly AreaPoint[], text: (series: number) => string): AreaSeries[] {
  const series: AreaSeries[] = [{ name: 'this request', tone: 'own', value: text(0) }];
  if (points.some((point) => (point.values?.length ?? 0) > 1)) {
    series.push({ name: 'rest of the node', tone: 'rest', value: text(1) });
  }
  return series;
}

/**
 * What a release request used of its node, on its Reports tab (qits-5539): CPU, disk writes a second
 * and memory over time, each under what everything else on the node used, so a bottleneck shows at a
 * glance. The total written is this request's alone. Below, the same by step, and what the node was
 * short of while a step ran. Information only, never a gate.
 *
 * Image builds run in the node's shared builder, so they count for the rest of the node.
 *
 * Staleness (qits-5566): read again when a step of the request ended, as its live stream tells, or,
 * without a stream, after the events of its steps (`RELEASE_STEP_EVENTS`).
 *
 * Marks (qits-2141): every part is derived from the answer's `totals`, `containers` or `steps`.
 */
@Component({
  selector: 'app-release-usage',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AreaChart, EmptyText, LoadFailure, QitsEntityList, QitsField, Spinner],
  host: { class: 'block' },
  template: `
    <section
      class="rounded-md border border-line bg-surface px-3 py-2"
      aria-labelledby="release-usage"
    >
      <h2 id="release-usage" class="m-0 mb-1 text-base font-semibold">CPU, disk and memory</h2>
      <ui-load-failure
        message="What this request used could not be read."
        [class.hidden]="state() !== 'error'"
        (retry)="usage.reload()"
      />
      <ui-spinner
        [state]="state()"
        class="min-h-8"
        [class.hidden]="state() === 'error'"
        [qitsEntityList]="usage"
      >
        @if (answer(); as answer) {
          @if (nodes().length) {
            <p
              class="mt-0 mb-3 text-sm text-fg-soft"
              [fieldOf]="answer"
              [qitsField]="marks.totals"
              data-totals
            >
              Used {{ seconds(answer.totals.cpuSeconds) }} of CPU time in
              {{ seconds(answer.totals.seconds) }}, wrote {{ bytes(answer.totals.writtenBytes) }} to
              disk and held up to {{ bytes(answer.totals.peakMemoryBytes) }} of memory. Image builds
              count for the rest of the node.
            </p>
          } @else {
            <p
              uiEmptyText
              class="m-0 py-2 text-sm text-fg-muted"
              [fieldOf]="answer"
              [qitsField]="marks.nodes"
              data-none
            >
              Nothing was measured yet: the first numbers come when a step runs.
            </p>
          }
          @for (node of nodes(); track $index) {
            <div
              class="mb-4 flex flex-col gap-3"
              [fieldOf]="answer"
              [qitsField]="marks.nodes"
              data-node
            >
              <p class="m-0 text-sm">
                <strong>{{ node.usage.name ?? 'Unknown node' }}</strong>
                <span class="text-fg-muted">
                  · {{ cores(node.usage.cores) }}
                  @if (node.usage.memoryBytes) {
                    · {{ bytes(node.usage.memoryBytes) }} of memory
                  }
                  @if (node.usage.others.length) {
                    · also there: {{ node.usage.others.join(', ') }}
                  }
                </span>
              </p>
              <ui-area-chart
                label="CPU"
                free="free"
                [series]="node.cpu"
                [points]="node.usage.cpu"
                [max]="node.usage.cores"
                [formatValue]="cores"
              />
              <ui-area-chart
                [label]="node.usage.diskEstimated ? 'Disk writes (estimate)' : 'Disk writes'"
                [series]="node.disk"
                [points]="node.usage.disk"
                [formatValue]="rate"
              />
              <ui-area-chart
                label="Memory"
                free="free"
                [series]="node.memory"
                [points]="node.usage.memory"
                [max]="node.usage.restOfMemory ? node.usage.memoryBytes : null"
                [formatValue]="bytes"
              />
            </div>
          }
          @if (steps().length) {
            <h3 class="mt-3 mb-1 text-sm font-semibold">By step</h3>
            <div class="overflow-x-auto">
              <table class="w-full border-collapse text-left text-sm">
                <thead class="text-xs text-fg-muted">
                  <tr>
                    @for (name of columns; track name) {
                      <th class="py-1 pr-4 font-normal whitespace-nowrap">{{ name }}</th>
                    }
                  </tr>
                </thead>
                <tbody class="tabular-nums">
                  @for (step of steps(); track step.stepRunId) {
                    <tr
                      class="border-t border-line-subtle"
                      [fieldOf]="answer"
                      [qitsField]="marks.steps"
                      data-step
                    >
                      <td
                        class="py-1 pr-4"
                        [title]="step.worktree + ', ' + instant(step.startedAt)"
                      >
                        {{ step.step }}
                        @if (step.state === 'FAILED') {
                          <strong class="text-danger">FAILED</strong>
                        }
                        @if (step.shared) {
                          <span
                            class="text-xs text-fg-muted"
                            title="Another step ran in the same container, so the numbers are of both."
                            >shared</span
                          >
                        }
                      </td>
                      <td class="py-1 pr-4 whitespace-nowrap">{{ seconds(step.seconds) }}</td>
                      <td class="py-1 pr-4 whitespace-nowrap">{{ cores(step.cores) }}</td>
                      <td class="py-1 pr-4 whitespace-nowrap">{{ cores(step.otherCores) }}</td>
                      <td class="py-1 pr-4 whitespace-nowrap">{{ bytes(step.writtenBytes) }}</td>
                      <td class="py-1 whitespace-nowrap">{{ wait(step) }}</td>
                    </tr>
                    @if (step.shortage; as shortage) {
                      <tr [fieldOf]="answer" [qitsField]="marks.steps" data-shortage>
                        <td class="pb-1 text-warning-strong" [attr.colspan]="columns.length">
                          {{ shortage }}
                        </td>
                      </tr>
                    }
                  }
                </tbody>
              </table>
            </div>
          }
        }
      </ui-spinner>
    </section>
  `,
})
export class ReleaseUsage {
  /** The request on show. */
  readonly request = input.required<ReleaseRequest>();

  private readonly address = computed(() => readAddressOf(this.request()), { equal: sameAddress });

  /** The request's live stream (qits-5566); its steps' ends read this again. */
  private readonly live = followRequest(() => this.address()?.path.requestId);

  protected readonly usage = qitsResource(
    readSettled(RELEASE_USAGE, () => this.live()),
    this.address,
    {
      refreshOn: {
        names: RELEASE_STEP_EVENTS,
        when: (event): boolean =>
          isAway(this.live()) && mayNameRequest(event, this.request().qualifiedId),
      },
    },
  );

  constructor() {
    followStepEnds(this.live, this.usage);
  }

  protected readonly state = computed(() => loadState(this.usage));
  protected readonly answer = computed(() =>
    this.usage.hasValue() ? this.usage.value() : undefined,
  );

  protected readonly nodes = computed(() => {
    const answer = this.answer();
    return (answer ? usageByNode(answer) : []).map((usage: NodeUsage) => ({
      usage,
      cpu: legend(usage.cpu, (i) => `${coresText(average(usage.cpu, i))} on average`),
      disk: legend(usage.disk, (i) => {
        const most = `${rateText(peak(usage.disk, i))} at most`;
        return i === 0 ? `${formatBytes(usage.writtenBytes)} in total, ${most}` : most;
      }),
      memory: legend(usage.memory, (i) => `${formatBytes(peak(usage.memory, i))} at most`),
    }));
  });
  protected readonly steps = computed(() => shownSteps(this.answer()?.steps ?? []));

  protected readonly columns = ['Step', 'Took', 'CPU', 'CPU of others', 'Written', 'Waited'];
  protected readonly marks = MARKS;
  protected readonly bytes = formatBytes;
  protected readonly cores = coresText;
  protected readonly rate = rateText;
  protected readonly seconds = formatSeconds;
  protected readonly instant = formatInstant;
  protected readonly wait = waitText;
}

const MARKS = {
  totals: { derived: ['totals'] },
  nodes: { derived: ['containers'] },
  steps: { derived: ['steps'] },
} as const;
