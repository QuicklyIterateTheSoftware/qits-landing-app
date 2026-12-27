import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { plainText } from '$core/release/ansi';
import { exit, outcomes, QitsEntity, QitsExit, QitsField } from '@qits/angular';
import type { ReleaseRequestEntry } from '$core/projects/projects.consumes';
import {
  FROZEN_TITLE,
  freezeChip,
  freezeCount,
  nobodyWatching,
  participantsOf,
  queuedBehind,
  releaseRequestRef,
  requestBadge,
  requestItems,
  shortSha,
  utcMinute,
} from '$core/projects/release-requests';
import { isLiveTicking, liveReleaseSeconds, releaseTimingOf } from '$core/release/last-release';
import {
  placementNode,
  placementNow,
  queueChip,
  queueForecastAt,
} from '$core/release/release-steps';
import type { StepTests } from '$core/release/step-tests';
import { ticking } from '$core/time/clock';
import { formatSeconds } from '$core/time/duration';
import { attentionOf, lifecycleSummary } from '$core/release-requests/release-lifecycle';
import { AgentName } from '$patterns/agents/agent-name/agent-name';
import { Chip, chipClass } from '$ui/components/chip/chip';
import { LifecycleLine } from '$ui/components/lifecycle-line/lifecycle-line';
import { TestCountView } from '$ui/components/test-count/test-count';
import { ReleaseWithdraw } from '$patterns/release-requests/release-withdraw/release-withdraw';
import { projectOfItem } from '$core/work/work-ids';

/**
 * One row of the Release Requests page (`li[app-release-request-row]`, qits-2146): a request of
 * the open project's list, as `ProjectReleaseRequests` read it, which the page hands each row.
 *
 * It shows the request's state (or "awaiting approval"), its priority, "nobody watching" for a
 * stopped request the platform opened by itself, its logical id (`<repository>-rr-<n>`; the repository where
 * an older answer has none), what it carries (`requestItems`: per source branch, the work item it
 * names, linked to the item's page, else the branch), when it last changed, its version, its merged
 * commit, who asked (its participants, comma-joined, each agent linked by its readable name,
 * `app-agent-name`, or `–`), the service's detail, and its lifecycle as a line (cog, phase chips,
 * gate shields). The soft feature freeze (epic qits-1580): a frozen request has a
 * `frozen 3/3` chip, a queued one `queued behind <id>` (a link to that request), and an open one
 * that is neither a quiet count of its counted branches (`1/3`). A request that needs a person is
 * ringed, with a link to that check. The logical id and each other branch link to the request's own
 * page, `releases/requests/<logical id>`. Every link is a
 * declared exit (`open-listed-release-request`, epic qits-2000). A request that can still be called
 * off has Withdraw. Beside the state, where the request stands in the platform's order (qits-3953,
 * `queueChip`: `running`, `next #2`, `waiting`), and below, why it waits and when it is predicted to
 * start and finish (`queueForecastAt`). Above that, where it runs and what it does there (qits-3961):
 * its node and its container's memory (`placementNode`), and the step it runs or what it waits for
 * (`placementNow`), with how many tests that step ran so far (`ui-test-count`, qits-5228).
 *
 * The row is a component of its own so that what it shows is traced to the client's answer (its
 * `request` input is a `ReleaseRequestEntry`) and carries the data marks (qits-2141): the row is
 * the request (`qitsEntity` by `id`), each value its field or the fields it is derived from.
 */
@Component({
  selector: 'li[app-release-request-row]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AgentName,
    Chip,
    LifecycleLine,
    QitsEntity,
    QitsExit,
    QitsField,
    ReleaseWithdraw,
    TestCountView,
  ],
  host: {
    class: 'rounded-md border px-3 py-2',
    '[class]':
      "needs().length ? 'border-warning-line bg-warning-soft ring-1 ring-warning-line' : 'border-line bg-surface'",
  },
  template: `
    @let row = request();
    @let badge = badgeOf(row);
    @let first = needs()[0];
    <div class="contents" [qitsEntity]="row" entityKey="qualifiedId">
      <div class="flex flex-wrap items-baseline gap-2">
        <ui-chip
          [label]="badge.label"
          [tone]="badge.tone"
          [fieldOf]="row"
          [qitsField]="{ derived: ['state', 'approvalRequired', 'approvalState'] }"
        />
        @if (place(row.queue); as place) {
          <ui-chip
            [label]="place.label"
            [tone]="place.tone"
            title="Where this request stands in the order the platform runs work"
            [fieldOf]="row"
            [qitsField]="{ derived: ['queue'] }"
            data-queue
          />
        }
        <ui-chip
          [class.hidden]="!row.priority"
          [label]="(row.priority ?? '').toLowerCase()"
          title="The highest priority among this request’s branches"
          [fieldOf]="row"
          [qitsField]="{ derived: ['priority'] }"
        />
        <ui-chip
          [class.hidden]="watched(row)"
          label="nobody watching"
          tone="waiting"
          title="The platform opened this release by itself and it has stopped: it moves again only when somebody pushes a fix"
          [fieldOf]="row"
          [qitsField]="{ derived: ['automatic', 'state'] }"
        />
        @if (frozen(row); as chip) {
          <ui-chip
            [label]="chip.label"
            [tone]="chip.tone"
            [title]="frozenTitle"
            [fieldOf]="row"
            [qitsField]="{ derived: ['featureFreeze'] }"
          />
        }
        @if (behind(row); as ahead) {
          <a
            class="shrink-0 rounded px-1.5 text-[0.6875rem] leading-4 font-semibold whitespace-nowrap no-underline hover:underline"
            [class]="queuedTone"
            [qitsExit]="opening.queuedBehind"
            [exitParams]="{ slug: slug(), requestId: ahead }"
            title="Held back by the feature freeze: this request folds and gates nothing until the one ahead of it has released or been withdrawn"
            [fieldOf]="row"
            [qitsField]="{ derived: ['queuedBehindQualifiedId'] }"
            >queued behind {{ ahead }}</a
          >
        }
        <a
          class="font-semibold break-all text-accent no-underline hover:underline"
          [qitsExit]="opening.request"
          [exitParams]="{ slug: slug(), requestId: ref(row) }"
          [fieldOf]="row"
          [qitsField]="{ derived: ['qualifiedId', 'repoName'] }"
          >{{ row.qualifiedId ?? row.repoName }}</a
        >
        <span class="flex min-w-48 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0.5">
          @for (item of items(row); track item.key) {
            <span
              class="inline-flex min-w-0 items-baseline gap-1"
              data-item
              [fieldOf]="row"
              [qitsField]="itemsMark"
            >
              @if (item.qualifiedId) {
                <a
                  class="font-mono text-sm wrap-anywhere text-accent no-underline hover:underline"
                  [qitsExit]="opening.workItem"
                  [exitParams]="{ slug: itemSlug(item.qualifiedId), id: item.qualifiedId }"
                  data-work-item
                  >{{ item.text }}</a
                >
              } @else {
                <a
                  class="wrap-anywhere text-fg no-underline hover:underline"
                  [qitsExit]="opening.request"
                  [exitParams]="{ slug: slug(), requestId: ref(row) }"
                  >{{ item.text }}</a
                >
              }
            </span>
          }
        </span>
        @if (count(row); as counted) {
          <span
            class="text-xs whitespace-nowrap text-fg-faint"
            title="Counted branches of the feature freeze's threshold: at the threshold, new asks queue behind this request"
            [fieldOf]="row"
            [qitsField]="{ derived: ['featureFreeze'] }"
            >{{ counted }}</span
          >
        }
        <span
          class="text-xs whitespace-nowrap text-fg-muted"
          [fieldOf]="row"
          [qitsField]="{ derived: ['updatedAt'] }"
          >{{ when(row.updatedAt) }}</span
        >
      </div>
      <div class="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-fg-muted">
        <span [class]="row.version ? 'inline' : 'hidden'"
          >version
          <span class="font-mono" [fieldOf]="row" qitsField="version">{{ row.version }}</span></span
        >
        <span
          >merged
          <span class="font-mono" [fieldOf]="row" [qitsField]="{ derived: ['mergedSha'] }">{{
            sha(row.mergedSha) || '–'
          }}</span></span
        >
        <span
          title="Who asked for this release"
          data-participants
          [fieldOf]="row"
          [qitsField]="{ derived: ['participantDetails', 'sources'] }"
        >
          @for (who of participants(row); track $index) {
            <app-agent-name [name]="who.name" [agentId]="who.agentId" [project]="slug()" />
            @if (!$last) {
              <span>, </span>
            }
          } @empty {
            –
          }
        </span>
        @let elapsed = elapsedSeconds();
        @let p95 = timing().p95Seconds;
        @if (elapsed !== undefined || p95 !== undefined) {
          <span
            class="inline-flex items-baseline gap-1 whitespace-nowrap"
            data-release-timing
            [fieldOf]="row"
            [qitsField]="{ derived: ['releaseSeconds', 'p95ReleaseSeconds', 'timing'] }"
          >
            @if (elapsed !== undefined) {
              <span
                class="font-mono text-fg-soft"
                [title]="
                  timing().paused
                    ? 'Elapsed active release duration (paused in queue or waiting on approval)'
                    : 'Active release duration (excluding queue and approval waits)'
                "
                >{{ duration(elapsed) }}{{ timing().paused ? ' (paused)' : '' }}</span
              >
            }
            @if (p95 !== undefined) {
              <span class="font-mono text-fg-faint" title="Historical p95 release duration"
                >{{ elapsed !== undefined ? '· ' : '' }}p95 {{ duration(p95) }}</span
              >
            }
          </span>
        }
        <ui-lifecycle-line
          [points]="summary(row)"
          [fieldOf]="row"
          [qitsField]="{ derived: ['pipeline', 'qualityGates', 'state'] }"
        />
        @if (first) {
          <a
            class="inline-flex items-center gap-1 font-semibold text-warning no-underline hover:underline"
            [qitsExit]="opening.attention"
            [exitParams]="{ slug: slug(), requestId: ref(row) }"
            [exitFragment]="first.anchor"
            [fieldOf]="row"
            [qitsField]="{ derived: ['pipeline', 'qualityGates', 'state'] }"
          >
            <svg
              viewBox="0 0 24 24"
              class="size-4 shrink-0"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3 2.5 20h19z" />
              <path d="M12 10v4M12 17v.01" />
            </svg>
            {{ first.action }} · {{ first.label }}
          </a>
        }
        <app-release-withdraw class="ml-auto" [request]="row" />
      </div>
      @if (now(row.placement); as now) {
        <p
          class="mt-1 mb-0 flex flex-wrap items-baseline gap-x-2 text-xs break-words"
          [fieldOf]="row"
          [qitsField]="{ derived: ['placement'] }"
          data-placement
        >
          @if (node(row.placement); as node) {
            <span
              class="font-mono text-fg-soft"
              title="The node this request runs on, and its container’s memory"
              data-node
              >{{ node }}</span
            >
          }
          <span
            [class]="
              now.running ? 'font-semibold text-success-strong' : 'font-semibold text-fg-soft'
            "
            data-now
            >{{ now.label }}</span
          >
          @if (now.running && tests(); as tests) {
            <ui-test-count
              [tests]="tests"
              live
              [fieldOf]="row"
              [qitsField]="{ derived: ['placement', 'placement.tests'] }"
              data-tests
            />
          }
        </p>
      }
      @if (row.queue?.reason || forecast(row.queue)) {
        <p
          class="mt-1 mb-0 flex flex-wrap gap-x-3 text-xs break-words text-fg-soft"
          [fieldOf]="row"
          [qitsField]="{ derived: ['queue', 'queue.reason'] }"
          data-queue-note
        >
          @if (row.queue?.reason) {
            <span>{{ row.queue?.reason }}</span>
          }
          @if (forecast(row.queue); as forecast) {
            <span class="text-fg-muted">{{ forecast }}</span>
          }
        </p>
      }
      <p
        class="mt-1 mb-0 text-sm break-words text-fg-soft"
        [class]="row.detail ? 'block' : 'hidden'"
        [fieldOf]="row"
        [qitsField]="{ derived: ['detail'] }"
      >
        {{ plain(row.detail) }}
      </p>
    </div>
  `,
})
export class ReleaseRequestRow {
  /** The request, as the project's list answered it. */
  readonly request = input.required<ReleaseRequestEntry>();
  /** The open project's slug, the links' param; a work item's link takes its own project's. */
  readonly slug = input.required<string>();

  /** The running step's test count, where the page has a newer one than the request (qits-5228). */
  readonly liveTests = input<StepTests | undefined>();
  protected readonly tests = computed(() => this.liveTests() ?? this.request().placement?.tests);

  protected readonly summary = lifecycleSummary;
  protected readonly plain = plainText;
  /** What a request carries (`requestItems`), from its source branches. */
  protected readonly itemsMark = { derived: ['sources'] } as const;
  protected readonly badgeOf = requestBadge;
  protected readonly when = utcMinute;
  protected readonly sha = shortSha;
  protected readonly ref = releaseRequestRef;
  protected readonly frozen = freezeChip;
  protected readonly frozenTitle = FROZEN_TITLE;
  protected readonly count = freezeCount;
  protected readonly behind = queuedBehind;
  protected readonly queuedTone = chipClass('waiting');
  protected readonly items = requestItems;
  protected readonly participants = participantsOf;
  protected readonly place = queueChip;
  protected readonly forecast = queueForecastAt;
  protected readonly node = placementNode;
  protected readonly now = placementNow;
  protected readonly duration = formatSeconds;

  /** Extracted finalized/live timing and historical p95 for this request (qits-4160). */
  protected readonly timing = computed(() => releaseTimingOf(this.request()));
  /** Ticks once a second while this request is actively executing in the browser. */
  private readonly clock = ticking(() => isLiveTicking(this.timing().activeStartedAtMs));
  /** Current release duration in whole seconds (finalized, paused, or live-ticking). */
  protected readonly elapsedSeconds = computed(() =>
    liveReleaseSeconds(this.timing(), this.clock()),
  );

  /** What in the request needs a person: the row is ringed, and links the first. */
  protected readonly needs = computed(() => attentionOf(this.request()));

  /**
   * Where a row leads (epic qits-2000): the request's page (its name, a branch it carries), the request
   * it is queued behind, the check that needs a person (the request's page at that check's
   * anchor), and the work item an item names.
   */
  protected readonly opening = outcomes('open-listed-release-request', {
    request: exit('projects/:slug/releases/requests/:requestId'),
    queuedBehind: exit('projects/:slug/releases/requests/:requestId'),
    attention: exit('projects/:slug/releases/requests/:requestId'),
    workItem: exit('projects/:slug/work/detail/:id'),
  });

  /** The slug of the item's own project, for its link; the open one's when the id names none. */
  protected itemSlug(qualifiedId: string): string {
    return projectOfItem(qualifiedId) ?? this.slug();
  }

  protected watched(request: ReleaseRequestEntry): boolean {
    return !nobodyWatching(request);
  }
}
