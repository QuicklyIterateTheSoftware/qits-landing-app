import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common';
import { isAway } from '$core/events/live-subjects';
import { plainText } from '$core/release/ansi';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  Injector,
  input,
  PLATFORM_ID,
  signal,
  untracked,
} from '@angular/core';
import { readAddressOf, sameAddress } from '$core/release-requests/release-request-writes';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
} from '@qits/angular';
import { map } from 'rxjs';
import {
  threadOfAnchor,
  threadsParams,
  unresolvedThreads,
} from '$core/release-requests/release-threads';
import { RELEASE_THREADS } from '$core/release-requests/release-threads.operations';
import type { EligibilityRead } from '$core/release-requests/approval-requirements';
import {
  OPEN_RELEASE_REQUEST,
  type OpenReleaseRequest,
} from '$core/release-requests/open-release-request';
import {
  APPROVAL_ELIGIBILITY,
  RELEASE_ARTIFACTS,
  RELEASE_AUTOMATIONS,
  RELEASE_COMMITS,
  RELEASE_REQUEST,
} from '$core/release-requests/release-request.operations';
import { loadState } from '$core/resources/load-state';
import { owedReload } from '$core/resources/owed-reload';
import { isMissing } from '$core/resources/resource-family';
import {
  affectsReleaseRequest,
  RELEASE_AUTOMATION_EVENTS,
  RELEASE_REQUEST_EVENTS,
  RELEASE_THREAD_EVENTS,
} from '$core/projects/release-request-events';
import { isOpenRequest } from '$core/projects/release-request-states';
import {
  FROZEN_TITLE,
  freezeFact,
  nobodyWatching,
  participantsOf,
  queuedBehind,
  queuedNext,
  requestBadge,
  requestItems,
} from '$core/projects/release-requests';
import { ProjectScope } from '$core/projects/project-scope';
import { SelectedProject } from '$core/projects/selected-project';
import { PROJECT_REPOSITORIES } from '$core/repositories/repository-records.operations';
import { movesWrapper } from '$core/repositories/wrapper-commits';
import type {
  ReleaseArtifact,
  ReleaseRequest,
} from '$core/release-requests/release-request.consumes';
import {
  DEFAULT_MAIN_BRANCH,
  formatInstant,
  formatRelativeTime,
  hasReleased,
  isSettled,
  NONE,
  priorityBadge,
  releaseDetail,
  shortShaOrNone,
  sourceMoves,
} from '$core/release-requests/release-request-model';
import { artifactLinks, releaseLinks, type AppLink } from '$core/release-requests/release-links';
import { PlatformOrigins } from '$core/platform/platform-origins';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { AgentName } from '$patterns/agents/agent-name/agent-name';
import { Chip } from '$ui/components/chip/chip';
import { BranchBoxesView, type CommitEntry } from '$ui/components/branch-boxes/branch-boxes';
import { branchBoxes, hasParents, unsortedBoxes } from '$core/release-requests/branch-boxes';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';
import { TestCountView } from '$ui/components/test-count/test-count';
import { CommitChangesView } from '$patterns/release-requests/commit-changes/commit-changes';
import { ReleaseChangesView } from '$patterns/release-requests/release-changes/release-changes';
import { ReleaseBuilds } from '$patterns/release-requests/release-builds/release-builds';
import { ReleaseContracts } from '$patterns/release-requests/release-contracts/release-contracts';
import { ReleaseEntities } from '$patterns/release-requests/release-entities/release-entities';
import { ReleaseUsage } from '$patterns/release-requests/release-usage/release-usage';
import { ReleaseCoverage } from '$patterns/release-requests/release-coverage/release-coverage';
import { ReleaseParity } from '$patterns/release-requests/release-parity/release-parity';
import { ReleaseTests } from '$patterns/release-requests/release-tests/release-tests';
import { ReleaseThreadsView } from '$patterns/release-requests/release-threads/release-threads';
import { ReleaseLifecycle } from '$patterns/release-requests/release-lifecycle/release-lifecycle';
import { releaseTabOf, releaseTabs, type ReleaseTab } from '$core/release-requests/release-tabs';
import { ReleaseLaneHeader } from '$patterns/release-requests/release-lane-header/release-lane-header';
import { isLiveTicking, liveReleaseSeconds, releaseTimingOf } from '$core/release/last-release';
import { answeredLive, followRows } from '$core/release/live-reads';
import { followRequest } from '$core/release/release-live';
import { RELEASE_STEP_EVENTS } from '$core/release/release-step-events';
import { liveStepTests, readRunningSteps } from '$core/release/live-step-tests';
import { placementCountsTests } from '$core/release/step-tests';
import { ticking } from '$core/time/clock';
import { formatSeconds } from '$core/time/duration';
import {
  placementNode,
  placementNow,
  queueChip,
  queueForecastAt,
} from '$core/release/release-steps';
import { ReleaseApprovalActions } from '$patterns/release-requests/release-approval-actions/release-approval-actions';
import { ReleaseWithdraw } from '$patterns/release-requests/release-withdraw/release-withdraw';
import { ReleaseDeployHold } from '$patterns/release-requests/release-deploy-hold/release-deploy-hold';
import { ReleaseRelocate } from '$patterns/release-requests/release-relocate/release-relocate';
import { rereadAfterFollowLag } from '$core/events/reread-after-follow-lag';
import { StepLog, type LoggedStep } from '$patterns/release-requests/step-log/step-log';
import { FailureList } from '$ui/components/failure-list/failure-list';
import { stepFailures } from '$core/release/step-failures';
import {
  departureLine,
  departureReason,
  goneUpstreams,
  holdingUpstreams,
} from '$core/release-requests/upstream-departures';
import { staleReadNote } from '$core/release-requests/stale-read';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import {
  type RepositoryRef,
  repositoryRef,
  sameRepository,
} from '$core/repositories/repository-ref';
import { projectOfItem } from '$core/work/work-ids';

const PRIORITY_TITLE =
  'The highest priority among this request’s branches. Nothing is reordered by it yet.';

const UNATTENDED_TITLE =
  'The platform opened this release by itself, so nobody is waiting on it. It has stopped and will only ' +
  'move again when somebody pushes a fix.';

/**
 * One release request, whole (ported from qits-projects-frontend's `release-request-detail-page`):
 * the body both `/releases/requests/<requestId>` (`ReleaseRequestPage`) and a
 * repository's `/projects/<slug>/components/<repo>/release-requests/<requestId>`
 * (`RepositoryReleaseRequestPage`, qits-2506, `repo` set) mount. The links that lead back or to
 * another request stay under the route that mounted it (`leavingRepository`,
 * `relatedInRepository` when `repo` is set); the tabs only change `?tab=`.
 *
 * The URL names only the request, by its logical id (an old link's uuid is replaced first,
 * `releaseRequestIdToQualifiedId`; `qualifiedId`,
 * `<repository>-rr-<n>`), so the page reads that one request, of whichever project, through its own
 * `qitsResource` over `RELEASE_REQUEST` (`getReleaseRequestByRef`, qits-2146), whatever its state
 * or age, in the browser only. Every later read and change is addressed by the answer's logical
 * id and its project's slug (`addressOf`), so a link with the uuid goes on by the logical id: the fold's commits (`RELEASE_COMMITS`) and CI verdicts (`COMMIT_BUILDS`), read once
 * per fold; what it published (`RELEASE_ARTIFACTS`), read once released; what the viewer may
 * approve (`APPROVAL_ELIGIBILITY`), read once per fold and set of requirements; the fold's
 * automations (`RELEASE_AUTOMATIONS`, qits-5158), read on the overview, once per fold and again after
 * a re-run or a waiver; the repository's
 * newest runs (`REPOSITORY_RUNS`); and the project's repositories (`PROJECT_REPOSITORIES`: where
 * the repository is mounted, its main branch, which is the wrapper). Each is the page's own
 * resource. The page provides itself as `OPEN_RELEASE_REQUEST`: a change made below it (approve,
 * decline, withdraw, a priority, a move, an override, a waiver, a re-run, each a `qitsMutation`)
 * puts the request it answered in place of the one on show (`put`), and the reads that follow it
 * follow. The head names
 * the request by its logical id, and its title says what the request carries (`requestItems`: its
 * source branches, each work item one names linked). The facts say who asked:
 * its participants, comma-joined. An agent that asked, moved a source, approved, held the deploy or
 * commented is linked by its readable name (`app-agent-name`, qits-5274). A request the project does not have (404) is "not found" here; a
 * read that fails otherwise says so, with Retry. A read again that fails keeps what is shown, and a
 * note over it says when that was read and why the read again failed, with Retry (qits-5166); it
 * goes once a read answers.
 *
 * Between two answers (a read again, or a change's `put`), an upstream request that held the
 * upstream-in-flight gate and no longer does is said on that step (qits-5166,
 * `upstream-departures.ts`): overridden here (`app-upstream-override`'s `overridden`), or, read
 * once through `RELEASE_REQUEST`, released, folded again, overridden elsewhere, or ended. The
 * sentences stay while the URL names the same request.
 *
 * Seven tabs, in `?tab=`. The overview: the head, the facts, the release's whole lifecycle, the
 * release and what it published. Builds (qits-3929, `app-release-builds`): every fold the request
 * landed on, the current one first and the earlier ones newest first, each with its build verdict,
 * its release and attempts, its phases and its pipelines, read only while the tab is open. Tests
 * (qits-5226, `app-release-tests`): the newest full test report, read only while the tab is open.
 * Commits: the commits the fold brought in, as a graph of cards under its sources (each opens its
 * changeset below the graph). Changes: what the fold changes, file by file (`?path=`).
 * Comments (qits-3668, `app-release-threads`): its review threads, the label counting the unresolved
 * ones from the request's own `threads-resolved` requirement. Reports: what the
 * request changes of the contracts and the database tables and which of its lines no test ran
 * (qits-5227, `app-release-contracts`, `app-release-entities`, `app-release-coverage`), what it used of
 * its node (qits-5539, `app-release-usage`), then the fold's feature parity report (qits-3721,
 * `app-release-parity`), each read only while the tab is open. The lifecycle is on the overview only;
 * the head (title, chips, tabs) is on every tab.
 *
 * The overview shows the request's current fold (`mergedSha`) alone: its phases and gates are the
 * request's own, which qits-release scopes to that fold, and nothing of an earlier fold is merged
 * in (an earlier fold's PUBLISH that FAILED is history, on the Builds tab). A re-fold reads the
 * fold's commits again. The Commits tab's label counts the commits.
 * The facts say the soft feature freeze in force (epic qits-1580: counted branches of the
 * threshold, frozen, and which level set it, or "off") and link the request it is queued behind,
 * or the one queued behind it; the commit graph marks each source counted toward it or joined past
 * it.
 * Below the lifecycle, the new release service's mirror of the request (`app-shadow-release`,
 * qits-3380): what qits-release-service does for it in shadow, read by the panel itself.
 * Above the lifecycle, the deploy hold (`app-release-deploy-hold`, qits-3087): whether the
 * release is deployed by hand, switched before the request releases, with who switched it and why.
 * The page holds the ONE read of the review threads (`RELEASE_THREADS`), made only while Comments or
 * Changes is open, because the service marks what it answers as read; both tabs take it as an input
 * and put a write's answer into it.
 * Withdraw sits in the page's actions while the request can be called off, and Move beside it
 * (`app-release-relocate`, qits-3964) sends the request to a node with room. Each source's header
 * offers "Move to next request" where the branch may move (qits-1665, `ReleaseLaneHeader`), and
 * the overview lists the sources moved into or out of the request (`sourceMoves`: the branch, the
 * request it left and the one it joined, each linked, who moved it, why and when); an older
 * qits-projects answers no moves, and nothing is listed.
 *
 * Every link into the app is a declared exit (epic qits-2000): the work it carries
 * (`open-release-request-work`), the list (`leave-release-request`) and the other requests it names
 * (`open-related-release-request`). The tabs only change `?tab=` on this page, so they declare
 * nothing.
 *
 * On a repository's request the lifecycle follows the facts; on the project's estate release (its
 * wrapper repository) it comes first, because there the open question is the approval.
 *
 * Marks (qits-2141): the head's items and the request's content are the request (`qitsEntity` by
 * `qualifiedId`, its source `RELEASE_REQUEST`), each value its field or the fields it is derived from; the
 * Commits tab names the commits' read, the published artifacts theirs (each an entity by `name`),
 * each moved source is one by its branch.
 *
 * Staleness (qits-5566): the request's live stream at qits-release (`followRequest`) brings the
 * request and its automations as their doors answer them, so neither door is read beside it
 * (`answeredLive`, `followRows`); what they held stays on show while the stream is opened again. Its
 * threads have no rows there: their own events, and a new fold, read them again while their tab is
 * open.
 *
 * While there is no stream (`isAway`: an older qits-release, or one that does not answer), each
 * resource's `refreshOn` (qits-1270): `RELEASE_REQUEST_EVENTS` that name this
 * request (`releaseRequestQualifiedId`: `ReleaseRequestStateChanged`, `ReleaseRequestChanged`,
 * `SCMRelease`), a `SoftwareRelease` naming it, or, naming none, of its repository and version, and while it is RELEASED a
 * deployment of its version
 * (`affectsReleaseRequest`), and its steps' outcomes (`RELEASE_STEP_EVENTS` naming it; where it
 * runs and what it does there in between only the stream tells, qits-5566), and a comment on or a resolve of one of its review threads
 * (`RELEASE_THREAD_EVENTS`, qits-3668), and a change of one of its automations
 * (`RELEASE_AUTOMATION_EVENTS`, qits-5158: their gate moves with them) → this request, at most once a second; its commits and verdicts are
 * read again only for a new fold (their params), its artifacts once. An event about another
 * request of the project reads nothing. An automation's change, a state move or a change of the
 * request → its automations, while the overview is open. The threads'
 * events, and a state move or change of the request (a new fold moves the anchors) → its threads,
 * while Comments or Changes is open. The project's repositories follow a `SCMPublishCommit` to
 * the wrapper's main branch (`movesWrapper`). No event tells how many tests the running step ran
 * (qits-5228): while the request runs a step that may have tests, its running steps alone are read
 * every 10 s for it (`liveStepTests`), and none of the reads above is made for it.
 */
/**
 * What the request itself is read again after: its own events, and its steps' (qits-3961: a step
 * that starts, waits or ends moves where the request runs and what it does there), and its review
 * threads' (qits-3668: they move its gates and requirements), and its automations' (qits-5158: they
 * move their gate).
 */
const REQUEST_PAGE_EVENTS: readonly string[] = [
  ...new Set<string>([
    ...RELEASE_REQUEST_EVENTS,
    ...RELEASE_STEP_EVENTS,
    ...RELEASE_THREAD_EVENTS,
    ...RELEASE_AUTOMATION_EVENTS,
  ]),
];

/** What the open threads are read again after: their own events, and a new fold, which moves them. */
const THREADS_EVENTS: readonly string[] = [
  ...RELEASE_THREAD_EVENTS,
  'ReleaseRequestStateChanged',
  'ReleaseRequestChanged',
];

/** What the open automations are read again after; a new fold reads them by itself. */
const AUTOMATIONS_EVENTS: readonly string[] = [
  ...RELEASE_AUTOMATION_EVENTS,
  'ReleaseRequestStateChanged',
  'ReleaseRequestChanged',
];

@Component({
  selector: 'app-release-request-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: OPEN_RELEASE_REQUEST, useExisting: ReleaseRequestView }],
  imports: [
    ActionButton,
    AgentName,
    Chip,
    CommitChangesView,
    BranchBoxesView,
    NgTemplateOutlet,
    PageLayoutComponent,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    ReleaseApprovalActions,
    ReleaseBuilds,
    ReleaseChangesView,
    ReleaseContracts,
    ReleaseEntities,
    ReleaseCoverage,
    ReleaseUsage,
    ReleaseParity,
    ReleaseTests,
    ReleaseDeployHold,
    ReleaseRelocate,
    ReleaseLifecycle,
    ReleaseThreadsView,
    ReleaseLaneHeader,
    ReleaseWithdraw,
    RouterLink,
    LoadFailure,
    Spinner,
    StepLog,
    FailureList,
    TestCountView,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout>
        @if (row(); as request) {
          <!-- One root node: an @if with more is not projected into the heading (NG8011). -->
          <ng-container uiPageActions>
            <app-release-relocate [request]="request" />
            <app-release-withdraw [request]="request" />
            <app-release-approval-actions [request]="request" [eligibility]="eligibility()" />
          </ng-container>
        }
        <div uiPageHeader class="flex min-w-0 flex-wrap items-baseline gap-2">
          <h1
            class="m-0 flex min-w-48 flex-1 flex-wrap items-baseline gap-x-4 gap-y-1 text-3xl leading-[1.1] font-bold break-words"
          >
            @if (row(); as request) {
              @for (item of itemsOf(request); track item.key) {
                <span
                  class="inline-flex min-w-0 items-baseline gap-2"
                  data-item
                  [qitsEntity]="request"
                  entityKey="qualifiedId"
                  [entitySource]="read"
                  [fieldOf]="request"
                  [qitsField]="marks.items"
                >
                  @if (item.qualifiedId) {
                    <a
                      class="font-mono text-xl wrap-anywhere text-accent no-underline hover:underline"
                      [qitsExit]="work.item"
                      [exitParams]="{ id: item.qualifiedId }"
                      data-work-item
                      >{{ item.text }}</a
                    >
                  } @else {
                    <span class="break-words">{{ item.text }}</span>
                  }
                </span>
              } @empty {
                Release request
              }
            } @else {
              Release request
            }
          </h1>
        </div>
        <p class="mt-0 mb-4 text-sm">
          @if (repo(); as repo) {
            <a
              class="text-accent no-underline hover:underline"
              [qitsExit]="leavingRepository.list"
              [exitParams]="{ slug: slug(), repo: repo }"
              [exitCurrent]="null"
              >← Release requests</a
            >
          } @else {
            <a
              class="text-accent no-underline hover:underline"
              [qitsExit]="leaving.list"
              [exitQueryParams]="scope.query()"
              [exitCurrent]="null"
              >← Release requests</a
            >
          }
        </p>
        <p class="m-0 text-sm text-fg-soft" [class.hidden]="!missing()">
          There is no release request {{ requestId() }}{{ slugOfPage() ? ' in this project' : '' }}.
        </p>
        <ui-load-failure
          message="This release request could not be read."
          [class.hidden]="state() !== 'error'"
          (retry)="retry()"
        />
        <ui-spinner
          [state]="state()"
          class="min-h-48"
          [class.hidden]="missing() || state() === 'error'"
        >
          @if (row(); as request) {
            <!-- A read again failed: what is shown stays, and says how old it is (qits-5166). -->
            @if (staleNote(); as note) {
              <div
                class="mb-3 flex flex-wrap items-center gap-3 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm"
                role="status"
                data-stale-read
              >
                <span class="min-w-48 flex-1 break-words">{{ note }}</span>
                <ui-action-button [action]="retryAction" />
              </div>
            }
            <div
              class="contents"
              [qitsEntity]="request"
              entityKey="qualifiedId"
              [entitySource]="read"
            >
              @let badge = badgeOf(request);
              <div class="flex flex-wrap items-center gap-2">
                <ui-chip
                  [label]="badge.label"
                  [tone]="badge.tone"
                  [fieldOf]="request"
                  [qitsField]="marks.badge"
                />
                @if (priority(request); as chip) {
                  <ui-chip
                    [label]="chip.label"
                    [tone]="chip.tone"
                    [title]="priorityTitle"
                    [fieldOf]="request"
                    [qitsField]="{ derived: ['priority'] }"
                  />
                }
                @if (unattended(request)) {
                  <ui-chip label="nobody watching" tone="waiting" [title]="unattendedTitle" />
                }
                <span
                  class="font-semibold break-all text-fg"
                  [fieldOf]="request"
                  [qitsField]="{ derived: ['qualifiedId', 'repoName'] }"
                  >{{ request.qualifiedId ?? request.repoName }}</span
                >
                @if (place(request.queue); as place) {
                  <ui-chip
                    [label]="place.label"
                    [tone]="place.tone"
                    title="Where this request stands in the order the platform runs work"
                    [fieldOf]="request"
                    [qitsField]="marks.place"
                    data-queue
                  />
                }
                <a
                  class="text-sm text-accent no-underline hover:underline"
                  [qitsExit]="builds.request"
                  [exitQueryParams]="{ request: request.qualifiedId }"
                  [fieldOf]="request"
                  [qitsField]="marks.builds"
                  title="This request’s steps on the project’s Builds page"
                  data-builds
                  >Builds page</a
                >
                @if (watching()) {
                  <span class="text-xs whitespace-nowrap text-fg-muted" role="status"
                    >Watching for changes…</span
                  >
                }
              </div>

              @if (now(request.placement); as now) {
                <p
                  class="mt-2 mb-0 flex flex-wrap items-baseline gap-x-2 text-sm break-words"
                  [fieldOf]="request"
                  [qitsField]="marks.placement"
                  data-placement
                >
                  @if (node(request.placement); as node) {
                    <span
                      class="font-mono text-fg-soft"
                      title="The node this request runs on, and its container’s memory"
                      data-node
                      >{{ node }}</span
                    >
                  }
                  @if (now.running && request.placement?.stepRunId) {
                    <a
                      class="font-semibold text-success-strong no-underline hover:underline"
                      [qitsExit]="steps.step"
                      [exitParams]="{ stepRunId: '' + request.placement?.stepRunId }"
                      title="The step it runs now, with its terminal output"
                      data-now
                      >{{ now.label }}</a
                    >
                  } @else {
                    <span
                      [class]="
                        now.running
                          ? 'font-semibold text-success-strong'
                          : 'font-semibold text-fg-soft'
                      "
                      data-now
                      >{{ now.label }}</span
                    >
                  }
                  @if (now.running && tests(); as tests) {
                    <ui-test-count [tests]="tests" live data-tests />
                  }
                </p>
              }

              @if (request.queue?.reason || forecast(request.queue)) {
                <p
                  class="mt-2 mb-0 flex flex-wrap gap-x-3 text-sm break-words text-fg-soft"
                  [fieldOf]="request"
                  [qitsField]="marks.queueNote"
                  data-queue-note
                >
                  @if (request.queue?.reason) {
                    <span>{{ request.queue?.reason }}</span>
                  }
                  @if (forecast(request.queue); as forecast) {
                    <span class="text-fg-muted">{{ forecast }}</span>
                  }
                </p>
              }

              @if (wrapper()) {
                <p class="mt-2 mb-0 text-sm break-words text-fg-soft">
                  This is the project's own estate release. What it releases is the project
                  repository — the declaration of which commit of every component this project is
                  made of — rather than a version of any one of them.
                </p>
              }

              @if (request.state === 'OBSOLETE') {
                <p
                  class="mt-2 mb-0 rounded border border-line bg-surface-subtle px-2 py-1.5 text-sm text-fg-soft"
                  role="status"
                >
                  A later release request for this repository took this one over before it finished,
                  so nothing here is waiting on anybody and nothing on it can be changed.
                  @if (request.supersededByQualifiedId?.trim(); as replacement) {
                    @if (repo(); as repo) {
                      <a
                        class="text-accent no-underline hover:underline"
                        [qitsExit]="relatedInRepository.supersededBy"
                        [exitParams]="{ slug: slug(), repo: repo, requestId: replacement }"
                        >Open the request that superseded it</a
                      >
                    } @else {
                      <a
                        class="text-accent no-underline hover:underline"
                        [qitsExit]="related.supersededBy"
                        [exitParams]="{ requestId: replacement }"
                        >Open the request that superseded it</a
                      >
                    }
                  }
                </p>
              }

              <!-- The tab rides in ?tab=, so the path keeps meaning "which request". -->
              <nav
                class="mt-3 flex flex-wrap gap-1 border-b border-line"
                aria-label="Release request views"
              >
                @for (entry of tabs(); track entry.key) {
                  <a
                    class="-mb-px border-b-2 px-3 py-1 text-sm no-underline"
                    [class]="
                      tab() === entry.key
                        ? 'border-accent font-semibold text-fg'
                        : 'border-transparent text-fg-soft hover:text-fg'
                    "
                    [attr.aria-current]="tab() === entry.key ? 'page' : null"
                    [routerLink]="[]"
                    [queryParams]="{ tab: entry.key }"
                    queryParamsHandling="merge"
                    [fieldOf]="request"
                    [qitsField]="marks.tabs"
                    >{{ entry.label
                    }}<span
                      class="ml-1 text-xs text-fg-muted"
                      [class.hidden]="entry.count === undefined"
                      >{{ entry.count }}</span
                    ></a
                  >
                }
              </nav>

              @if (tab() === 'commits') {
                <section
                  class="mt-4 rounded-md border border-line bg-surface px-3 py-2"
                  aria-labelledby="folds-in"
                  [qitsEntityList]="commits"
                >
                  <h2 id="folds-in" class="m-0 mb-1 text-base font-semibold">
                    What this release folds in
                  </h2>
                  <ui-spinner [state]="commitsState()" class="min-h-8">
                    @let fold = commitsAnswer();
                    <p
                      class="m-0 mb-1 text-xs text-fg-muted"
                      [class]="fold?.commits?.length && !graph().known ? 'block' : 'hidden'"
                    >
                      The commits are sorted into their branches once the service sends each
                      commit's parents. Until then they are a plain list, newest first.
                    </p>
                    <ui-branch-boxes
                      [boxes]="graph().boxes"
                      [entries]="graph().entries"
                      [expanded]="opened()"
                      [expansion]="changeset"
                      [header]="branchHeader"
                      [project]="slug()"
                      (toggle)="toggle($event)"
                      [fieldOf]="request"
                      [qitsField]="marks.graph"
                    />
                    <ng-template #branchHeader let-branch>
                      <app-release-lane-header
                        [lane]="branch"
                        [request]="request"
                        [mainBranch]="mainBranch()"
                      />
                    </ng-template>
                    <ng-template #changeset let-hash>
                      <app-commit-changes
                        [repository]="repository()"
                        [sha]="hash"
                        [parent]="firstParent(hash)"
                      />
                    </ng-template>
                    <p
                      class="m-0 py-2 text-sm text-fg-muted"
                      [class]="fold && !fold.commits?.length ? 'block' : 'hidden'"
                      [fieldOf]="request"
                      [qitsField]="{ derived: [] }"
                    >
                      {{ fold?.detail || 'Nothing was folded in.' }}
                    </p>
                  </ui-spinner>
                </section>
              } @else if (tab() === 'changes') {
                <app-release-changes
                  class="mt-4"
                  [request]="request"
                  [repository]="repository()"
                  [slug]="slug()"
                  [repo]="repo()"
                  [threads]="threads"
                />
              } @else if (tab() === 'comments') {
                <app-release-threads
                  class="mt-4"
                  [request]="request"
                  [threads]="threads"
                  [state]="threadsState()"
                  [slug]="slug()"
                />
              } @else if (tab() === 'builds') {
                <app-release-builds
                  class="mt-4"
                  [request]="request"
                  [slug]="slug()"
                  [liveTests]="liveTests()"
                />
              } @else if (tab() === 'tests') {
                <app-release-tests
                  class="mt-4"
                  [request]="request"
                  [repository]="repository()"
                  [slug]="slug()"
                />
              } @else if (tab() === 'reports') {
                <!-- What this request changes first: the contracts, which others rely on, on top, then the tables. -->
                <app-release-contracts
                  class="mt-4"
                  [request]="request"
                  [slug]="slug()"
                  [repo]="repo()"
                />
                <app-release-entities
                  class="mt-4"
                  [request]="request"
                  [repository]="repository()"
                  [slug]="slug()"
                  [repo]="repo()"
                />
                <app-release-coverage
                  class="mt-4"
                  [request]="request"
                  [slug]="slug()"
                  [repo]="repo()"
                />
                <app-release-usage class="mt-4" [request]="request" />
                <app-release-parity class="mt-4" [request]="request" [slug]="slug()" />
              } @else {
                <!-- A failed build: what the failing step printed is the open question (qits-4008). -->
                @if (failedStep(); as failed) {
                  <details
                    class="mt-4 rounded-md border border-danger-line bg-surface px-3 py-2"
                    [open]="failedOpen()"
                    (toggle)="failedOpen.set($any($event.target).open)"
                    [fieldOf]="request"
                    [qitsField]="marks.failedStep"
                    data-failed-step
                  >
                    <summary class="cursor-pointer text-base font-semibold">
                      Output of the failed step
                    </summary>
                    <p class="mt-1 mb-2 text-sm">
                      <a
                        class="text-accent no-underline hover:underline"
                        [qitsExit]="steps.step"
                        [exitParams]="{ stepRunId: '' + failed.id }"
                        data-failed-step-link
                        >Open step {{ failed.id }}</a
                      >
                    </p>
                    <!-- What failed, read from its log (qits-4026); the output follows. -->
                    @if (verdictFailures().length) {
                      <ui-failure-list
                        class="mb-2"
                        [failures]="verdictFailures()"
                        data-failed-step-failures
                      />
                    }
                    <app-step-log [step]="failed" />
                  </details>
                }
                <!-- On the estate the open question is the approval, so the lifecycle comes first. -->
                @if (wrapper()) {
                  <ng-container [ngTemplateOutlet]="gatesSection" />
                }
                <div
                  class="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs text-fg-muted"
                >
                  <span
                    >folded onto
                    <span class="font-mono" [fieldOf]="request" qitsField="backingBranch">{{
                      request.backingBranch
                    }}</span></span
                  >
                  <span
                    >merged
                    <span
                      class="font-mono"
                      [title]="foldTitle(request)"
                      [fieldOf]="request"
                      [qitsField]="{ derived: ['mergedSha'] }"
                      >{{ short(request.mergedSha) }}</span
                    ></span
                  >
                  <span
                    data-participants
                    [fieldOf]="request"
                    [qitsField]="{ derived: ['participantDetails', 'sources'] }"
                    >asked by
                    @for (who of participants(request); track $index) {
                      <app-agent-name [name]="who.name" [agentId]="who.agentId" />
                      @if (!$last) {
                        <span>, </span>
                      }
                    } @empty {
                      {{ none }}
                    }
                  </span>
                  <span
                    [title]="instant(request.createdAt)"
                    [fieldOf]="request"
                    [qitsField]="{ derived: ['createdAt'] }"
                    >asked {{ ago(request.createdAt) }}</span
                  >
                  <span
                    [title]="instant(request.updatedAt)"
                    [fieldOf]="request"
                    [qitsField]="{ derived: ['updatedAt'] }"
                    >last change {{ ago(request.updatedAt) }}</span
                  >
                  @let elapsed = elapsedSeconds();
                  @let p95 = timing().p95Seconds;
                  @if (elapsed !== undefined || p95 !== undefined) {
                    <span
                      class="inline-flex items-baseline gap-1"
                      data-release-timing
                      [fieldOf]="request"
                      [qitsField]="{ derived: ['releaseSeconds', 'p95ReleaseSeconds', 'timing'] }"
                    >
                      @if (elapsed !== undefined) {
                        <span
                          [title]="
                            timing().paused
                              ? 'Elapsed active release duration (paused in queue or waiting on approval)'
                              : 'Active release duration (excluding queue and approval waits)'
                          "
                          >duration
                          <span class="font-mono text-fg-soft">{{ duration(elapsed) }}</span
                          >{{ timing().paused ? ' (paused)' : '' }}</span
                        >
                      }
                      @if (p95 !== undefined) {
                        <span title="Historical p95 release duration"
                          >{{ elapsed !== undefined ? '· ' : '' }}p95
                          <span class="font-mono">{{ duration(p95) }}</span></span
                        >
                      }
                    </span>
                  }
                  @if (freeze(request); as fact) {
                    <span
                      [title]="frozenTitle"
                      [fieldOf]="request"
                      [qitsField]="{ derived: ['featureFreeze'] }"
                      >feature freeze: {{ fact }}</span
                    >
                  }
                  @if (behind(request); as ahead) {
                    @if (repo(); as repo) {
                      <a
                        class="text-accent no-underline hover:underline"
                        [qitsExit]="relatedInRepository.queuedBehind"
                        [exitParams]="{ slug: slug(), repo: repo, requestId: ahead }"
                        title="Held back by the feature freeze: this request folds and gates nothing until the one ahead of it has released or been withdrawn"
                        [fieldOf]="request"
                        [qitsField]="{ derived: ['queuedBehindQualifiedId'] }"
                        >queued behind <span class="font-mono">{{ ahead }}</span></a
                      >
                    } @else {
                      <a
                        class="text-accent no-underline hover:underline"
                        [qitsExit]="related.queuedBehind"
                        [exitParams]="{ requestId: ahead }"
                        title="Held back by the feature freeze: this request folds and gates nothing until the one ahead of it has released or been withdrawn"
                        [fieldOf]="request"
                        [qitsField]="{ derived: ['queuedBehindQualifiedId'] }"
                        >queued behind <span class="font-mono">{{ ahead }}</span></a
                      >
                    }
                  }
                  @if (next(request); as after) {
                    @if (repo(); as repo) {
                      <a
                        class="text-accent no-underline hover:underline"
                        [qitsExit]="relatedInRepository.queuedNext"
                        [exitParams]="{ slug: slug(), repo: repo, requestId: after }"
                        title="The request queued behind this one: new asks land there while this one is frozen"
                        [fieldOf]="request"
                        [qitsField]="{ derived: ['queuedNextQualifiedId'] }"
                        >next: <span class="font-mono">{{ after }}</span></a
                      >
                    } @else {
                      <a
                        class="text-accent no-underline hover:underline"
                        [qitsExit]="related.queuedNext"
                        [exitParams]="{ requestId: after }"
                        title="The request queued behind this one: new asks land there while this one is frozen"
                        [fieldOf]="request"
                        [qitsField]="{ derived: ['queuedNextQualifiedId'] }"
                        >next: <span class="font-mono">{{ after }}</span></a
                      >
                    }
                  }
                </div>

                @if (detail(request); as sentence) {
                  <p
                    class="mt-2 mb-0 text-sm break-words text-fg-soft"
                    [fieldOf]="request"
                    [qitsField]="{ derived: ['detail'] }"
                  >
                    {{ plain(sentence) }}
                  </p>
                }

                @let moved = moves(request);
                @if (moved.length) {
                  <section
                    class="mt-4 rounded-md border border-line bg-surface px-3 py-2"
                    aria-labelledby="source-moves"
                  >
                    <h2 id="source-moves" class="m-0 mb-1 text-base font-semibold">
                      Moved sources
                    </h2>
                    <ul class="m-0 flex list-none flex-col gap-1 p-0 text-sm">
                      @for (move of moved; track $index) {
                        <li
                          class="flex flex-wrap items-baseline gap-x-2"
                          data-source-move
                          [qitsEntity]="move"
                          entityKey="branch"
                        >
                          <span
                            class="font-mono font-semibold break-all"
                            [fieldOf]="move"
                            qitsField="branch"
                            >{{ move.branch }}</span
                          >
                          <span class="text-fg-soft">
                            @if (move.fromQualifiedId) {
                              @if (repo(); as repo) {
                                <a
                                  class="font-mono text-accent no-underline hover:underline"
                                  [qitsExit]="relatedInRepository.movedFrom"
                                  [exitParams]="{
                                    slug: slug(),
                                    repo: repo,
                                    requestId: move.fromQualifiedId,
                                  }"
                                  [fieldOf]="move"
                                  qitsField="fromQualifiedId"
                                  >{{ move.fromQualifiedId }}</a
                                >
                              } @else {
                                <a
                                  class="font-mono text-accent no-underline hover:underline"
                                  [qitsExit]="related.movedFrom"
                                  [exitParams]="{ requestId: move.fromQualifiedId }"
                                  [fieldOf]="move"
                                  qitsField="fromQualifiedId"
                                  >{{ move.fromQualifiedId }}</a
                                >
                              }
                            } @else {
                              {{ none }}
                            }
                            →
                            @if (move.toQualifiedId) {
                              @if (repo(); as repo) {
                                <a
                                  class="font-mono text-accent no-underline hover:underline"
                                  [qitsExit]="relatedInRepository.movedTo"
                                  [exitParams]="{
                                    slug: slug(),
                                    repo: repo,
                                    requestId: move.toQualifiedId,
                                  }"
                                  [fieldOf]="move"
                                  qitsField="toQualifiedId"
                                  >{{ move.toQualifiedId }}</a
                                >
                              } @else {
                                <a
                                  class="font-mono text-accent no-underline hover:underline"
                                  [qitsExit]="related.movedTo"
                                  [exitParams]="{ requestId: move.toQualifiedId }"
                                  [fieldOf]="move"
                                  qitsField="toQualifiedId"
                                  >{{ move.toQualifiedId }}</a
                                >
                              }
                            } @else {
                              {{ none }}
                            }
                          </span>
                          <span
                            class="text-xs text-fg-muted"
                            [fieldOf]="move"
                            [qitsField]="{ derived: ['movedBy', 'movedByAgentId'] }"
                            >by
                            <app-agent-name
                              [name]="move.movedBy || none"
                              [agentId]="move.movedByAgentId"
                          /></span>
                          <span
                            class="text-xs text-fg-muted"
                            [title]="instant(move.movedAt)"
                            [fieldOf]="move"
                            [qitsField]="{ derived: ['movedAt'] }"
                            >{{ ago(move.movedAt) }}</span
                          >
                          @if (move.reason) {
                            <span
                              class="w-full break-words text-fg-soft"
                              [fieldOf]="move"
                              qitsField="reason"
                              >{{ move.reason }}</span
                            >
                          }
                        </li>
                      }
                    </ul>
                  </section>
                }

                @if (!wrapper()) {
                  <ng-container [ngTemplateOutlet]="gatesSection" />
                }

                @if (released(request)) {
                  <section class="mt-4 rounded-md border border-line bg-surface px-3 py-2">
                    <h2
                      class="m-0 mb-1 text-base font-semibold"
                      [fieldOf]="request"
                      [qitsField]="{ derived: ['state'] }"
                    >
                      {{ request.state === 'FINALIZED' ? 'Released and finalized' : 'Released' }}
                    </h2>
                    <p class="m-0 flex flex-wrap items-baseline gap-2">
                      <span
                        class="font-mono font-semibold"
                        [fieldOf]="request"
                        [qitsField]="{ derived: ['version'] }"
                        >{{ request.version || none }}</span
                      >
                      <span
                        class="text-xs text-fg-muted italic"
                        [fieldOf]="request"
                        [qitsField]="{ derived: ['mergedToMainAt'] }"
                        >{{ request.mergedToMainAt ? 'on main' : 'not on main yet' }}</span
                      >
                      @if (request.releasedSha) {
                        <span class="text-xs text-fg-muted"
                          >released commit
                          <span
                            class="font-mono"
                            [title]="request.releasedSha"
                            [fieldOf]="request"
                            [qitsField]="{ derived: ['releasedSha'] }"
                            >{{ short(request.releasedSha) }}</span
                          ></span
                        >
                      }
                    </p>
                    <ul
                      class="m-0 mt-1 flex list-none flex-col gap-0.5 p-0 text-sm"
                      [fieldOf]="request"
                      [qitsField]="marks.releaseLinks"
                    >
                      @for (link of releaseLinks(); track link.label) {
                        <li>
                          @if (link.release; as release) {
                            <a
                              class="text-accent no-underline hover:underline"
                              [qitsExit]="deployments.byRelease"
                              [exitParams]="{
                                slug: slug(),
                                repoId: release.repository,
                                version: release.version,
                              }"
                              >{{ link.label }}</a
                            >
                          } @else if (link.adoption; as adoption) {
                            <a
                              class="text-accent no-underline hover:underline"
                              [qitsExit]="adoptions.release"
                              [exitParams]="{
                                slug: slug(),
                                repo: adoption.repository,
                                version: adoption.version,
                              }"
                              >{{ link.label }}</a
                            >
                          } @else if (link.tag; as tag) {
                            <a
                              class="text-accent no-underline hover:underline"
                              [qitsExit]="code.tag"
                              [exitParams]="{ slug: slug(), repo: tag.repository }"
                              [exitQueryParams]="{ tag: tag.tag }"
                              >{{ link.label }}</a
                            >
                          } @else if (link.commit; as commit) {
                            <a
                              class="text-accent no-underline hover:underline"
                              [qitsExit]="code.commit"
                              [exitParams]="{
                                slug: slug(),
                                repo: commit.repository,
                                sha: commit.sha,
                              }"
                              >{{ link.label }}
                              <span class="font-mono">{{ short(request.releasedSha) }}</span></a
                            >
                          } @else {
                            <a
                              class="text-accent no-underline hover:underline"
                              [href]="link.href"
                              >{{ link.label }}</a
                            >
                          }
                        </li>
                      }
                    </ul>
                  </section>
                }

                @if (released(request)) {
                  <section
                    class="mt-4 rounded-md border border-line bg-surface px-3 py-2"
                    [qitsEntityList]="artifacts"
                  >
                    <h2 class="m-0 mb-1 text-base font-semibold">What it published</h2>
                    <ui-spinner [state]="artifactsState()" class="min-h-8">
                      @let shown = published();
                      <p
                        class="m-0 mb-1 text-sm text-fg-soft"
                        [class]="shown?.detail ? 'block' : 'hidden'"
                        [fieldOf]="request"
                        [qitsField]="{ derived: [] }"
                      >
                        {{ shown?.detail }}
                      </p>
                      <ul class="m-0 flex list-none flex-col gap-1 p-0">
                        @for (artifact of shown?.artifacts ?? []; track artifact.name) {
                          <li
                            class="flex flex-wrap items-baseline gap-2 text-sm"
                            [qitsEntity]="artifact"
                            entityKey="name"
                          >
                            <span
                              class="rounded border border-line bg-surface-subtle px-1.5 text-xs text-fg-soft"
                              [fieldOf]="artifact"
                              qitsField="type"
                              >{{ artifact.type }}</span
                            >
                            @for (link of artifactLinks(artifact); track link.label) {
                              @if (link.artifact; as place) {
                                @switch (place.kind) {
                                  @case ('image') {
                                    <a
                                      class="break-all text-accent no-underline hover:underline"
                                      [qitsExit]="artifactPages.image"
                                      [exitParams]="{
                                        slug: slug(),
                                        repo: place.repo,
                                        store: place.store,
                                        image: place.name,
                                      }"
                                      [fieldOf]="artifact"
                                      [qitsField]="marks.artifactLink"
                                      >{{ link.label }}</a
                                    >
                                  }
                                  @case ('npm') {
                                    <a
                                      class="break-all text-accent no-underline hover:underline"
                                      [qitsExit]="artifactPages.npm"
                                      [exitParams]="{
                                        slug: slug(),
                                        repo: place.repo,
                                        store: place.store,
                                        package: place.name,
                                      }"
                                      [fieldOf]="artifact"
                                      [qitsField]="marks.artifactLink"
                                      >{{ link.label }}</a
                                    >
                                  }
                                  @case ('maven') {
                                    <a
                                      class="break-all text-accent no-underline hover:underline"
                                      [qitsExit]="artifactPages.maven"
                                      [exitParams]="{
                                        slug: slug(),
                                        repo: place.repo,
                                        store: place.store,
                                        coordinate: place.name,
                                      }"
                                      [fieldOf]="artifact"
                                      [qitsField]="marks.artifactLink"
                                      >{{ link.label }}</a
                                    >
                                  }
                                }
                              } @else if (link.href) {
                                <a
                                  class="break-all text-accent no-underline hover:underline"
                                  [href]="link.href"
                                  [fieldOf]="artifact"
                                  [qitsField]="marks.artifactLink"
                                  >{{ link.label }}</a
                                >
                              } @else {
                                <span
                                  class="break-all"
                                  [fieldOf]="artifact"
                                  [qitsField]="marks.artifactLink"
                                  >{{ link.label }}</span
                                >
                              }
                            }
                            <span
                              class="font-mono text-fg-muted"
                              [fieldOf]="artifact"
                              qitsField="version"
                              >{{ artifact.version }}</span
                            >
                          </li>
                        }
                      </ul>
                      <p
                        class="m-0 py-2 text-sm text-fg-muted"
                        [class]="
                          shown && !shown.artifacts?.length && !shown.detail ? 'block' : 'hidden'
                        "
                      >
                        This repository publishes nothing of its own.
                      </p>
                    </ui-spinner>
                  </section>
                }
              }

              <!-- Declared once, placed where the page's question puts it. -->
              <ng-template #gatesSection>
                <app-release-deploy-hold class="mt-4" [request]="request" />
                <app-release-lifecycle
                  class="mt-4"
                  [request]="request"
                  [automations]="automations"
                  [slug]="slug()"
                  [eligibility]="eligibility()"
                  [departures]="departures()"
                  (overridden)="overrode($event)"
                />
              </ng-template>
            </div>
          }
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class ReleaseRequestView implements OpenReleaseRequest {
  private readonly selected = inject(SelectedProject);
  protected readonly scope = inject(ProjectScope);

  /**
   * The repository whose route mounts the view (qits-2506), by name: its back link and the other
   * requests it names then stay under `repositories/<repo>/release-requests`. Unset, the project's.
   */
  readonly repo = input<string | undefined>(undefined);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  protected readonly none = NONE;
  protected readonly badgeOf = requestBadge;
  protected readonly place = queueChip;
  protected readonly forecast = queueForecastAt;
  protected readonly node = placementNode;
  protected readonly now = placementNow;
  protected readonly priority = (request: ReleaseRequest) => priorityBadge(request.priority);
  protected readonly detail = releaseDetail;
  protected readonly plain = plainText;
  protected readonly released = hasReleased;
  protected readonly short = shortShaOrNone;
  protected readonly instant = formatInstant;
  protected readonly ago = formatRelativeTime;
  protected readonly priorityTitle = PRIORITY_TITLE;
  protected readonly unattended = nobodyWatching;
  protected readonly unattendedTitle = UNATTENDED_TITLE;
  protected readonly freeze = freezeFact;
  protected readonly frozenTitle = FROZEN_TITLE;
  protected readonly behind = queuedBehind;
  protected readonly next = queuedNext;
  protected readonly participants = participantsOf;
  /** The sources moved into or out of the request (qits-1665); none on an older answer. */
  protected readonly moves = sourceMoves;
  /** What the request carries, as the head names it (qits-1673). */
  protected readonly itemsOf = requestItems;
  protected readonly marks = MARKS;

  /** The open tab, from `?tab=`: `builds`, `tests`, `commits`, `changes`, `comments`, `reports`, or the overview. */
  protected readonly tab = toSignal(
    inject(ActivatedRoute).queryParamMap.pipe(map((params) => releaseTabOf(params.get('tab')))),
    { initialValue: 'overview' as ReleaseTab },
  );

  /** The tabs, each with a count where it is known. */
  protected readonly tabs = computed(() => {
    const commits = this.commitsAnswer()?.commits;
    return releaseTabs({
      commits: commits?.length,
      unresolvedThreads: unresolvedThreads(this.row()),
    });
  });

  /** The request id in the URL: its uuid or its logical id (`<repository>-rr-<n>`). */
  protected readonly requestId = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((params) => params.get('requestId') ?? '')),
    { initialValue: '' },
  );

  /** The project the address names: under a repository's pages only. */
  protected readonly slugOfPage = this.selected.slug;

  /** The slug of the request's own project (qits-5892): the address's until the request says it. */
  protected readonly slug = computed(() => this.row()?.projectSlug ?? this.slugOfPage() ?? '');

  /** The live stream of the request the URL names. */
  private readonly live = followRequest(() =>
    this.browser ? this.requestId() || undefined : undefined,
  );

  /**
   * The request, by the reference the URL names, from its live stream, or without one read by
   * that reference alone (`RELEASE_REQUEST`) and again after an event about it (`affectsReleaseRequest`, see
   * the staleness note).
   */
  protected readonly read = qitsResource(
    answeredLive(
      RELEASE_REQUEST,
      () => this.live(),
      (live) => {
        const request = live.request();
        return request && { request };
      },
    ),
    () => {
      const ref = this.requestId();
      return this.browser && ref ? { path: { ref } } : undefined;
    },
    {
      showsReloadError: true,
      refreshOn: {
        names: REQUEST_PAGE_EVENTS,
        when: (event): boolean => {
          const request = this.shownRequest();
          return isAway(this.live()) && !!request && affectsReleaseRequest(event, request);
        },
      },
    },
  );

  /** The read's answer, once read (and kept while a read again is on its way). */
  protected readonly answer = computed(() =>
    this.read.hasValue() ? this.read.value() : undefined,
  );

  /** The request, once read; none under a repository of another project than the request's. */
  protected readonly row = computed(() => (this.foreign() ? undefined : this.answer()?.request));

  /** Whether the address names another project than the request's. */
  private readonly foreign = computed(() => {
    const [asked, own] = [this.slugOfPage(), this.answer()?.request?.projectSlug];
    return !!asked && !!own && asked !== own;
  });

  /**
   * The running steps' test counts, by step run id (qits-5228): read again while the request runs a
   * step that may have tests, for the line that names it and the Builds tab.
   */
  protected readonly liveTests = liveStepTests({
    shown: this.row,
    active: () => placementCountsTests(this.row()?.placement),
    read: async () => {
      const { projectSlug, qualifiedId: request } = this.row() ?? {};
      return projectSlug && request ? readRunningSteps([projectSlug], { request }) : undefined;
    },
  });

  /** The test count of the step the request runs now, the newest that was read. */
  protected readonly tests = computed(() => {
    const placement = this.row()?.placement;
    return this.liveTests().get(placement?.stepRunId ?? 0) ?? placement?.tests;
  });

  protected readonly duration = formatSeconds;

  /** Extracted finalized/live timing and historical p95 for the open request (qits-4160). */
  protected readonly timing = computed(() => releaseTimingOf(this.row() ?? {}));
  /** Ticks once a second while this request is actively executing in the browser. */
  private readonly clock = ticking(() => isLiveTicking(this.timing().activeStartedAtMs));
  /** Current release duration in whole seconds (finalized, paused, or live-ticking). */
  protected readonly elapsedSeconds = computed(() =>
    liveReleaseSeconds(this.timing(), this.clock()),
  );

  /** The request on show, as the events about it are told apart (a signal of its own type). */
  private readonly shownRequest = computed((): ReleaseRequest | undefined => this.row());

  /**
   * The request as every read after it is addressed; undefined until it is read. A read hands on a
   * copy: the same params object counts as a reload, which keeps the old fold's answer on show.
   */
  private readonly address = computed(() => readAddressOf(this.row()), { equal: sameAddress });

  /** The request's current fold (`mergedSha`); `''` while nothing is folded. */
  private readonly fold = computed(() => this.row()?.mergedSha ?? '');

  /** The commits the fold brought in, read once per fold. */
  protected readonly commits = qitsResource(RELEASE_COMMITS, () => {
    const address = this.address();
    this.fold();
    return address && { ...address };
  });

  protected readonly commitsAnswer = computed(() =>
    this.commits.hasValue() ? this.commits.value() : undefined,
  );

  /**
   * The fold's automations (qits-5158), which the overview's lifecycle shows: read once per fold,
   * again after an event about them or the request, and by the panel after a re-run or a waiver.
   */
  protected readonly automations = qitsResource(
    answeredLive(
      RELEASE_AUTOMATIONS,
      () => this.live(),
      (live) => ({
        foldSha: live.request()?.mergedSha ?? null,
        automations: live.automations(),
      }),
    ),
    () => {
      const address = this.address();
      return this.tab() === 'overview' && this.fold() && address ? { ...address } : undefined;
    },
    {
      refreshOn: {
        names: AUTOMATIONS_EVENTS,
        when: (event): boolean => {
          const request = this.shownRequest();
          return (
            isAway(this.live()) &&
            this.tab() === 'overview' &&
            !!request &&
            affectsReleaseRequest(event, request)
          );
        },
      },
    },
  );

  /** A tab that shows the review threads is open. */
  private readonly threadsShown = computed(
    () => this.tab() === 'comments' || this.tab() === 'changes',
  );

  /**
   * The request's review threads (qits-3668), the page's one read of them. It marks every comment it
   * returns as read, so it runs only while a tab showing them is open.
   */
  protected readonly threads = qitsResource(
    RELEASE_THREADS,
    () => {
      const address = this.address();
      return this.threadsShown() && address ? threadsParams(address) : undefined;
    },
    {
      refreshOn: {
        names: THREADS_EVENTS,
        when: (event): boolean => {
          const request = this.shownRequest();
          // Beside the stream a new fold is told by its row.
          const follows =
            isAway(this.live()) || RELEASE_THREAD_EVENTS.some((n) => n === event.name);
          return (
            follows && this.threadsShown() && !!request && affectsReleaseRequest(event, request)
          );
        },
      },
    },
  );

  /** The request was released: a tag is cut, so what it published is read, once. */
  private readonly tagCut = computed(() => {
    const request = this.row();
    return !!request && hasReleased(request);
  });

  /** What the release published, read once a tag is cut. */
  protected readonly artifacts = qitsResource(RELEASE_ARTIFACTS, () => {
    const address = this.address();
    return this.tagCut() && address ? { ...address } : undefined;
  });

  protected readonly published = computed(() =>
    this.artifacts.hasValue() ? this.artifacts.value() : undefined,
  );

  /**
   * The open request's fold and requirement ids what the viewer may approve depends on (epic
   * qits-1038, qits-6100); `''` once the request is no longer open, and then nothing is read.
   */
  private readonly eligibilityOf = computed(() => {
    const request = this.row();
    if (!request || !isOpenRequest(request)) return '';
    const requirements = Array.isArray(request.approvalRequirements)
      ? request.approvalRequirements.map((requirement) => requirement.id ?? '')
      : [];
    return ['open', this.fold(), ...requirements].join(' ');
  });

  /** What the viewer may approve, read for every open unreleased request. */
  private readonly eligibilityRead = qitsResource(APPROVAL_ELIGIBILITY, () => {
    const address = this.address();
    return this.eligibilityOf() && address ? { ...address } : undefined;
  });

  /**
   * The eligibility as the header actions and lifecycle take it: none once the request is closed;
   * an answer without an eligibility (an older qits-projects) is a failed read, drawn as before.
   */
  protected readonly eligibility = computed((): EligibilityRead => {
    if (!this.eligibilityOf()) return undefined;
    const read = this.eligibilityRead;
    if (read.status() === 'error') return { status: 'error' };
    if (!read.hasValue()) return { status: 'loading' };
    const value = read.value()?.eligibility;
    return value ? { status: 'loaded', value } : { status: 'error' };
  });

  /** The project's repositories: where each is mounted in the wrapper, and their main branches. */
  private readonly repositories = qitsResource(
    PROJECT_REPOSITORIES,
    () => {
      const project = this.browser ? this.slug() : undefined;
      return project ? { path: { project } } : undefined;
    },
    {
      refreshOn: {
        names: ['SCMPublishCommit'],
        when: (event): boolean => movesWrapper(event, this.projectRepositories()),
      },
    },
  );

  /** Staleness: repositories once more after the githost's follow lag (qits-3387). */
  private readonly repositoriesFollowLag = rereadAfterFollowLag(this.repositories, {
    names: ['SCMPublishCommit'],
    when: (event): boolean => movesWrapper(event, this.projectRepositories()),
  });

  private readonly projectRepositories = computed(() =>
    this.repositories.hasValue() ? this.repositories.value() : undefined,
  );

  /** Shows a change's answer in place of the request on show, when it is that request. */
  put(request: ReleaseRequest): void {
    const shown = this.answer()?.request;
    if (!shown || !request.qualifiedId || request.qualifiedId !== shown.qualifiedId) return;
    this.read.set({ request });
    this.live()?.live.put(request);
    this.readAt.set(Date.now());
  }

  /**
   * When the answer on show was read (ms): set by every answer that came while no read again had
   * failed, and by a change's answer (`put`).
   */
  private readonly readAt = signal<number | undefined>(undefined);

  /**
   * The note over the request while a read again failed (qits-5166): the answer on show stays,
   * with the time it was read and why the read again failed; `''` while none failed. It goes by
   * itself once a read answers again.
   */
  protected readonly staleNote = computed(() => {
    const error = this.read.reloadError();
    return error === undefined ? '' : staleReadNote(this.readAt(), error);
  });

  protected readonly retryAction: Action = {
    label: 'Retry',
    variant: 'muted',
    callback: () => this.retry(),
  };

  /**
   * The upstream requests that stopped holding the request while the page showed it (qits-5166),
   * one sentence each, oldest first: kept while the URL names the same request.
   */
  protected readonly departures = signal<readonly string[]>([]);

  /** The upstreams the answer before held, and the request the URL named then. */
  private following: { readonly id: string; holding: readonly string[] | undefined } = {
    id: '',
    holding: undefined,
  };

  /** The upstreams overridden on this page, while it shows the same request. */
  private readonly overriddenHere = new Set<string>();

  /** An override of `upstream` was taken on this page (`app-upstream-override`). */
  protected overrode(upstream: string): void {
    this.overriddenHere.add(upstream);
  }

  /**
   * Follows the answers of the request the URL names: on each one, from a read or a `put`, the
   * upstreams the one before held that no longer hold it, each said with why (the upstream read
   * once, unless it was overridden here). A new request id starts over.
   */
  private followDepartures(id: string, request: ReleaseRequest | undefined): void {
    if (id !== this.following.id) {
      this.following = { id, holding: undefined };
      this.overriddenHere.clear();
      this.departures.set([]);
    }
    if (!request) return;
    const before = this.following.holding;
    this.following.holding = holdingUpstreams(request);
    if (!before) return;
    const following = this.following;
    for (const upstream of goneUpstreams(before, request)) {
      if (this.overriddenHere.has(upstream)) {
        this.depart(upstream, departureReason(undefined, true));
        continue;
      }
      void RELEASE_REQUEST.fetch({ path: { ref: upstream } }).then(
        ({ data }) => {
          if (this.following === following) {
            this.depart(upstream, departureReason(data?.request, false));
          }
        },
        () => {
          if (this.following === following) this.depart(upstream, null);
        },
      );
    }
  }

  private depart(upstream: string, reason: string | null): void {
    const line = departureLine(upstream, reason);
    if (!this.departures().includes(line)) this.departures.update((lines) => [...lines, line]);
  }

  /** Reads the request again. */
  reload(): void {
    this.read.reload();
  }

  /**
   * The work the page links (epic qits-2000): the work item an item of the head names.
   */
  protected readonly work = outcomes('open-release-request-work', {
    item: exit('work/detail/:id'),
  });

  /** "The deployment of this release": its deployment requests in this app (qits-2323). */
  protected readonly deployments = outcomes('open-release-deployment-requests', {
    byRelease: exit('projects/:slug/deployments/requests/by-release/:repoId/:version'),
  });

  /**
   * A published artifact's page below the request's repository (qits-3040; it was qits-artifacts'
   * own explorer), one exit per kind.
   */
  protected readonly artifactPages = outcomes('open-release-artifact', {
    image: exit('projects/:slug/components/:repo/artifacts/:store/images/:image'),
    npm: exit('projects/:slug/components/:repo/artifacts/:store/packages/:package'),
    maven: exit('projects/:slug/components/:repo/artifacts/:store/maven-packages/:coordinate'),
  });

  /**
   * "Adoption of this release": how far it got downstream, in this app (qits-2333), under its
   * repository (qits-2489).
   */
  /** The release's tag on the Code page, and its released commit's page (qits-3051). */
  protected readonly code = outcomes('open-release-code', {
    tag: exit('projects/:slug/components/:repo/code'),
    commit: exit('projects/:slug/components/:repo/commits/:sha'),
  });

  protected readonly adoptions = outcomes('open-release-adoption', {
    release: exit('projects/:slug/components/:repo/adoption/:version'),
  });

  /** "← Release requests": back to the project's release requests (epic qits-2000). */
  /** Builds: the project's Builds page, narrowed to this request (qits-3953). */
  protected readonly builds = outcomes('open-request-builds', {
    request: exit('releases/builds'),
  });
  /**
   * A step of the request opens its page, with its terminal output (qits-4008): the step it runs
   * now (the placement line), and the step whose failure made the build red.
   */
  protected readonly steps = outcomes('open-request-step', {
    step: exit('releases/builds/:stepRunId'),
  });

  /** The step whose failure made the request's build red, for its output; null otherwise. */
  protected readonly failedStep = computed<LoggedStep | null>(() => {
    const request = this.row();
    const verdict = request?.buildVerdict;
    const id = verdict?.state === 'RED' ? verdict.stepRunId : null;
    if (!request || typeof id !== 'number') return null;
    return {
      id,
      requestQualifiedId: request.qualifiedId,
      projectSlug: request.projectSlug,
      state: 'FAILED',
    };
  });
  /** What failed in that step, read from its log (qits-4026); none from an older qits-release. */
  protected readonly verdictFailures = computed(() =>
    stepFailures(this.row()?.buildVerdict?.failures),
  );
  /** Whether the failed step's output is open: open at first, as the reader leaves it after. */
  protected readonly failedOpen = signal(true);
  protected readonly leaving = outcomes('leave-release-request', {
    list: exit('releases/requests'),
  });

  /** "← Release requests" under a repository: back to the repository's (qits-2506). */
  protected readonly leavingRepository = outcomes('leave-repository-release-request', {
    list: exit('projects/:slug/components/:repo/release-requests'),
  });

  /**
   * The other requests the page links (epic qits-2000): the one that superseded an obsolete
   * request, the one it is queued behind or the one queued behind it (the feature freeze), and
   * the requests a moved source left and joined.
   */
  protected readonly related = outcomes('open-related-release-request', {
    supersededBy: exit('releases/requests/:requestId'),
    queuedBehind: exit('releases/requests/:requestId'),
    queuedNext: exit('releases/requests/:requestId'),
    movedFrom: exit('releases/requests/:requestId'),
    movedTo: exit('releases/requests/:requestId'),
  });

  /** The same requests, opened under the repository the view is mounted in (qits-2506). */
  protected readonly relatedInRepository = outcomes('open-related-repository-release-request', {
    supersededBy: exit('projects/:slug/components/:repo/release-requests/:requestId'),
    queuedBehind: exit('projects/:slug/components/:repo/release-requests/:requestId'),
    queuedNext: exit('projects/:slug/components/:repo/release-requests/:requestId'),
    movedFrom: exit('projects/:slug/components/:repo/release-requests/:requestId'),
    movedTo: exit('projects/:slug/components/:repo/release-requests/:requestId'),
  });

  /** There is no such request (a 404), or it is another project's than the address names. */
  protected readonly missing = computed(() => isMissing(this.read) || this.foreign());

  protected readonly state = computed((): LoadState =>
    isMissing(this.read) ? 'loading' : loadState(this.read),
  );

  /** Reads the request again after a failed read. */
  protected retry(): void {
    this.read.reload();
  }

  protected readonly commitsState = computed((): LoadState => loadState(this.commits));

  protected readonly threadsState = computed((): LoadState => loadState(this.threads));

  protected readonly artifactsState = computed((): LoadState => loadState(this.artifacts));

  private readonly origins = inject(PlatformOrigins);

  /**
   * A link with its address joined to its application's origin; no href when none is known. A page
   * of this app (no `app`, a `path` from the root) keeps its path as the href.
   */
  private linked(link: AppLink): AppLink & { readonly href?: string } {
    if (!link.app) return { ...link, href: link.path?.startsWith('/') ? link.path : undefined };
    const origin = this.origins.page(link.app);
    return { ...link, href: origin && link.path ? `${origin}${link.path}` : undefined };
  }

  /** The release's tag, commit, deployment and adoption, where they can be addressed. */
  protected readonly releaseLinks = computed(() => {
    const request = this.row();
    if (!request) return [];
    return releaseLinks({
      slug: this.slug(),
      repoName: request.repoName,
      version: request.version,
      releasedSha: request.releasedSha,
      deployable: this.published()?.deployable === true,
    })
      .map((link) => this.linked(link))
      .filter((link) => !!link.href);
  });

  protected artifactLinks(artifact: ReleaseArtifact) {
    return artifactLinks(artifact, this.slug(), this.row()?.repoName ?? '').map((link) =>
      this.linked(link),
    );
  }

  /**
   * The request's repository's default branch, which no source move takes away (qits-1665): from
   * the project's repositories, `main` until they are read.
   */
  protected readonly mainBranch = computed(
    () => this.repositoryRow()?.mainBranch?.trim() || DEFAULT_MAIN_BRANCH,
  );

  /**
   * The request's repository among the project's, by the name the request has of it: none once
   * the repository was renamed after the request was opened.
   */
  private readonly repositoryRow = computed(() => {
    const name = this.row()?.repoName;
    if (!name) return undefined;
    return this.projectRepositories()?.entries?.find((entry) => entry.repository?.name === name)
      ?.repository;
  });

  /**
   * The request's repository as the githost is asked for it (qits-4946): the project's slug and the
   * request's `repoName`, the name it had when the request was opened. A repository renamed since is
   * not found by it: its commits' files and images then say they could not be read. Undefined, so
   * nothing is read, for a request without a repository name.
   */
  protected readonly repository = computed(
    (): RepositoryRef | undefined => repositoryRef(this.slug(), this.row()?.repoName),
    { equal: sameRepository },
  );

  /** A request of the project's wrapper repository: the project's own estate release. */
  protected readonly wrapper = computed(() => {
    const name = this.repositoryRow()?.name;
    return !!name && name === this.projectRepositories()?.wrapper?.repositoryName;
  });

  /** The request can still move: its page follows the events. */
  protected readonly watching = computed(() => {
    const request = this.row();
    return !!request && !isSettled(request);
  });

  /** Each of the fold's commits' first parent, by hash: where an opened commit's images were before. */
  private readonly firstParents = computed(
    () =>
      new Map(
        (this.commitsAnswer()?.commits ?? []).map((commit) => [
          commit.hash ?? '',
          commit.parents?.[0],
        ]),
      ),
  );

  protected firstParent(hash: string): string | undefined {
    return this.firstParents().get(hash);
  }

  /**
   * The fold's commits, each in its branch's box (`branchBoxes`): the fold merges in the backing
   * branch's, and a box per source, also for one without commits of its own. While the commits come
   * without parents they are a plain list in the backing branch's box (`unsortedBoxes`), and a note
   * says so.
   */
  protected readonly graph = computed(() => {
    const request = this.row();
    const answered = this.commitsAnswer();
    const commits = (answered?.commits ?? []).filter((commit) => !!commit.hash);
    const entry = (commit: (typeof commits)[number], label?: string): CommitEntry => ({
      hash: commit.hash ?? '',
      shortHash: commit.shortHash ?? '',
      subject: (commit.message ?? '').split('\n', 1)[0],
      author: commit.author ?? '',
      when: this.ago(commit.date),
      title: this.instant(commit.date),
      label,
    });
    if (request && hasParents(commits)) {
      // The commits answer names no commit for a source another one contains, as an automation's
      // branch contains them all; the request itself does.
      const tips = new Map((answered?.sources ?? []).map(({ name, tipSha }) => [name, tipSha]));
      const { boxes, notYetFolded } = branchBoxes({
        commits: commits.map((commit) => ({
          hash: commit.hash ?? '',
          parents: commit.parents ?? [],
          fold: commit.fold,
        })),
        mergedSha: request.mergedSha ?? '',
        backingBranch: request.backingBranch ?? 'the fold',
        sources: (request.sources ?? []).map(({ name, headSha }) => ({
          name: name ?? '',
          tipSha: headSha ?? tips.get(name),
        })),
      });
      const entries = commits.map((commit) =>
        entry(commit, notYetFolded.has(commit.hash ?? '') ? 'not yet folded' : undefined),
      );
      return { boxes, entries, known: true };
    }
    const { boxes } = unsortedBoxes({
      commits: commits.map((commit) => ({ hash: commit.hash ?? '' })),
      backingBranch: request?.backingBranch ?? 'the fold',
      sources: (request?.sources ?? []).map((source) => ({ name: source.name ?? '' })),
    });
    return { boxes, entries: commits.map((commit) => entry(commit)), known: false };
  });

  /** The commits whose changesets are open, by hash. */
  protected readonly opened = signal<ReadonlySet<string>>(new Set());

  protected toggle(hash: string): void {
    const next = new Set(this.opened());
    if (!next.delete(hash)) next.add(hash);
    this.opened.set(next);
  }

  protected foldTitle(request: ReleaseRequest): string {
    return request.mergedSha
      ? `${request.mergedSha} — the fold of this request's sources onto ${request.backingBranch}`
      : `Nothing has been folded onto ${request.backingBranch} yet`;
  }

  constructor() {
    const browser = this.browser;
    followRows(
      this.live,
      this.read,
      (live) => live.request(),
      () => this.row(),
    );
    followRows(
      this.live,
      this.automations,
      (live) => live.automations(),
      () => (this.automations.hasValue() ? this.automations.value()?.automations : undefined),
    );
    const readThreads = owedReload(this.threads);
    let fold: string | undefined;
    effect(() => {
      const next = this.fold();
      const moved = !!fold && !!next && next !== fold;
      fold = next;
      untracked(() => {
        if (moved && this.live()?.mode() === 'live' && this.threads.hasValue()) readThreads();
      });
    });
    effect(() => {
      const answer = this.answer();
      if (answer && this.read.reloadError() === undefined) {
        untracked(() => this.readAt.set(Date.now()));
      }
    });
    effect(() => {
      const id = this.requestId();
      const request = this.row();
      untracked(() => this.followDepartures(id, request));
    });
    // A link to a check (`#check-…`, from the lightning menu or the list) scrolls to it once the
    // request is drawn.
    const route = inject(ActivatedRoute);
    const fragment = toSignal(route.fragment, { initialValue: null });
    const injector = inject(Injector);
    let scrolled: string | null = null;
    effect(() => {
      const target = fragment();
      // A review thread is scrolled to by the Comments tab, once it is drawn.
      if (threadOfAnchor(target)) return;
      if (!browser || !target || !this.row() || scrolled === target) return;
      scrolled = target;
      // The check may be drawn later than the request (the test reports load on their own): look
      // for it for a few seconds.
      afterNextRender(
        () => {
          let tries = 0;
          const look = () => {
            const element = document.getElementById(target);
            if (element) element.scrollIntoView({ block: 'center' });
            else if (++tries < 20) setTimeout(look, 250);
          };
          look();
        },
        { injector },
      );
    });
  }
}

/**
 * The data marks (qits-2141) of what the page computes from the request rather than shows as is:
 * the fields each is derived from. The tabs count the fold's commits and the request's runs; the
 * graph lays out the fold's commits (the section names their read) under the request's sources; the
 * release's links are addressed by its repository, version and released commit.
 */
const MARKS = {
  place: { derived: ['queue'] },
  placement: { derived: ['placement'] },
  failedStep: { derived: ['buildVerdict'] },
  queueNote: {
    derived: ['queue'],
  },
  builds: { derived: ['qualifiedId'] },
  items: { derived: ['sources'] },
  badge: { derived: ['state', 'approvalRequired', 'approvalState'] },
  tabs: { derived: ['pipeline', 'approvalRequirements', 'qualifiedId'] },
  graph: { derived: ['mergedSha', 'backingBranch', 'sources'] },
  releaseLinks: { derived: ['repoName', 'version', 'releasedSha'] },
  /** An artifact's links (`artifactLinks`): its name and version, addressed by its type. */
  artifactLink: { derived: ['type', 'name', 'version'] },
} as const;
